#!/usr/bin/env bash
set -euo pipefail
pkg=com.melodycascade.game
mkdir -p shots
trap 'adb logcat -d > shots/android-log.txt || true; adb exec-out screencap -p > shots/android-last.png || true' EXIT
adb shell settings put global hide_error_dialogs 1
adb install -r MelodyCascade.apk
adb logcat -c
adb shell am start -W -n "$pkg/.MainActivity"
pid=""
for _ in $(seq 60); do
  pid=$(adb shell pidof "$pkg" | tr -d '\r' || true)
  if [ -n "$pid" ] && adb shell cat /proc/net/unix | grep "webview_devtools_remote_$pid" >/dev/null; then break; fi
  sleep 1
done
adb forward tcp:9333 "localabstract:webview_devtools_remote_$pid"
node tests/e2e.mjs android 9333
if adb logcat -d | grep -A5 "FATAL EXCEPTION" | grep "$pkg" >/dev/null; then echo "App crashed"; exit 1; fi
test "$(adb shell pidof "$pkg" | tr -d '\r')" = "$pid"
