#!/usr/bin/env bash
# Runs inside the "Try the Android app" workflow's emulator: installs the APK, opens the app, waits,
# then prints whether it is still running and Android's crash log, and saves a screenshot. Then it
# can open more screens by their links (sheyyousabi://<path>) and save a screenshot of each.
#   scripts/android-smoke.sh <app.apk> <output dir> [path ...]
set -u
apk="$1"
out="$2"
shift 2
pkg=ng.sheyyousabi.app
mkdir -p "$out"

adb install -r "$apk" || { echo "Could not install the APK."; exit 1; }
adb logcat -c
adb shell monkey -p "$pkg" -c android.intent.category.LAUNCHER 1 >/dev/null
# Long enough for the splash, the JS bundle and the first screen on an emulator.
sleep 40
adb exec-out screencap -p > "$out/screen.png" || true
adb logcat -d > "$out/logcat.txt" || true
adb logcat -d -b crash > "$out/crash.txt" || true

echo "::group::Android crash log"
cat "$out/crash.txt"
echo "::endgroup::"
echo "::group::Errors from the app (AndroidRuntime, ReactNativeJS, Expo)"
grep -E "AndroidRuntime|ReactNativeJS|ReactNative|Expo|FATAL|Exception|Error" "$out/logcat.txt" | tail -300
echo "::endgroup::"

if adb shell pidof "$pkg" >/dev/null; then
  echo "### The app opened and is still running after 40 seconds." | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
else
  echo "### The app is not running: it crashed or closed. See the crash log above." | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
  exit 1
fi

for path in "$@"; do
  adb shell am start -a android.intent.action.VIEW -d "sheyyousabi://$path" "$pkg" >/dev/null
  sleep 12
  adb exec-out screencap -p > "$out/${path//\//-}.png" || true
  echo "Saved a screenshot of $path."
done
