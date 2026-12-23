const { withProjectBuildGradle } = require('expo/config-plugins');

module.exports = function withWorkletsApiTarget(config) {
  return withProjectBuildGradle(config, (config) => {
    const marker =
      '// Anything: define WORKLETS_STABLE_API_TARGET for native modules using Worklets 0.15+';

    if (!config.modResults.contents.includes(marker)) {
      config.modResults.contents += `
${marker}
subprojects { project ->
    if (['expo-modules-core', 'react-native-gesture-handler'].contains(project.name)) {
        project.afterEvaluate {
            def cmakeConfig = project.android?.defaultConfig?.externalNativeBuild?.cmake
            if (cmakeConfig != null) {
                def workletsTargetFile = new File(project.buildDir, "generated/worklets_target.cmake")
                workletsTargetFile.parentFile.mkdirs()
                workletsTargetFile.text = 'add_compile_definitions(WORKLETS_STABLE_API_TARGET="0.14.0")\\n'
                cmakeConfig.arguments(
                    "-DCMAKE_PROJECT_INCLUDE=" + workletsTargetFile.absolutePath.replace('\\\\', '/')
                )
            }
        }
    }
}
`;
    }

    return config;
  });
};
