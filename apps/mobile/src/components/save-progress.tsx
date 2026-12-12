import { StyleSheet, View } from 'react-native';
import { ArrowDown } from 'lucide-react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';

const orbit = {
  from: { transform: [{ rotate: '0deg' }] },
  to: { transform: [{ rotate: '360deg' }] },
};

export function SaveProgress({ color, size = 22 }: { color: string; size?: number }) {
  const reduced = useReducedMotion();

  return (
    <View
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
    >
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          {
            animationName: reduced ? undefined : orbit,
            animationDuration: 1000,
            animationTimingFunction: 'linear',
            animationIterationCount: 'infinite',
          },
        ]}
      >
        <Svg width={size} height={size} viewBox="0 0 24 24">
          <Circle cx={12} cy={12} r={10} fill="none" stroke={color} strokeOpacity={0.24} />
          <Circle
            cx={12}
            cy={12}
            r={10}
            fill="none"
            stroke={color}
            strokeWidth={1.75}
            strokeLinecap="round"
            strokeDasharray="19 44"
          />
        </Svg>
      </Animated.View>
      <ArrowDown size={size * 0.48} strokeWidth={2} color={color} />
    </View>
  );
}
