const { withAppBuildGradle } = require('expo/config-plugins');

module.exports = function withAndroidResConfigs(config) {
  return withAppBuildGradle(config, (mod) => {
    const marker = '// Anything: keep only English string resources from third-party AARs.';

    if (!mod.modResults.contents.includes(marker)) {
      mod.modResults.contents += `
${marker}
android {
    defaultConfig {
        resourceConfigurations += ["en"]
    }
}
`;
    }

    return mod;
  });
};
