import { Platform } from 'react-native';
import Constants from 'expo-constants';
import mobileAds, {
  AdEventType,
  AdsConsent,
  InterstitialAd,
  NativeAd,
  TestIds,
} from 'react-native-google-mobile-ads';
import { shouldShowInterstitial } from '../utils/ad-eligibility';

const DEFAULT_ANDROID_NATIVE_UNIT_ID = 'ca-app-pub-1572023976353510/8598436393';
const DEFAULT_ANDROID_INTERSTITIAL_UNIT_ID = 'ca-app-pub-1572023976353510/9586591149';

function adConfig() {
  const extra = Constants.expoConfig?.extra;
  const platformEnabled =
    Platform.OS === 'ios'
      ? extra?.admobIosEnabled === true && extra?.admobEnabled === true
      : Platform.OS === 'android'
        ? extra?.admobAndroidEnabled !== false && extra?.admobEnabled !== false
        : false;

  return { platformEnabled };
}

export function nativeAdUnitId(): string | null {
  const { platformEnabled } = adConfig();

  if (!platformEnabled) return null;
  if (__DEV__) return TestIds.NATIVE;

  return Platform.OS === 'ios'
    ? process.env.EXPO_PUBLIC_ADMOB_IOS_NATIVE_UNIT_ID || null
    : process.env.EXPO_PUBLIC_ADMOB_ANDROID_NATIVE_UNIT_ID || DEFAULT_ANDROID_NATIVE_UNIT_ID;
}

export function interstitialAdUnitId(): string | null {
  const { platformEnabled } = adConfig();

  if (!platformEnabled) return null;
  if (__DEV__) return TestIds.INTERSTITIAL;

  return Platform.OS === 'ios'
    ? process.env.EXPO_PUBLIC_ADMOB_IOS_INTERSTITIAL_UNIT_ID || null
    : process.env.EXPO_PUBLIC_ADMOB_ANDROID_INTERSTITIAL_UNIT_ID ||
        DEFAULT_ANDROID_INTERSTITIAL_UNIT_ID;
}

let sdkReady = false;
let initPromise: Promise<boolean> | null = null;
const readyListeners = new Set<(ready: boolean) => void>();

export function isAdsReady(): boolean {
  return sdkReady;
}

export function subscribeAdsReady(listener: (ready: boolean) => void): () => void {
  readyListeners.add(listener);

  return () => {
    readyListeners.delete(listener);
  };
}

export function ensureAdsReady(): Promise<boolean> {
  const { platformEnabled } = adConfig();

  if (!platformEnabled) return Promise.resolve(false);
  if (sdkReady) return Promise.resolve(true);
  if (initPromise) return initPromise;

  initPromise = (async () => {
    let consentError = false;

    try {
      await AdsConsent.gatherConsent();
    } catch (error) {
      consentError = true;
      if (__DEV__) console.warn('[Anything Ads] Consent check failed', error);
    }

    try {
      const info = await AdsConsent.getConsentInfo();

      if (!info.canRequestAds && !(__DEV__ && consentError)) {
        if (__DEV__) console.warn('[Anything Ads] Consent does not allow ads yet', info);

        return false;
      }
      await mobileAds().initialize();
      sdkReady = true;
      readyListeners.forEach((listener) => listener(true));

      return true;
    } catch (error) {
      if (__DEV__) console.warn('[Anything Ads] SDK initialization failed', error);

      return false;
    } finally {
      initPromise = null;
    }
  })();

  return initPromise;
}

const sessionStartedAt = Date.now();
const ERROR_BACKOFF_MS = 30_000;
const NATIVE_POOL_TARGET = 3;
const NATIVE_MAX_AGE_MS = 45 * 60_000;

let adsAllowed = false;
let interstitial: InterstitialAd | null = null;
let interstitialLoaded = false;
let interstitialShowing = false;
let lastShownAt = 0;
let lastLoadFailedAt = 0;
let actionsSinceLast = 0;
let cleanupListeners: (() => void) | null = null;

type PooledNativeAd = { ad: NativeAd; loadedAt: number; unitId: string };
let nativePool: PooledNativeAd[] = [];
let nativeInflight = 0;
let nativePoolFailedAt = 0;

function pruneNativePool(unitId: string) {
  const now = Date.now();

  nativePool = nativePool.filter((entry) => {
    const valid = entry.unitId === unitId && now - entry.loadedAt < NATIVE_MAX_AGE_MS;

    if (!valid) entry.ad.destroy();

    return valid;
  });
}

function clearNativePool() {
  for (const entry of nativePool) {
    entry.ad.destroy();
  }
  nativePool = [];
  nativePoolFailedAt = 0;
}

