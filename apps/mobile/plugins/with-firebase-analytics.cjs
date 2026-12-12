/* global __dirname */
const { existsSync } = require('node:fs');
const { join } = require('node:path');
const { AndroidConfig, withAndroidManifest, withAppBuildGradle } = require('expo/config-plugins');

module.exports = function withFirebaseAnalytics(config) {
  const googleServicesFile =
    process.env.GOOGLE_SERVICES_JSON ||
    (existsSync(join(__dirname, '../google-services.json')) ? './google-services.json' : undefined);

  if (!googleServicesFile) return config;
  config.android = { ...config.android, googleServicesFile };

  config = withAppBuildGradle(config, (mod) => {
    // Analytics 24 requires newer Kotlin metadata than Expo SDK 58's compiler supports.
    const analytics = `
dependencies {
    implementation 'com.google.firebase:firebase-analytics:23.2.0'
}
`;
    const analyticsBlock =
      /\r?\ndependencies \{\s*(?:implementation platform\('com\.google\.firebase:firebase-bom:[^']+'\)\s*)?implementation 'com\.google\.firebase:firebase-analytics(?::[^']+)?'\s*\}\r?\n/;
    const contents = mod.modResults.contents;

    mod.modResults.contents = analyticsBlock.test(contents)
      ? contents.replace(analyticsBlock, analytics)
      : contents + analytics;

    return mod;
  });

  return withAndroidManifest(config, (mod) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults);

    for (const name of [
      'google_analytics_adid_collection_enabled',
      'google_analytics_default_allow_ad_personalization_signals',
    ]) {
      AndroidConfig.Manifest.addMetaDataItemToMainApplication(app, name, 'false');
    }

    return mod;
  });
};
