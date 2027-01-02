#!/usr/bin/env bash
# Starts an emulated phone, runs the app's tests on it and collects what they saw in android/build/phone.
#   android/test/emulator.sh 36
set -euo pipefail
source "$(dirname "$0")/start.sh" "$1"

"$adb" install -r -t app/build/outputs/apk/debug/app-debug.apk > /dev/null
"$adb" install -r -t app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk > /dev/null
runner=app.sang.watch.debug.test/androidx.test.runner.AndroidJUnitRunner
# One that hangs is cut off, so that what came before it is told below.
timeout 480 "$adb" shell am instrument -w -r "$runner" > "$out/result.txt" || echo "::warning::The tests ended with $?"
# The real pages too, when they are up on this computer, and then the app as people get it, updating itself.
# Older phones than Android 14 come with a WebView too old for them, and an emulator can't update it.
real=no
if [ "$api" -ge 34 ] && curl -sf -o /dev/null http://localhost:5173/; then
  real=yes
  "$adb" reverse tcp:5173 tcp:5173 > /dev/null
  timeout 240 "$adb" shell am instrument -w -r -e site real -e class app.sang.watch.RealSiteTest,app.sang.watch.RoomFilmTest "$runner" > "$out/real.txt" || echo "::warning::The real pages ended with $?"
fi
update=yes
if [ $real = yes ] && [ -s build/update/latest.json ]; then test/update.sh || update=no; fi

timeout 60 "$adb" logcat -d > "$out/logcat.txt" || true
# Android 11 shows an app's own files to nobody else. A busy phone can turn the first ask down, and then the notes and
# pictures that say what went wrong would be missing.
if [ "$api" -lt 31 ]; then
  for _ in $(seq 20); do "$adb" root > /dev/null 2>&1 && break; sleep 1; done
  "$adb" wait-for-device
fi
"$adb" pull /sdcard/Android/data/app.sang.watch.debug/files "$out/files" > /dev/null 2>&1 || true
echo "--- notes"; cat "$out/files/notes.txt" 2> /dev/null || true
echo "--- result"
echo "Last: $(grep -h "test=" "$out"/{result,real}.txt 2> /dev/null | tail -1)"
grep -hE '^INSTRUMENTATION_STATUS: (test|stack)=|^OK|^FAILURES|^Tests run|^INSTRUMENTATION_(FAILED|ABORTED|RESULT)' "$out"/{result,real}.txt 2> /dev/null | sort -u | head -60 || true
grep -hA14 'stack=' "$out"/{result,real}.txt 2> /dev/null | grep -vE 'androidx|java\.|reflect|junit' | head -80 || true
grep -q '^OK (' "$out/result.txt"
[ $real = no ] || grep -q '^OK (' "$out/real.txt"
[ $update = yes ]
