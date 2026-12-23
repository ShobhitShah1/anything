#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

# Use a fresh checkout/worktree: never regenerate a production Android project.
if [[ -e android || -e credentials.json || -e google-services.json || -n "${GOOGLE_SERVICES_JSON:-}" ]]; then
  echo 'Use a fresh checkout without Android output or production credentials.' >&2
  exit 1
fi

export ANYTHING_TEST_APK=1
export EXPO_NO_DOTENV=1
export CI=1
# Do not inherit public production service configuration from a developer shell.
for key in $(compgen -e | grep '^EXPO_PUBLIC_' || true); do
  unset "$key"
done
unset ADMOB_ANDROID_APP_ID ADMOB_IOS_APP_ID GOOGLE_IOS_URL_SCHEME
# This standalone build uses embedded JavaScript and the isolated Android package.
corepack yarn install --immutable
corepack yarn test
corepack yarn typecheck
corepack yarn exec expo prebuild --platform android --no-install

(
  cd android
  chmod +x gradlew
  ./gradlew :app:assembleRelease --no-daemon --max-workers=2
)

mkdir -p artifacts
cp android/app/build/outputs/apk/release/app-release.apk artifacts/anything-test-arm64.apk
echo 'APK: apps/mobile/artifacts/anything-test-arm64.apk'
