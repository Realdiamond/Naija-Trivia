#!/usr/bin/env bash
# Runs inside the "Try the Android app" workflow's emulator: installs the APK, opens the app, waits,
# then prints whether it is still running and Android's crash log, and saves a screenshot. Then it
# can open more screens by their links (sheyyousabi://<path>) and save a screenshot of each; the
# word "onboard" instead of a path goes through the first screens as a new player does (data
# choice, the taste test, "play as a guest"), for screens that need a player; "restart" closes
# the app and opens it again (when an over-the-air update it fetched takes over) and saves
# restart.png.
#   scripts/android-smoke.sh <app.apk> <output dir> [onboard] [restart] [path ...]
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

# Taps the first thing on screen whose words or accessibility label match a pattern (Python regex),
# looking again for up to 30 seconds while the screen loads.
tap() {
  for _ in $(seq 15); do
    adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
    adb shell cat /sdcard/ui.xml > "$out/ui.xml" 2>/dev/null
    xy=$(python3 - "$1" "$out/ui.xml" <<'PY'
import re, sys, xml.etree.ElementTree as ET
pattern = re.compile(sys.argv[1])
try:
    nodes = ET.parse(sys.argv[2]).iter('node')
except ET.ParseError:
    nodes = []
for n in nodes:
    if pattern.search(n.get('text', '')) or pattern.search(n.get('content-desc', '')):
        x1, y1, x2, y2 = map(int, re.findall(r'\d+', n.get('bounds', '')))
        print((x1 + x2) // 2, (y1 + y2) // 2)
        break
PY
)
    if [ -n "$xy" ]; then
      adb shell input tap $xy
      sleep 2
      return 0
    fi
    sleep 2
  done
  echo "Could not find \"$1\" on the screen."
  adb exec-out screencap -p > "$out/stuck.png" || true
  return 1
}

onboard() {
  tap '^Only what is needed$' || true
  tap '^Start playing$' || return 1
  for _ in 1 2 3; do
    tap '^A: ' || return 1
    tap '^(Next question|See my result)$' || return 1
  done
  tap '^Later, play as a guest$' || return 1
  echo "Went through the first screens as a guest."
}

for path in "$@"; do
  if [ "$path" = restart ]; then
    # Time for an update fetched at the last start to finish downloading, then a cold start.
    sleep 20
    adb shell am force-stop "$pkg"
    adb shell monkey -p "$pkg" -c android.intent.category.LAUNCHER 1 >/dev/null
    sleep 30
    adb exec-out screencap -p > "$out/restart.png" || true
    adb logcat -d | grep -iE "expo-updates|EXUpdates|updates" | tail -40 > "$out/updates.txt" || true
    echo "Opened the app again (restart.png, updates.txt)."
    continue
  fi
  if [ "$path" = onboard ]; then
    onboard || echo "### Could not get through the first screens (see stuck.png)." | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
    adb exec-out screencap -p > "$out/onboard.png" || true
    continue
  fi
  adb shell am start -a android.intent.action.VIEW -d "sheyyousabi://$path" "$pkg" >/dev/null
  sleep 12
  adb exec-out screencap -p > "$out/${path//\//-}.png" || true
  echo "Saved a screenshot of $path."
done
