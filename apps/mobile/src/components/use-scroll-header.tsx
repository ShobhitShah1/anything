import { useCallback, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  Platform,
  StyleSheet,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { BlurView } from 'expo-blur';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCollection } from '../state/collection';
import { HeaderBackTitle } from './ui';

export function useScrollHeader(
  title?: string,
  {
    customBlur = true,
    onScrolledChange,
  }: {
    customBlur?: boolean;
    onScrolledChange?: (scrolled: boolean) => void;
  } = {},
) {
  const { colors, dark } = useCollection();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const measuredHeaderHeight = useHeaderHeight();
  const fallbackHeaderHeight =
    insets.top + (Platform.OS === 'ios' ? (width > height ? 32 : 44) : 64);
  const topInset = measuredHeaderHeight > 0 ? measuredHeaderHeight : fallbackHeaderHeight;
  const showCustomBlur = Platform.OS !== 'ios' && customBlur;
  const hasBlur = Platform.OS === 'ios' || showCustomBlur;
  const targetRef = useRef<ComponentRef<typeof View>>(null);
  const [scrolled, setScrolled] = useState(false);
  const lastScrolled = useRef(false);
  const onScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const next = event.nativeEvent.contentOffset.y > 2;

      if (lastScrolled.current !== next) {
        lastScrolled.current = next;
        if (hasBlur) setScrolled(next);
        onScrolledChange?.(next);
      }
    },
    [hasBlur, onScrolledChange],
  );
  const background = useCallback(
    () =>
      !scrolled ? (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.canvas }]} />
      ) : (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <BlurView
            blurTarget={targetRef}
            intensity={40}
            tint={dark ? 'dark' : 'light'}
            blurMethod="dimezisBlurViewSdk31Plus"
            style={StyleSheet.absoluteFill}
          />
          <View style={[StyleSheet.absoluteFill, { backgroundColor: `${colors.canvas}E6` }]} />
        </View>
      ),
    [colors.canvas, dark, scrolled],
  );
  const options = useMemo(
    () => ({
      ...(title
        ? {
            title,
            headerTitle: '',
            headerBackVisible: false,
            headerLeft: () => <HeaderBackTitle title={title} />,
          }
        : {}),
      headerTransparent: true,
      headerStyle: {
        backgroundColor: scrolled && hasBlur ? 'transparent' : colors.canvas,
      },
      headerBlurEffect: Platform.OS === 'ios' && scrolled ? ('systemMaterial' as const) : undefined,
      headerBackground: showCustomBlur ? background : undefined,
    }),
    [background, colors.canvas, hasBlur, scrolled, showCustomBlur, title],
  );

  return { targetRef, topInset, onScroll, scrolled, options };
}
