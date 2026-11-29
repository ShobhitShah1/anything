import { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { BottomSheet } from './bottom-sheet';
import { useCollection } from '../state/collection';
import { haptic } from '../utils/haptics';
import { Action } from './ui';
import { Feedback } from './feedback';
import { radius, type } from '../theme';

export function DeleteSheet({
  open,
  title,
  description,
  confirmLabel = 'Delete',
  onDismiss,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  onDismiss: () => void;
  onConfirm: () => Promise<void>;
}) {
  const { colors } = useCollection();
  const [busy, setBusy] = useState(false);
  const [error, setLocalError] = useState('');
  const inFlight = useRef(false);
  const confirm = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setLocalError('');
    setBusy(true);
    try {
      await onConfirm();
      haptic.confirm();
      onDismiss();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Could not delete. Please try again.';

      haptic.reject();
      setLocalError(message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  return (
    <BottomSheet open={open} onDismiss={onDismiss} dismissable={!busy}>
      <View style={{ gap: 18, paddingBottom: 4 }}>
        <View style={{ gap: 10 }}>
          <Text
            allowFontScaling={false}
            accessibilityRole="header"
            style={{ ...type.title, color: colors.ink, fontWeight: '600' }}
          >
            {title}
          </Text>
          <Text allowFontScaling={false} style={{ color: colors.muted, ...type.body }}>
            {description}
          </Text>
        </View>
        {!!error && <Feedback message={error} error onDismiss={() => setLocalError('')} />}
        <View style={{ gap: 10, marginTop: 2 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: busy }}
            disabled={busy}
            onPress={() => void confirm()}
            style={{
              minHeight: 52,
              borderRadius: radius.pill,
              padding: 14,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: colors.danger,
              opacity: busy ? 0.65 : 1,
            }}
          >
            {busy ? (
              <ActivityIndicator color={colors.paper} />
            ) : (
              <Text
                allowFontScaling={false}
                style={{ color: colors.paper, fontSize: 15, fontWeight: '600' }}
              >
                {confirmLabel}
              </Text>
            )}
          </Pressable>
          <Action title="Cancel" secondary disabled={busy} onPress={onDismiss} />
        </View>
      </View>
    </BottomSheet>
  );
}
