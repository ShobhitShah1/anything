import { test } from 'node:test';
import assert from 'node:assert/strict';
import { captureFrame } from './capture-frame.ts';

const visibleHeight = (frame) => frame.windowHeight - frame.revealOffset;

test('keyboard frames use numeric transforms and keep the expanded top edge fixed', () => {
  for (const progress of [0, 0.25, 0.5, 0.75, 1]) {
    const frame = captureFrame(82, 820, -340 * progress, 24, progress, 1, 0);

    for (const value of Object.values(frame)) {
      assert.equal(typeof value, 'number');
      assert.ok(Number.isFinite(value));
    }
    assert.equal(900 + frame.translateY - visibleHeight(frame), 80);
  }
  assert.equal(captureFrame(82, 820, -340, 24, 1, 1, 0).paddingBottom, 0);
});

test('collapsed bar keeps its height and an interrupted expansion never becomes negative', () => {
  assert.deepEqual(captureFrame(82, 820, -340, 24, 1, 0, 0), {
    editorHeight: 480,
    windowHeight: 480,
    revealOffset: 398,
    paddingBottom: 0,
    translateY: -340,
  });
  assert.equal(visibleHeight(captureFrame(82, 270, -340, 24, 1, 1, 0)), 58);
  assert.equal(captureFrame(82, 820, 0, 24, 0, 0, 112).translateY, 112);
});

test('expansion reveals a full-size editor without resizing its contents on each reveal frame', () => {
  for (const keyboardProgress of [0, 0.25, 0.5, 0.75, 1]) {
    const keyboardHeight = -340 * keyboardProgress;
    const content = captureFrame(82, 820, keyboardHeight, 24, keyboardProgress, 1, 0);

    for (const revealProgress of [0, 0.25, 0.5, 0.75, 1, 0.75, 0.5, 0.25, 0]) {
      const reveal = captureFrame(82, 820, keyboardHeight, 24, keyboardProgress, revealProgress, 0);

      assert.ok(visibleHeight(content) >= visibleHeight(reveal));
      assert.equal(reveal.editorHeight, content.editorHeight);
      assert.equal(reveal.windowHeight, content.windowHeight);
      assert.equal(900 + reveal.translateY - reveal.editorHeight, 80);
      assert.equal(visibleHeight(reveal), 82 + (content.editorHeight - 82) * revealProgress);
    }
  }
});
