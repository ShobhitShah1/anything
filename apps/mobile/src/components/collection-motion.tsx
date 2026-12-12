import {
  createContext,
  useContext,
  useMemo,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
} from 'react';
import { View } from 'react-native';
import Animated, {
  Easing,
  withTiming,
  useAnimatedStyle,
  type LayoutAnimationFunction,
  type SharedValue,
} from 'react-native-reanimated';
import { radius } from '../theme';
import { crossesViewport } from '../utils/motion-geometry';

type CollectionMotionState = {
  enabled: SharedValue<boolean>;
  ids: readonly string[];
  liftedId: SharedValue<string | null>;
};

type TransitionKind = 'position' | 'frame' | 'media';

const CollectionMotionContext = createContext<
  (CollectionMotionState & Record<TransitionKind, LayoutAnimationFunction>) | null
>(null);

export function CollectionMotion({
  value,
  children,
}: {
  value: CollectionMotionState;
  children: ReactNode;
}) {
  const position = useMotionTransition('position', value.enabled);
  const frame = useMotionTransition('frame', value.enabled);
  const media = useMotionTransition('media', value.enabled);
  const context = useMemo(
    () => ({ ...value, position, frame, media }),
    [value, position, frame, media],
  );

  return <CollectionMotionContext value={context}>{children}</CollectionMotionContext>;
}

export function useCollectionTransition(kind: TransitionKind) {
  return useContext(CollectionMotionContext)?.[kind];
}

const timing = { duration: 300, easing: Easing.bezier(0.25, 0.1, 0.25, 1) };

function move(from: number, to: number) {
  'worklet';

  return Math.abs(from - to) > 0.5 ? withTiming(to, timing) : to;
}

function useMotionTransition(kind: TransitionKind, enabled: SharedValue<boolean>) {
  return useMemo<LayoutAnimationFunction>(
    () => (values) => {
      'worklet';

      const animate =
        enabled.get() &&
        crossesViewport(
          values.currentGlobalOriginY,
          values.currentHeight,
          values.targetGlobalOriginY,
          values.targetHeight,
          values.windowHeight,
        );
      const target = {
        originX: values.targetOriginX,
        originY: values.targetOriginY,
        width: values.targetWidth,
        height: values.targetHeight,
      };

      if (!animate) return { initialValues: target, animations: target };

      // FlashList can correct positions during a morph. Animate native origins so the next
      // layout pass starts at the displayed position, including any movement still in flight.
      const initial = {
        ...target,
        originX: values.currentOriginX,
        originY: values.currentOriginY,
      };
      const animations = {
        ...target,
        originX: move(values.currentOriginX, target.originX),
        originY: move(values.currentOriginY, target.originY),
      };

      if (kind === 'frame') {
        return {
          initialValues: { ...initial, width: values.currentWidth, height: values.currentHeight },
          animations: {
            ...animations,
            width: move(values.currentWidth, target.width),
            height: move(values.currentHeight, target.height),
          },
        };
      }
      if (kind === 'media') {
        const scale =
          target.width > 0 && values.currentWidth > 0 ? values.currentWidth / target.width : 1;

        return {
          initialValues: { ...initial, transform: [{ scale }] },
          animations: {
            ...animations,
            transform: [{ scale: scale === 1 ? 1 : withTiming(1, timing) }],
          },
        };
      }

      return { initialValues: initial, animations };
    },
    [enabled, kind],
  );
}

export function MotionPosition({
  identity,
  ...props
}: ComponentProps<typeof View> & { identity: string }) {
  const layout = useCollectionTransition('position');

  return <Animated.View key={identity} {...props} collapsable={false} layout={layout} />;
}

export function CollectionCell({
  index = 0,
  ...props
}: ComponentProps<typeof View> & { index?: number }) {
  const motion = useContext(CollectionMotionContext);

  return <MotionPosition {...props} identity={motion?.ids[index] ?? String(index)} />;
}

export function CardFrame({
  identity,
  width,
  backgroundColor,
  hidden = false,
  children,
}: {
  identity: string;
  width: number;
  backgroundColor: string;
  hidden?: boolean;
  children: ReactElement;
}) {
  const layout = useCollectionTransition('frame');
  const liftedId = useContext(CollectionMotionContext)?.liftedId;
  const visibility = useAnimatedStyle(() => ({
    opacity: liftedId ? (liftedId.get() === identity ? 0 : 1) : hidden ? 0 : 1,
  }));

  return (
    // Yoga measures the final content once; the native frame animates its presentation.
    <Animated.View
      collapsable={false}
      pointerEvents={hidden ? 'none' : 'auto'}
      accessibilityElementsHidden={hidden}
      importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
      style={[{ width, margin: 6 }, visibility]}
    >
      <Animated.View
        key={identity}
        collapsable={false}
        layout={hidden ? undefined : layout}
        style={{
          width,
          borderRadius: radius.card,
          borderCurve: 'continuous',
          backgroundColor,
          overflow: 'hidden',
        }}
      >
        {children}
      </Animated.View>
    </Animated.View>
  );
}