function warmNativePool() {
  if (!adsAllowed || !sdkReady || nativeInflight >= NATIVE_POOL_TARGET) return;
  if (nativePoolFailedAt > 0 && Date.now() - nativePoolFailedAt < ERROR_BACKOFF_MS) return;

  const unitId = nativeAdUnitId();

  if (!unitId) return;
  pruneNativePool(unitId);

  while (nativePool.length + nativeInflight < NATIVE_POOL_TARGET) {
    nativeInflight += 1;
    void NativeAd.createForAdRequest(unitId)
      .then((ad) => {
        if (!adsAllowed || !sdkReady || nativeAdUnitId() !== unitId) {
          ad.destroy();

          return;
        }
        nativePoolFailedAt = 0;
        nativePool.push({ ad, loadedAt: Date.now(), unitId });
      })
      .catch((error) => {
        nativePoolFailedAt = Date.now();
        if (__DEV__) console.warn('[Anything Ads] Native ad load failed', error);
      })
      .finally(() => {
        nativeInflight = Math.max(0, nativeInflight - 1);
      });
  }
}

export function takePreloadedNativeAd(unitId: string): NativeAd | null {
  if (!adsAllowed || !sdkReady) return null;
  pruneNativePool(unitId);
  const entry = nativePool.shift();

  warmNativePool();

  return entry?.ad ?? null;
}

export function acquireNativeAd(unitId: string): Promise<NativeAd> {
  const pooled = takePreloadedNativeAd(unitId);

  if (pooled) return Promise.resolve(pooled);
  warmAds();

  return NativeAd.createForAdRequest(unitId);
}

function disposeInterstitial() {
  cleanupListeners?.();
  cleanupListeners = null;
  interstitial?.removeAllListeners();
  interstitial = null;
  interstitialLoaded = false;
  interstitialShowing = false;
}

function preloadInterstitial() {
  if (!adsAllowed || !sdkReady || interstitial || interstitialShowing) return;
  if (lastLoadFailedAt > 0 && Date.now() - lastLoadFailedAt < ERROR_BACKOFF_MS) return;

  const unitId = interstitialAdUnitId();

  if (!unitId) return;

  try {
    const ad = InterstitialAd.createForAdRequest(unitId);

    interstitial = ad;
    interstitialLoaded = false;

    const unsubLoaded = ad.addAdEventListener(AdEventType.LOADED, () => {
      if (interstitial !== ad) return;
      interstitialLoaded = true;
      lastLoadFailedAt = 0;
    });
    const unsubOpened = ad.addAdEventListener(AdEventType.OPENED, () => {
      if (interstitial !== ad) return;
      interstitialShowing = true;
    });
    const unsubClosed = ad.addAdEventListener(AdEventType.CLOSED, () => {
      if (interstitial !== ad) return;
      lastShownAt = Date.now();
      actionsSinceLast = 0;
      disposeInterstitial();
      if (adsAllowed) warmAds();
    });
    const unsubError = ad.addAdEventListener(AdEventType.ERROR, (error) => {
      if (interstitial !== ad) return;
      lastLoadFailedAt = Date.now();
      if (__DEV__) console.warn('[Anything Ads] Interstitial ad load failed', error);
      disposeInterstitial();
    });

    cleanupListeners = () => {
      unsubLoaded();
      unsubOpened();
      unsubClosed();
      unsubError();
    };
    ad.load();
  } catch {
    disposeInterstitial();
  }
}

export function warmAds() {
  if (!adsAllowed) return;
  if (!sdkReady) {
    void ensureAdsReady().then((ready) => {
      if (ready && adsAllowed) {
        preloadInterstitial();
        warmNativePool();
      }
    });

    return;
  }

  preloadInterstitial();
  warmNativePool();
}

export async function syncAdsEligibility(allowed: boolean) {
  adsAllowed = allowed;
  if (!allowed) {
    disposeInterstitial();
    clearNativePool();

    return;
  }

  const ready = await ensureAdsReady();

  if (!adsAllowed || !ready) return;
  preloadInterstitial();
  warmNativePool();
}

export function isInterstitialShowing() {
  return interstitialShowing;
}

export function noteAdTransition() {
  if (!adsAllowed) return;
  actionsSinceLast += 1;

  if (!sdkReady) {
    warmAds();

    return;
  }

  if (
    shouldShowInterstitial({
      enabled: adsAllowed,
      loaded: interstitialLoaded,
      showing: interstitialShowing,
      now: Date.now(),
      sessionStartedAt,
      lastShownAt,
      actionsSinceLast,
    })
  ) {
    const ad = interstitial;

    if (!ad) return;
    interstitialShowing = true;
    void ad.show().catch(() => {
      interstitialShowing = false;
      disposeInterstitial();
      warmNativePool();
    });

    return;
  }

  preloadInterstitial();
  warmNativePool();
}
