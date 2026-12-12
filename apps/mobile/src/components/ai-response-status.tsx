import { memo } from 'react';
import { Text, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import { useCollection } from '../state/collection';
import { fonts } from '../theme';

const nibPulse = {
  from: { opacity: 0.55, transform: [{ rotate: '45deg' }, { scale: 0.9 }] },
  '50%': { opacity: 1, transform: [{ rotate: '45deg' }, { scale: 1.12 }] },
  to: { opacity: 0.55, transform: [{ rotate: '45deg' }, { scale: 0.9 }] },
};

const writeLine = {
  from: { opacity: 0, transform: [{ scaleX: 0.12 }] },
  '14%': { opacity: 0.8 },
  '66%': { opacity: 0.8, transform: [{ scaleX: 1 }] },
  to: { opacity: 0, transform: [{ scaleX: 1 }] },
};

export const AiResponseStatus = memo(function AiResponseStatus({
  prompt,
  phase,
  compact = false,
}: {
  prompt: string;
  phase: 'thinking' | 'streaming' | 'idle';
  compact?: boolean;
}) {
  const { colors, dark } = useCollection();
  const reduced = useReducedMotion();
  const working = phase !== 'idle';
  const waiting = phase === 'thinking';
  const ink = dark ? colors.aiBlue : colors.accent;
  const label = waiting
    ? 'Preparing your draft'
    : working
      ? 'Writing your draft'
      : compact
        ? 'Preview'
        : 'Made with AI';

  return (
    <View style={{ marginBottom: compact ? 8 : 24 }}>
      {!!prompt && (
        <Text
          allowFontScaling={false}
          numberOfLines={compact ? 3 : 2}
          style={{
            color: colors.muted,
            fontSize: 13,
            lineHeight: 20,
            marginBottom: compact ? 8 : 24,
          }}
        >
          {prompt}
        </Text>
      )}
      <View
        accessible
        accessibilityLiveRegion="polite"
        accessibilityLabel={label}
        accessibilityState={{ busy: working }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}
      >
        {working && (
          <Animated.View
            accessible={false}
            style={{
              width: 8,
              height: 8,
              borderRadius: 2,
              backgroundColor: ink,
              transform: [{ rotate: '45deg' }],
              animationName: reduced ? undefined : nibPulse,
              animationDuration: waiting ? 1440 : 960,
              animationTimingFunction: 'ease-in-out',
              animationIterationCount: 'infinite',
            }}
          />
        )}
        <Text
          allowFontScaling={false}
          style={{
            color: colors.ink,
            fontFamily: fonts.editorial,
            fontSize: compact ? 18 : 23,
            lineHeight: compact ? 24 : 30,
          }}
        >
          {label}
        </Text>
      </View>
      {waiting && (
        <View
          accessible={false}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{ gap: 11, marginTop: compact ? 12 : 20 }}
        >
          {(['84%', '68%', '46%'] as const).map((width, index) => (
            <View
              key={width}
              style={{
                width,
                height: 2,
                borderRadius: 1,
                overflow: 'hidden',
                backgroundColor: colors.line,
              }}
            >
              <Animated.View
                style={{
                  height: '100%',
                  backgroundColor: ink,
                  opacity: reduced ? 0.32 : 0,
                  transformOrigin: 'left center',
                  animationName: reduced ? undefined : writeLine,
                  animationDuration: 1440,
                  animationDelay: index * 160,
                  animationTimingFunction: 'ease-in-out',
                  animationIterationCount: 'infinite',
                }}
              />
            </View>
          ))}
        </View>
      )}
    </View>
  );
});
