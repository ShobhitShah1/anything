import type { ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { KeyboardStickyView } from 'react-native-keyboard-controller';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCollection } from '../state/collection';

export function BottomSheet({
  open,
  onDismiss,
  dismissable = true,
  fullHeight = false,
  keyboardAvoiding = false,
  floating = false,
  padding,
  children,
}: {
  open: boolean;
  onDismiss: () => void;
  dismissable?: boolean;
  fullHeight?: boolean;
  keyboardAvoiding?: boolean;
  floating?: boolean;
  padding?: { left?: number; right?: number; top?: number; bottom?: number };
  children: ReactNode;
}) {
  const { colors, dark } = useCollection();
  const reducedMotion = useReducedMotion();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const sheetWidth = Math.min(width - (floating ? 24 : 0), 520);
  const bottomSpace = floating ? Math.max(insets.bottom, 12) : 0;
  // The edge-to-edge Android modal needs the same keyboard offset as the capture bar.
  const dockToKeyboard = floating && keyboardAvoiding && Platform.OS === 'android';
  const sheet = (
    <View
      style={[
        {
          width: sheetWidth,
          alignSelf: 'center',
          backgroundColor: colors.paper,
          borderTopLeftRadius: 28,
          borderTopRightRadius: 28,
          borderBottomLeftRadius: floating ? 28 : 0,
          borderBottomRightRadius: floating ? 28 : 0,
          marginBottom: bottomSpace,
          borderCurve: 'continuous',
          overflow: 'hidden',
          paddingLeft: padding?.left ?? 24,
          paddingRight: padding?.right ?? 24,
          paddingTop: padding?.top ?? 12,
          paddingBottom: padding?.bottom ?? Math.max(insets.bottom + 8, 24),
        },
        fullHeight
          ? { height: Math.max(360, height - insets.top - 12) }
          : { maxHeight: Math.max(320, height - insets.top - 24 - bottomSpace) },
      ]}
    >
      {!floating && (
        <View
          style={{
            width: 36,
            height: 4,
            borderRadius: 2,
            backgroundColor: colors.line,
            alignSelf: 'center',
            marginBottom: 20,
          }}
        />
      )}
      {children}
    </View>
  );

  return (
    <Modal
      accessibilityViewIsModal
      animationType={reducedMotion ? 'none' : 'slide'}
      onRequestClose={() => {
        if (dismissable) onDismiss();
      }}
      presentationStyle="overFullScreen"
      statusBarTranslucent
      transparent
      visible={open}
    >
      <View
        style={{
          flex: 1,
          justifyContent: 'flex-end',
          backgroundColor: dark ? 'rgba(0,0,0,0.64)' : 'rgba(24,24,28,0.32)',
        }}
      >
        <Pressable
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          onPress={() => {
            if (dismissable) onDismiss();
          }}
          style={StyleSheet.absoluteFill}
        />
        {dockToKeyboard ? (
          <KeyboardStickyView offset={{ opened: bottomSpace }} style={{ width: '100%' }}>
            {sheet}
          </KeyboardStickyView>
        ) : keyboardAvoiding ? (
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            style={{ width: '100%' }}
          >
            {sheet}
          </KeyboardAvoidingView>
        ) : (
          sheet
        )}
      </View>
    </Modal>
  );
}
