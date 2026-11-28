const {
  AndroidConfig,
  withAndroidManifest,
  withAndroidStyles,
  withMainActivity,
} = require('expo/config-plugins');
const { readFileSync, writeFileSync } = require('node:fs');
const { dirname, join } = require('node:path');

const send = 'android.intent.action.SEND';
const sendMultiple = 'android.intent.action.SEND_MULTIPLE';

const shareFilter = (action, mimeType) => ({
  action: [{ $: { 'android:name': action } }],
  category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
  data: [{ $: { 'android:mimeType': mimeType } }],
});

module.exports = function withAndroidShare(config) {
  config = withAndroidManifest(config, (mod) => {
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults);
    const main = AndroidConfig.Manifest.getMainActivityOrThrow(mod.modResults);

    // Re-running prebuild must also remove filters installed by the previous share plugin.
    main['intent-filter'] = main['intent-filter']?.filter(
      (filter) => !filter.action?.some(({ $ }) => [send, sendMultiple].includes($['android:name'])),
    );
    application.activity = application.activity.filter(
      ({ $ }) => $['android:name'] !== '.ShareActivity',
    );
    application.activity.push({
      $: {
        'android:name': '.ShareActivity',
        'android:exported': 'true',
        'android:theme': '@style/AnythingShareTheme',
        'android:taskAffinity': '',
        'android:excludeFromRecents': 'true',
        'android:configChanges':
          'keyboard|keyboardHidden|orientation|screenLayout|screenSize|smallestScreenSize|uiMode',
      },
      'intent-filter': [shareFilter(send, '*/*'), shareFilter(sendMultiple, 'image/*')],
    });

    return mod;
  });

  config = withAndroidStyles(config, (mod) => {
    const styles = (mod.modResults.resources.style ??= []);
    const properties = {
      windowIsTranslucent: 'true',
      windowBackground: '@android:color/transparent',
      windowNoTitle: 'true',
      windowDisablePreview: 'true',
      backgroundDimEnabled: 'false',
      statusBarColor: '@android:color/transparent',
      navigationBarColor: '@android:color/transparent',
    };
    mod.modResults.resources.style = [
      ...styles.filter(({ $ }) => $.name !== 'AnythingShareTheme'),
      {
        $: { name: 'AnythingShareTheme', parent: 'AppTheme' },
        item: Object.entries(properties).map(([name, _]) => ({
          $: { name: `android:${name}` },
          _,
        })),
      },
    ];

    return mod;
  });

  return withMainActivity(config, (mod) => {
    const template = readFileSync(
      join(mod.modRequest.projectRoot, 'plugins', 'android', 'ShareActivity.kt'),
      'utf8',
    );
    const source = template.replace('package anything.share', `package ${mod.android.package}`);
    writeFileSync(join(dirname(mod.modResults.path), 'ShareActivity.kt'), source);

    return mod;
  });
};
