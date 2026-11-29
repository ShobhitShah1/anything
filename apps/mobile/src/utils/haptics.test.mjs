import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const source = ts.transpileModule(readFileSync(new URL('./haptics.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function createHaptics(os, { nowStart = 1000, fail = false } = {}) {
  const calls = [];
  const timers = [];
  let now = nowStart;
  const exports = {};

  runInNewContext(source, {
    exports,
    Date: { now: () => now },
    setTimeout: (fn, delay) => {
      timers.push({ fn, delay });

      return timers.length;
    },
    require(name) {
      if (name === 'react-native') return { Platform: { OS: os } };
      if (name === 'expo-haptics')
        return {
          AndroidHaptics: {
            Confirm: 'confirm',
            Reject: 'reject',
            Gesture_Start: 'gesture-start',
            Gesture_End: 'gesture-end',
            Toggle_On: 'toggle-on',
            Toggle_Off: 'toggle-off',
            Clock_Tick: 'clock-tick',
            Context_Click: 'context-click',
            Keyboard_Tap: 'keyboard-tap',
            Long_Press: 'long-press',
            Segment_Tick: 'segment-tick',
            Segment_Frequent_Tick: 'segment-frequent-tick',
          },
          ImpactFeedbackStyle: {
            Light: 'light',
            Medium: 'medium',
            Soft: 'soft',
            Rigid: 'rigid',
          },
          NotificationFeedbackType: {
            Success: 'success',
            Warning: 'warning',
            Error: 'error',
          },
          performAndroidHapticsAsync: async (kind) => {
            calls.push(['android', kind]);
            if (fail) throw new Error('no hardware');
          },
          impactAsync: async (style) => {
            calls.push(['impact', style]);
          },
          notificationAsync: async (kind) => {
            calls.push(['notify', kind]);
          },
          selectionAsync: async () => {
            calls.push(['selection']);
          },
        };
      throw new Error(`Unexpected module ${name}`);
    },
  });

  return {
    haptic: exports.haptic,
    calls,
    timers,
    advanceTime: (ms) => {
      now += ms;
    },
  };
}

test('Android uses hardware AndroidHaptics and throttles AI streaming pulses', () => {
  const ctx = createHaptics('android');

  ctx.haptic.tap();
  ctx.haptic.toggle(true);
  ctx.haptic.toggle(false);
  ctx.haptic.longPress();
  ctx.haptic.aiStart();
  assert.deepEqual(ctx.calls, [
    ['android', 'context-click'],
    ['android', 'toggle-on'],
    ['android', 'toggle-off'],
    ['android', 'long-press'],
    ['android', 'gesture-start'],
  ]);
  assert.equal(ctx.timers.length, 1);
  ctx.timers[0].fn();
  assert.deepEqual(ctx.calls.at(-1), ['android', 'clock-tick']);

  ctx.calls.length = 0;
  ctx.haptic.aiFirstToken();
  ctx.haptic.aiStreamTick();
  ctx.advanceTime(200);
  ctx.haptic.aiStreamTick();
  assert.deepEqual(ctx.calls, [
    ['android', 'context-click'],
    ['android', 'segment-frequent-tick'],
  ]);
});

test('iOS uses ImpactFeedbackStyle, selectionAsync, NotificationFeedbackType, and cancels stale beats', () => {
  const ctx = createHaptics('ios');

  ctx.haptic.tick();
  ctx.haptic.voiceStart();
  ctx.haptic.aiStart();
  ctx.haptic.aiFirstToken();
  ctx.timers[0].fn();

  assert.deepEqual(ctx.calls, [
    ['selection'],
    ['impact', 'soft'],
    ['impact', 'soft'],
    ['impact', 'rigid'],
  ]);

  ctx.calls.length = 0;
  ctx.haptic.aiComplete();
  ctx.timers[1].fn();
  assert.deepEqual(ctx.calls, [
    ['impact', 'light'],
    ['notify', 'success'],
  ]);
});

test('haptics never throw when hardware fails', () => {
  const ctx = createHaptics('android', { fail: true });

  assert.doesNotThrow(() => {
    ctx.haptic.tap();
    ctx.haptic.confirm();
    ctx.haptic.reject();
  });
});
