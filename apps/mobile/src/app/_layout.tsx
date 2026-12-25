import { Stack, useIsFocused, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import {
  ActivityIndicator,
  AppState,
  Keyboard,
  Platform,
  Pressable,
  Text,
  View,
} from 'react-native';
import { useEffect, useRef, type ReactNode } from 'react';
import * as SystemUI from 'expo-system-ui';
import { NavigationBar } from 'expo-navigation-bar';
import { SharedTransitionBoundary, useReducedMotion } from 'react-native-reanimated';
import { CollectionProvider, useCollection } from '../state/collection';
import { Feedback, FeedbackHost } from '../components/feedback';
import { UpdateNotice } from '../components/update-notice';
import { LaunchScreen } from '../components/launch-screen';
import { getAiAccess } from '../services/ai';
import { subscriptionSnapshot } from '../services/subscription';
import { SignInSheet } from '../components/sign-in-sheet';
import { ShareIntentListener } from '../components/share-intent-listener';
import { billingClient } from '../services/billing';
import { hasPro } from '../utils/billing-config';
import { confirmedFreeAccount } from '../utils/ad-eligibility';
import { isInterstitialShowing, syncAdsEligibility, warmAds } from '../services/ads';
import AndroidLaunch from '../../modules/anything-launch';

function ScreenTransitionBoundary({ children }: { children: ReactNode }) {
  const focused = useIsFocused();
  const reducedMotion = useReducedMotion();

  return (
    <SharedTransitionBoundary isActive={focused && !reducedMotion}>
      {children}
    </SharedTransitionBoundary>
  );
}

function Routes() {
  const state = useCollection();
  const segments = useSegments();
  const reduced = useReducedMotion();
  const { colors, dark, ready, error } = state;
  const systemBackgroundSet = useRef(false);
  const uid = state.user?.uid;
  const { setMembership, commit } = state;
  const reviewPending = state.data.reviewPrompt === 'pending';
  const route = segments[0];
  const canReviewHere =
    ready &&
    !state.signInPrompt &&
    (!route || route === 'index' || route === 'folder' || route === 'folders' || route === 'item');
  const reviewRouteReady = useRef(false);
  useEffect(() => {
    reviewRouteReady.current = canReviewHere;
  }, [canReviewHere]);

  useEffect(() => {
    if (Platform.OS === 'web' || !reviewPending || !canReviewHere) return;

    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const canPrompt = () =>
      reviewRouteReady.current &&
      AppState.currentState === 'active' &&
      !AndroidLaunch?.isShareActivity?.() &&
      !Keyboard.isVisible() &&
      !isInterstitialShowing();
    const requestReview = async () => {
      if (disposed || !canPrompt()) return;
      const storeReview = await import('expo-store-review');
      if (!(await storeReview.isAvailableAsync()) || disposed || !canPrompt()) return;

      let claimed = false;
      await commit((value) => {
        if (disposed || !canPrompt() || value.reviewPrompt !== 'pending') return value;
        claimed = true;

        return { ...value, reviewPrompt: 'requested' };
      });
      if (!claimed) return;
      if (canPrompt()) await storeReview.requestReview();
      else {
        await commit((value) =>
          value.reviewPrompt === 'requested' ? { ...value, reviewPrompt: 'pending' } : value,
        );
      }
    };
    const schedule = () => {
      clearTimeout(timer);
      // Give the return transition time to settle before presenting the system prompt.
      if (canPrompt()) timer = setTimeout(() => void requestReview().catch(() => {}), 1_200);
    };
    const change = AppState.addEventListener('change', schedule);
    const focus = Platform.OS === 'android' ? AppState.addEventListener('focus', schedule) : null;
    const keyboard = Keyboard.addListener('keyboardDidHide', schedule);
    schedule();

    return () => {
      disposed = true;
      clearTimeout(timer);
      change.remove();
      focus?.remove();
      keyboard.remove();
    };
  }, [canReviewHere, commit, reviewPending]);

  useEffect(() => {
    if (!uid) return;

    let disposed = false;
    let client: Awaited<ReturnType<typeof billingClient>> | undefined;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    let syncing = false;
    let customerUpdates = 0;
    const cached = subscriptionSnapshot(uid);
    let usagePaid: boolean | undefined = cached?.access?.paid;
    let billingActive: boolean | undefined = cached?.customer ? hasPro(cached.customer) : undefined;
    let usageChecked = !!cached?.access;
    const usageRequest = new AbortController();

    const applyMembership = () => {
      if (disposed || (usagePaid === undefined && billingActive === undefined)) return;
      setMembership({
        uid,
        active: usagePaid === true || billingActive === true,
        adsEligible: usageChecked && confirmedFreeAccount(usagePaid, billingActive),
      });
    };

    const changed = (info: Parameters<typeof hasPro>[0]) => {
      customerUpdates += 1;
      billingActive = hasPro(info);
      applyMembership();
    };

    const refreshCustomer = async () => {
      const value = await billingClient();
      if (disposed) return;
      if (!client) {
        client = value;
        client.addCustomerInfoUpdateListener(changed);
      }
      const updates = customerUpdates;
      const info = await value.getCustomerInfo();
      if (!disposed && updates === customerUpdates) changed(info);
    };

    const syncMembership = () => {
      if (disposed || syncing) return;
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = undefined;
      }
      syncing = true;
      const refreshUsage = getAiAccess(usageRequest.signal)
        .then((usage) => {
          usagePaid = usage.paid;
        })
        .finally(() => {
          usageChecked = true;
          applyMembership();
        });

      void Promise.allSettled([refreshUsage, refreshCustomer()]).then(() => {
        syncing = false;
        if (disposed) return;
        if (
          (usagePaid === undefined || billingActive === undefined) &&
          usagePaid !== true &&
          billingActive !== true &&
          attempts < 3
        ) {
          attempts += 1;
          retryTimer = setTimeout(syncMembership, 15_000);
        }
      });
    };

    applyMembership();
    syncMembership();

    const sub = AppState.addEventListener('change', (next) => {
      if (
        next === 'active' &&
        (usagePaid === undefined || billingActive === undefined) &&
        usagePaid !== true &&
        billingActive !== true
      ) {
        syncMembership();
      }
    });

    return () => {
      disposed = true;
      usageRequest.abort();
      if (retryTimer) clearTimeout(retryTimer);
      sub.remove();
      client?.removeCustomerInfoUpdateListener(changed);
    };
  }, [uid, setMembership]);

  useEffect(() => {
    void syncAdsEligibility(state.showAds);
  }, [state.showAds]);

  useEffect(() => {
    if (!state.showAds) return;

    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') warmAds();
    });

    return () => sub.remove();
  }, [state.showAds]);

  useEffect(() => {
    if (!ready || systemBackgroundSet.current) return;
    systemBackgroundSet.current = true;
    void SystemUI.setBackgroundColorAsync(colors.canvas).catch(() => {});
    // The native window color is only a startup fallback; screen surfaces follow collection state.
    // Updating both during a theme toggle repaints the window separately from the React views.
  }, [ready, colors.canvas]);

  if (!ready)
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: colors.canvas,
          justifyContent: 'center',
          padding: 28,
          gap: 20,
        }}
      >
        {error ? (
          <>
            <Feedback message={error} error />
            <Pressable onPress={() => void state.reload()}>
              <Text allowFontScaling={false} style={{ color: colors.accent }}>
                Retry loading collection
              </Text>
            </Pressable>
          </>
        ) : (
          <ActivityIndicator color={colors.ink} />
        )}
      </View>
    );

  return (
    <>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <NavigationBar style={dark ? 'light' : 'dark'} />
      <Stack
        screenLayout={({ children }) => (
          <ScreenTransitionBoundary>{children}</ScreenTransitionBoundary>
        )}
        screenOptions={{
          contentStyle: { backgroundColor: colors.canvas },
          headerStyle: { backgroundColor: colors.canvas },
          headerTintColor: colors.ink,
          headerShadowVisible: false,
          headerTransparent: true,
          headerTitle: '',
          headerBackVisible: false,
          statusBarStyle: dark ? 'light' : 'dark',
          headerTitleStyle: { fontSize: 18, fontWeight: '500' },
          headerBackButtonDisplayMode: 'minimal',
          animation: reduced ? 'fade' : 'default',
        }}
      >
        <Stack.Screen name="index" options={{ title: 'anything.' }} />
        <Stack.Screen
          name="capture"
          options={{
            title: 'New find',
            // Keep the opaque editor's underlying screen mounted during the Android reveal.
            presentation: Platform.OS === 'android' ? 'transparentModal' : 'fullScreenModal',
            animation: reduced ? 'fade' : Platform.OS === 'android' ? 'none' : 'slide_from_bottom',
            ...(Platform.OS === 'android' && !reduced
              ? { headerShown: false, contentStyle: { backgroundColor: 'transparent' } }
              : {}),
            gestureDirection: 'vertical',
          }}
        />
        <Stack.Screen name="item/[id]" options={{ title: 'Your find', animation: 'fade' }} />
        <Stack.Screen name="settings" options={{ title: 'Settings' }} />
        <Stack.Screen
          name="subscription"
          options={{
            title: 'Anything Pro',
            presentation: 'modal',
            headerTransparent: false,
            headerBackVisible: true,
          }}
        />
        <Stack.Screen name="folders" options={{ title: 'Folders' }} />
        <Stack.Screen name="folder/[id]" options={{ title: 'Folder' }} />
      </Stack>
      {segments[0] !== 'capture' && <FeedbackHost />}
      <UpdateNotice />
      <SignInSheet />
    </>
  );
}

export default function Layout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <KeyboardProvider>
        <CollectionProvider>
          <ShareIntentListener />
          <LaunchScreen>
            <Routes />
          </LaunchScreen>
        </CollectionProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}
