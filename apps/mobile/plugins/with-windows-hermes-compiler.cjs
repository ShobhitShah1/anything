const { withAppBuildGradle } = require('expo/config-plugins');

module.exports = function withWindowsHermesCompiler(config) {
  return withAppBuildGradle(config, (config) => {
    const marker = '// Anything: use the Hermes console compiler on Windows.';
    if (!config.modResults.contents.includes(marker)) {
      config.modResults.contents += `
${marker}
if (org.gradle.internal.os.OperatingSystem.current().isWindows()) {
    react {
        def defaultCommand = hermesCommand.get()
        def consoleCommand = defaultCommand.replace('%OS-BIN%/hermesc', 'win64-bin/ghermesc.exe')
        if (consoleCommand != defaultCommand && new File(consoleCommand).isFile()) {
            hermesCommand = consoleCommand
        }
    }
}
`;
    }

    return config;
  });
};
