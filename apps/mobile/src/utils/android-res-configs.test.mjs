import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const pluginSource = readFileSync(
  new URL('../../plugins/with-android-res-configs.cjs', import.meta.url),
  'utf8',
);

test('withAndroidResConfigs appends English-only resourceConfigurations once', () => {
  const mod = { exports: {} };
  let applied;

  runInNewContext(pluginSource, {
    exports: mod.exports,
    module: mod,
    require(name) {
      if (name === 'expo/config-plugins') {
        return {
          withAppBuildGradle(config, fn) {
            applied = fn;

            return config;
          },
        };
      }
      throw new Error(`Unexpected require: ${name}`);
    },
  });

  mod.exports({});
  const once = applied({ modResults: { contents: 'android {}\n' } }).modResults.contents;
  const twice = applied({ modResults: { contents: once } }).modResults.contents;

  assert.match(once, /resourceConfigurations \+= \["en"\]/);
  assert.equal(twice, once);
});
