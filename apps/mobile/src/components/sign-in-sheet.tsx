import { ActivityIndicator, Text, View } from 'react-native';
import { router } from 'expo-router';
import { BottomSheet } from './bottom-sheet';
import { auth } from '../services/auth';
import { useCollection } from '../state/collection';
import { Action, GoogleMark } from './ui';
import { Feedback } from './feedback';
import { type } from '../theme';

export function SignInSheet() {
  const state = useCollection();
  const { signInPrompt, user, busy, colors, error } = state;

  if (!signInPrompt || user) return null;

  const dismiss = () => state.setSignInPrompt(null);
  const signIn = async () => {
    await state.signIn();
    if (!auth?.currentUser) return;
    dismiss();
    if (signInPrompt === 'pro') router.push('/subscription');
    else state.setNotice('Signed in. Save your draft when you’re ready.');
  };

  return (
    <BottomSheet open onDismiss={dismiss} dismissable={!busy}>
      <View style={{ gap: 18, paddingBottom: 4 }}>
        <View style={{ gap: 10 }}>
          <Text
            allowFontScaling={false}
            accessibilityRole="header"
            style={{ ...type.title, color: colors.ink, fontWeight: '600' }}
          >
            {signInPrompt === 'pro' ? 'Sign in for Anything Pro' : 'Keep collecting.'}
          </Text>
          <Text
            allowFontScaling={false}
            style={{ color: colors.muted, fontSize: 15, lineHeight: 22 }}
          >
            {signInPrompt === 'pro'
              ? 'Connect your Google account to view plans and keep your subscription with you.'
              : 'You can keep 10 finds without an account. Sign in free to save more. Your finds and draft stay here.'}
          </Text>
        </View>
        {!!error && <Feedback message={error} error />}
        <View style={{ gap: 10, marginTop: 2 }}>
          <Action
            title={busy ? 'Connecting…' : 'Continue with Google'}
            leading={busy ? <ActivityIndicator color={colors.canvas} /> : <GoogleMark />}
            disabled={busy}
            onPress={() => void signIn()}
          />
          <Action title="Not now" secondary disabled={busy} onPress={dismiss} />
        </View>
      </View>
    </BottomSheet>
  );
}
