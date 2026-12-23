import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, View, useWindowDimensions } from 'react-native';
import { X } from 'lucide-react-native';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  cubicBezier,
  useReducedMotion,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { AdaptiveImage } from './adaptive-image';
import { useCollection } from '../state/collection';
import { radius, space } from '../theme';

type Photo = { uri: string; ratio?: number };

function Slide({
  photo,
  index,
  labelIndex,
  width,
  height,
  pitch,
  scrollX,
  sharedTransitionTag,
  onRemove,
}: {
  photo: Photo;
  index: number;
  labelIndex: number;
  width: number;
  height: number;
  pitch: number;
  scrollX: SharedValue<number>;
  sharedTransitionTag?: string;
  onRemove?: () => void;
}) {
  const { colors } = useCollection();
  const motion = useAnimatedStyle(() => {
    const range = [(index - 1) * pitch, index * pitch, (index + 1) * pitch];

    return {
      opacity: interpolate(scrollX.value, range, [0.92, 1, 0.92], Extrapolation.CLAMP),
      transform: [
        { scale: interpolate(scrollX.value, range, [0.96, 1, 0.96], Extrapolation.CLAMP) },
      ],
    };
  });
  const photoHeight = Math.min(height, width / (photo.ratio || 4 / 3));

  return (
    <Animated.View
      style={[{ width, height, justifyContent: 'center', alignItems: 'center' }, motion]}
      accessibilityLabel={`Photo ${labelIndex + 1}`}
    >
      <View style={{ width, height: photoHeight }}>
        <AdaptiveImage
          uri={photo.uri}
          ratio={photo.ratio}
          width={width}
          animateLayout={false}
          sharedTransitionTag={sharedTransitionTag}
          priority="high"
          style={{ borderRadius: radius.card, backgroundColor: 'transparent', overflow: 'hidden' }}
        />
        {onRemove && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Remove image ${labelIndex + 1}`}
            onPress={onRemove}
            style={{
              position: 'absolute',
              top: 8,
              right: 8,
              width: 36,
              height: 36,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 18,
              backgroundColor: colors.overlay,
            }}
          >
            <X size={16} color={colors.ink} strokeWidth={2} />
          </Pressable>
        )}
      </View>
    </Animated.View>
  );
}

export function ImageCarousel({
  photos,
  width,
  sharedTransitionTag,
  onRemove,
}: {
  photos: Photo[];
  width: number;
  sharedTransitionTag?: string;
  onRemove?: (index: number) => void;
}) {
  const { colors } = useCollection();
  const { width: windowWidth } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const ref = useRef<ComponentRef<typeof Animated.ScrollView>>(null);
  const scrollX = useSharedValue(0);
  const activeShared = useSharedValue(0);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const activeIndex = Math.min(selectedIndex, Math.max(0, photos.length - 1));
  const multiple = photos.length > 1;
  const slideWidth = width;
  const bleed = multiple ? Math.min(space.lg, Math.max(0, (windowWidth - width) / 2)) : 0;
  const gap = multiple ? Math.max(12, Math.ceil(bleed) + 6) : 0;
  const pitch = slideWidth + gap;
  const height = Math.max(0, ...photos.map(({ ratio }) => slideWidth / (ratio || 4 / 3)));
  const syncIndex = (next: number) => {
    setSelectedIndex((current) => (current === next ? current : next));
  };
  const onScroll = useAnimatedScrollHandler({
    onScroll: ({ contentOffset }) => {
      scrollX.value = contentOffset.x;
      if (pitch <= 0 || photos.length <= 1) return;
      const next = Math.max(0, Math.min(Math.round(contentOffset.x / pitch), photos.length - 1));
      if (next !== activeShared.value) {
        activeShared.value = next;
        scheduleOnRN(syncIndex, next);
      }
    },
  });

  const prevLayout = useRef({ length: photos.length, pitch });
  useEffect(() => {
    const prev = prevLayout.current;
    prevLayout.current = { length: photos.length, pitch };
    if (prev.length === photos.length && prev.pitch === pitch) return;

    const frame = requestAnimationFrame(() => {
      const clamped = Math.min(activeShared.get(), Math.max(0, photos.length - 1));
      activeShared.set(clamped);
      if (pitch > 0) {
        const targetX = clamped * pitch;
        scrollX.set(targetX);
        ref.current?.scrollTo({ x: targetX, animated: false });
      }
    });

    return () => cancelAnimationFrame(frame);
  }, [activeShared, photos.length, pitch, scrollX]);

  if (!photos.length) return null;

  return (
    <View style={{ gap: 6 }}>
      <Animated.ScrollView
        ref={ref}
        horizontal
        snapToInterval={pitch}
        decelerationRate="fast"
        disableIntervalMomentum
        showsHorizontalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={{
          paddingHorizontal: bleed,
          gap,
          alignItems: 'center',
        }}
        style={{
          width: width + bleed * 2,
          marginHorizontal: -bleed,
          height,
        }}
        onMomentumScrollEnd={({ nativeEvent }) => {
          if (pitch <= 0) return;
          const position = Math.max(
            0,
            Math.min(Math.round(nativeEvent.contentOffset.x / pitch), photos.length - 1),
          );
          activeShared.set(position);
          syncIndex(position);
        }}
      >
        {photos.map((photo, index) => (
          <Slide
            key={`${photo.uri.slice(-24)}-${index}`}
            photo={photo}
            index={index}
            labelIndex={index}
            width={slideWidth}
            height={height}
            pitch={pitch}
            scrollX={scrollX}
            sharedTransitionTag={index === 0 && activeIndex === 0 ? sharedTransitionTag : undefined}
            onRemove={onRemove ? () => onRemove(index) : undefined}
          />
        ))}
      </Animated.ScrollView>
      {multiple && (
        <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center' }}>
          {photos.map((photo, index) => (
            <Animated.View
              key={`${photo.uri.slice(-20)}-progress-${index}`}
              style={[
                {
                  width: activeIndex === index ? 28 : 14,
                  height: 24,
                  justifyContent: 'center',
                  alignItems: 'center',
                },
                !reducedMotion && {
                  transitionProperty: 'width',
                  transitionDuration: '220ms',
                  transitionTimingFunction: cubicBezier(0.22, 1, 0.36, 1),
                },
              ]}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Show photo ${index + 1}`}
                accessibilityState={{ selected: activeIndex === index }}
                onPress={() => {
                  activeShared.set(index);
                  setSelectedIndex(index);
                  ref.current?.scrollTo({ x: index * pitch, animated: true });
                }}
                style={{
                  width: '100%',
                  height: '100%',
                  justifyContent: 'center',
                  alignItems: 'center',
                }}
              >
                <Animated.View
                  style={[
                    {
                      width: '100%',
                      height: 3,
                      borderRadius: 3,
                      backgroundColor: activeIndex === index ? colors.accent : colors.line,
                    },
                    !reducedMotion && {
                      transitionProperty: 'backgroundColor',
                      transitionDuration: '220ms',
                      transitionTimingFunction: cubicBezier(0.22, 1, 0.36, 1),
                    },
                  ]}
                />
              </Pressable>
            </Animated.View>
          ))}
        </View>
      )}
    </View>
  );
}
