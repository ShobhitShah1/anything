import type { ExpoConfig } from 'expo/config';

const DEFAULT_ANDROID_ADMOB_APP_ID = 'ca-app-pub-1572023976353510~6182376253';
const iosUrlScheme = process.env.GOOGLE_IOS_URL_SCHEME;
const testApk = process.env.ANYTHING_TEST_APK === '1';
const compactApk = testApk || process.env.EAS_BUILD_PROFILE === 'preview-arm64';
const admobAndroidAppId = testApk
  ? 'ca-app-pub-3940256099942544~3347511713'
  : process.env.ADMOB_ANDROID_APP_ID || DEFAULT_ANDROID_ADMOB_APP_ID;
const admobIosAppId = process.env.ADMOB_IOS_APP_ID;

const androidProductionAdsReady = !testApk && !!admobAndroidAppId;
const iosProductionAdsReady =
  !!admobIosAppId &&
  !!process.env.EXPO_PUBLIC_ADMOB_IOS_NATIVE_UNIT_ID &&
  !!process.env.EXPO_PUBLIC_ADMOB_IOS_INTERSTITIAL_UNIT_ID;

const config: ExpoConfig = {
  name: testApk ? 'Anything Test' : 'Anything',
  icon: './assets/icon.png',
  slug: 'anything',
  scheme: testApk ? 'anything-test' : 'anything',
  version: '0.0.38',
  orientation: 'default',
  userInterfaceStyle: 'automatic',
  platforms: ['ios', 'android'],
  runtimeVersion: { policy: 'appVersion' },
  updates: {
    enabled: !testApk,
    url: 'https://u.expo.dev/46845190-3f80-495e-ba63-a888e2fdb9c7',
  },
  ios: {
    bundleIdentifier: 'app.anything.mobile',
    supportsTablet: true,
    icon: { light: './assets/icon-ios-light.png', dark: './assets/icon-ios-dark.png' },
  },
  android: {
    package: testApk ? 'app.anything.mobile.test' : 'app.anything.mobile',
    versionCode: 38,
    softwareKeyboardLayoutMode: 'resize',
    adaptiveIcon: {
      foregroundImage: './assets/icon-foreground.png',
      monochromeImage: './assets/android-icon-monochrome.png',
      backgroundColor: '#0d0d0f',
    },
  },
  plugins: [
    './plugins/with-android-launch.cjs',
    './plugins/with-android-share.cjs',
    [
      'expo-build-properties',
      {
        android: {
          cmakeVersion: process.platform === 'win32' ? '3.31.6' : undefined,
          enableMinifyInReleaseBuilds: !testApk,
          enableShrinkResourcesInReleaseBuilds: !testApk,
          enableBundleCompression: true,
          // Saved media uses FastImage/Glide; React Native Image only renders bundled artwork.
          gifEnabled: false,
          webpEnabled: false,
          extraProguardRules: '-keep class com.google.android.gms.internal.consent_sdk.** { *; }',
          // Keep Play's native library packaging and device support; compact APKs are opt-in.
          useLegacyPackaging: compactApk,
          buildArchs: compactApk ? ['arm64-v8a'] : ['armeabi-v7a', 'arm64-v8a', 'x86', 'x86_64'],
        },
      },
    ],
    './plugins/with-cmake.cjs',
    './plugins/with-android-res-configs.cjs',
    './plugins/with-firebase-analytics.cjs',
    './plugins/with-fingerprint-fix.cjs',
    // Test-only package uses Expo's generated debug signing key, never production credentials.
    ...(!testApk ? ['./plugins/with-signing.cjs'] : []),
    'expo-router',
    ['expo-navigation-bar', { enforceContrast: false }],
    'react-native-fast-image',
    'expo-asset',
    [
      'expo-share-intent',
      {
        iosShareExtensionName: 'Anything Share Extension',
        iosAppGroupIdentifier: 'group.app.anything.mobile',
        iosActivationRules: {
          NSExtensionActivationSupportsWebURLWithMaxCount: 1,
          NSExtensionActivationSupportsWebPageWithMaxCount: 1,
          NSExtensionActivationSupportsText: true,
          NSExtensionActivationSupportsImageWithMaxCount: 10,
          NSExtensionActivationSupportsMovieWithMaxCount: 1,
          NSExtensionActivationSupportsFileWithMaxCount: 5,
        },
        disableAndroid: true,
      },
    ],
    ...(admobAndroidAppId || admobIosAppId
      ? [
          [
            'react-native-google-mobile-ads',
            {
              ...(admobAndroidAppId ? { androidAppId: admobAndroidAppId } : {}),
              ...(admobIosAppId ? { iosAppId: admobIosAppId } : {}),
              delayAppMeasurementInit: true,
            },
          ] as [string, Record<string, unknown>],
        ]
      : []),
    [
      'expo-speech-recognition',
      {
        microphonePermission: 'Use your microphone to dictate text in Anything.',
        speechRecognitionPermission: 'Turn your speech into text as you speak in Anything.',
      },
    ],
    [
      'expo-image-picker',
      {
        photosPermission: 'Choose an image to save in your Anything collection.',
        cameraPermission: false,
      },
    ],
    ...(iosUrlScheme
      ? [
          ['@react-native-google-signin/google-signin', { iosUrlScheme }] as [
            string,
            Record<string, string>,
          ],
        ]
      : []),
  ],
  extra: {
    admobEnabled: androidProductionAdsReady || iosProductionAdsReady,
    admobAndroidEnabled: androidProductionAdsReady,
    admobIosEnabled: iosProductionAdsReady,
    eas: { projectId: '46845190-3f80-495e-ba63-a888e2fdb9c7' },
  },
};

export default config;
