import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ArrowUpRight } from 'lucide-react-native';
import { router } from 'expo-router';
import { useIsFocused } from 'expo-router/react-navigation';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import { useCollection } from '../state/collection';
import { fonts } from '../theme';
import { haptic } from '../utils/haptics';
import { AiEditorLight } from './ai-editor-light';
import { MembershipBackdrop } from './membership-backdrop';

export const compactProWidth = 76;

const proLabels = ['Go Pro', 'Explore AI', 'Ad-free'] as const;
const labelInterval = 4000;
const labelCycle = labelInterval * proLabels.length;
const settledLabel = { opacity: 1, transform: [{ translateY: 0 }] };
const labelRoll = {
  from: settledLabel,
  '31.33%': settledLabel,
  '33.33%': { opacity: 0, transform: [{ translateY: -8 }] },
  '98%': { opacity: 0, transform: [{ translateY: 8 }] },
  to: settledLabel,
};

const styles = StyleSheet.create({
  compactLabel: {
    fontSize: 12,
    fontWeight: '700',
    includeFontPadding: false,
    textAlign: 'center',
    textAlignVertical: 'center',
  },
  labelSlot: {
    flex: 1,
    height: 18,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  animatedLabel: {
    position: 'absolute',
    left: 0,
    right: 0,
  },
});

function ProLabel({ active, color }: { active: boolean; color: string }) {
  const focused = useIsFocused();
  const reduced = useReducedMotion();
  const animate = active && focused && !reduced;

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.labelSlot}
    >
      {animate ? (
        proLabels.map((label, index) => (
          <Animated.Text
            key={label}
            allowFontScaling={false}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.65}
            ellipsizeMode="tail"
            style={[
              styles.compactLabel,
              styles.animatedLabel,
              {
                color,
                opacity: index === 0 ? 1 : 0,
                animationName: labelRoll,
                animationDuration: labelCycle,
                animationDelay: index === 0 ? 0 : index * labelInterval - labelCycle,
                animationTimingFunction: 'ease-in-out',
                animationIterationCount: 'infinite',
              },
            ]}
          >
            {label}
          </Animated.Text>
        ))
      ) : (
        <Text
          allowFontScaling={false}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.65}
          ellipsizeMode="tail"
          style={[styles.compactLabel, { color }]}
        >
          {proLabels[0]}
        </Text>
      )}
    </View>
  );
}

function ProAura({ active, surface }: { active: boolean; surface: string }) {
  const focused = useIsFocused();

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: 0.6 }]}>
      <AiEditorLight active={active && focused} compact working={false} driftDuration={5000} />
      <View
        style={[
          StyleSheet.absoluteFill,
          {
            experimental_backgroundImage: `linear-gradient(to bottom, ${surface} 0%, ${surface} 48%, ${surface}00 100%)`,
          },
        ]}
      />
    </View>
  );
}

export function PlusCard({
  compact = false,
  active = true,
}: {
  compact?: boolean;
  active?: boolean;
}) {
  const { colors, user, setSignInPrompt, pro } = useCollection();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        pro
          ? 'Manage Anything Pro'
          : user
            ? 'Explore Anything Pro. 100 AI responses each month and ad-free browsing.'
            : 'Sign in to explore Anything Pro, AI writing, and ad-free browsing.'
      }
      onPress={() => (user ? router.push('/subscription') : setSignInPrompt('pro'))}
      onPressIn={haptic.tap}
      style={({ pressed }) => ({
        minHeight: compact ? 44 : 72,
        justifyContent: 'center',
        opacity: pressed ? 0.8 : 1,
        flexShrink: 0,
      })}
    >
      {compact ? (
        <View
          style={{
            width: compactProWidth,
            height: 34,
            paddingHorizontal: 7,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 5,
            overflow: 'hidden',
            borderRadius: 12,
            borderCurve: 'continuous',
            borderWidth: 1,
            borderColor: pro ? colors.ink : colors.line,
            backgroundColor: pro ? colors.ink : colors.paper,
          }}
        >
          {pro ? (
            <>
              <Text
                allowFontScaling={false}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.65}
                ellipsizeMode="tail"
                style={[styles.compactLabel, { flexShrink: 1, color: colors.canvas }]}
              >
                Pro
              </Text>
              <ArrowUpRight size={12} color={colors.canvas} />
            </>
          ) : (
            <>
              <ProAura active={active} surface={colors.paper} />
              <ProLabel active={active} color={colors.ink} />
            </>
          )}
        </View>
      ) : (
        <View
          style={{
            paddingHorizontal: 20,
            paddingVertical: 18,
            backgroundColor: colors.paper,
            borderRadius: 22,
            borderCurve: 'continuous',
            borderWidth: 1,
            borderColor: colors.line,
            overflow: 'hidden',
            flexDirection: 'row',
            alignItems: 'center',
            gap: 18,
          }}
        >
          <MembershipBackdrop compact />
          <View style={{ flex: 1, gap: 10 }}>
            <Text
              allowFontScaling={false}
              style={{
                color: colors.ink,
                fontSize: 18,
                lineHeight: 24,
                fontWeight: '600',
                letterSpacing: -0.5,
              }}
            >
              Anything Pro
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text
                allowFontScaling={false}
                style={{ flexShrink: 1, color: colors.accent, fontSize: 12, lineHeight: 18 }}
              >
                {pro ? 'Manage membership' : 'Explore membership'}
              </Text>
              <ArrowUpRight size={13} strokeWidth={1.7} color={colors.accent} />
            </View>
          </View>
          <View style={{ alignItems: 'flex-end', gap: 1 }}>
            <Text
              allowFontScaling={false}
              style={{
                color: colors.ink,
                fontSize: 37,
                lineHeight: 41,
                fontFamily: fonts.editorial,
                letterSpacing: -1.5,
              }}
            >
              100
            </Text>
            <Text
              allowFontScaling={false}
              style={{ color: colors.muted, fontSize: 10, lineHeight: 15 }}
            >
              AI responses / month
            </Text>
          </View>
        </View>
      )}
    </Pressable>
  );
}
