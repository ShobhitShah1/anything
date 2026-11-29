import { Platform } from 'react-native';
import * as Haptics from 'expo-haptics';

const STREAM_THROTTLE_MS = 170;

let sequenceToken = 0;
let lastStreamAt = 0;

function safe(run: () => Promise<unknown>) {
  try {
    void run().catch(() => {});
  } catch {
    // Ignore unsupported haptic hardware or emulator failures.
  }
}

function playSequence(steps: { delayMs?: number; run: () => Promise<unknown> }[]) {
  const token = ++sequenceToken;

  for (const step of steps) {
    if (!step.delayMs) {
      safe(step.run);
      continue;
    }

    setTimeout(() => {
      if (token === sequenceToken) safe(step.run);
    }, step.delayMs);
  }
}

export const haptic = {
  /** Crisp tactile click for primary buttons and actions. */
  tap() {
    if (Platform.OS === 'android')
      safe(() => Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Context_Click));
    else safe(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
  },

  /** Light mechanical tap for toolbar and icon buttons. */
  key() {
    if (Platform.OS === 'android')
      safe(() => Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Keyboard_Tap));
    else safe(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
  },

  /** Subtle detent tick for chips, segments, tabs, and scroll wheels. */
  tick() {
    if (Platform.OS === 'android')
      safe(() => Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Segment_Tick));
    else safe(() => Haptics.selectionAsync());
  },

  /** Distinct snap-on vs settle-off feedback for switches and mode toggles. */
  toggle(on: boolean) {
    if (Platform.OS === 'android')
      safe(() =>
        Haptics.performAndroidHapticsAsync(
          on ? Haptics.AndroidHaptics.Toggle_On : Haptics.AndroidHaptics.Toggle_Off,
        ),
      );
    else
      safe(() =>
        Haptics.impactAsync(
          on ? Haptics.ImpactFeedbackStyle.Light : Haptics.ImpactFeedbackStyle.Soft,
        ),
      );
  },

  /** Weighty feedback when lifting a card into a context menu. */
  longPress() {
    if (Platform.OS === 'android')
      safe(() => Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Long_Press));
    else safe(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium));
  },

  /** Confirmation pulse for completed saves or deletes. */
  confirm() {
    sequenceToken += 1;
    if (Platform.OS === 'android')
      safe(() => Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Confirm));
    else safe(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
  },

  /** Warning pulse for destructive confirmation prompts. */
  warning() {
    sequenceToken += 1;
    if (Platform.OS === 'android')
      safe(() => Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Reject));
    else safe(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning));
  },

  /** Error/rejection feedback when an action or AI request fails. */
  reject() {
    sequenceToken += 1;
    if (Platform.OS === 'android')
      safe(() => Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Reject));
    else safe(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error));
  },

  /** Two-beat soft spark when AI begins thinking. */
  aiStart() {
    lastStreamAt = 0;
    if (Platform.OS === 'android') {
      playSequence([
        { run: () => Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Gesture_Start) },
        {
          delayMs: 65,
          run: () => Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Clock_Tick),
        },
      ]);
    } else {
      playSequence([
        { run: () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft) },
        { delayMs: 65, run: () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light) },
      ]);
    }
  },

  /** Crisp lock-in tick when the first AI token starts streaming. */
  aiFirstToken() {
    sequenceToken += 1;
    lastStreamAt = Date.now();
    if (Platform.OS === 'android')
      safe(() => Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Context_Click));
    else safe(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Rigid));
  },

  /** Throttled ultra-soft pulse while AI output streams in. */
  aiStreamTick() {
    const now = Date.now();

    if (now - lastStreamAt < STREAM_THROTTLE_MS) return;
    lastStreamAt = now;
    if (Platform.OS === 'android')
      safe(() => Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Segment_Frequent_Tick));
    else safe(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft));
  },

  /** Ascending two-beat settle when AI finishes generating. */
  aiComplete() {
    if (Platform.OS === 'android') {
      playSequence([
        { run: () => Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Clock_Tick) },
        {
          delayMs: 75,
          run: () => Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Confirm),
        },
      ]);
    } else {
      playSequence([
        { run: () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light) },
        {
          delayMs: 75,
          run: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success),
        },
      ]);
    }
  },

  /** Gentle breath-in when voice dictation starts listening. */
  voiceStart() {
    sequenceToken += 1;
    if (Platform.OS === 'android')
      safe(() => Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Gesture_Start));
    else safe(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft));
  },

  /** Clean release when voice dictation stops listening. */
  voiceStop() {
    sequenceToken += 1;
    if (Platform.OS === 'android')
      safe(() => Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Gesture_End));
    else safe(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
  },

  /** Cancels any pending multi-beat haptic sequence. */
  cancel() {
    sequenceToken += 1;
  },
};
