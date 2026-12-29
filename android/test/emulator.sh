#!/usr/bin/env bash
# Starts an emulated phone, runs the app's tests on it and collects what they saw in android/build/phone.
#   android/test/emulator.sh 36
set -euo pipefail
api="$1"
cd "$(dirname "$0")/.."
sdk="${ANDROID_HOME:?}"
tools="$sdk/cmdline-tools/latest/bin"
image="system-images;android-$api;google_apis;x86_64"
out="build/phone"
# avdmanager and the emulator look in different places when XDG_CONFIG_HOME is set, as on GitHub's computers.
export ANDROID_AVD_HOME="${ANDROID_AVD_HOME:-$HOME/.android/avd}"
mkdir -p "$out" "$ANDROID_AVD_HOME"

# Google's servers sometimes cut the phone (over a gigabyte) off halfway: the second time fetches what is missing.
# Not a pipe: "yes" is cut off at the end, and that would count as a failure.
fetch() { "$tools/sdkmanager" --install platform-tools emulator "$image" > "$out/sdk.log" 2>&1 < <(yes 2> /dev/null); }
fetch || fetch || { tr '\r' '\n' < "$out/sdk.log" | tail -20; exit 1; }
echo "Fetched after $SECONDS s"
echo no | "$tools/avdmanager" create avd --force --name phone --package "$image" --device pixel_6 > /dev/null

"$sdk/emulator/emulator" -avd phone -no-window -no-boot-anim -no-snapshot -gpu swiftshader_indirect -memory 4096 -cores 4 \
  -camera-back emulated -camera-front emulated > "$out/emulator.log" 2>&1 &
phone=$!
adb="$sdk/platform-tools/adb"
trap '"$adb" emu kill > /dev/null 2>&1 || true' EXIT
until [ "$("$adb" shell getprop sys.boot_completed 2> /dev/null)" = 1 ]; do
  if ! kill -0 $phone 2> /dev/null || [ $SECONDS -gt 420 ]; then
    echo "::error::The emulator didn't start"
    tail -40 "$out/emulator.log"
    exit 1
  fi
  sleep 1
done
echo "Started after $SECONDS s"
for scale in window_animation_scale transition_animation_scale animator_duration_scale; do "$adb" shell settings put global $scale 0; done
"$adb" shell svc power stayon false
"$adb" logcat -c || true

"$adb" install -r -t app/build/outputs/apk/debug/app-debug.apk > /dev/null
"$adb" install -r -t app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk > /dev/null
runner=app.sang.watch.debug.test/androidx.test.runner.AndroidJUnitRunner
"$adb" shell am instrument -w -r "$runner" > "$out/result.txt" || true
# The real pages too, when they are up on this computer, and then the app as people get it, updating itself.
# Older phones than Android 14 come with a WebView too old for them, and an emulator can't update it.
real=no
if [ "$api" -ge 34 ] && curl -sf -o /dev/null http://localhost:5173/; then
  real=yes
  "$adb" reverse tcp:5173 tcp:5173 > /dev/null
  "$adb" shell am instrument -w -r -e site real -e class app.sang.watch.RealSiteTest,app.sang.watch.RoomFilmTest "$runner" > "$out/real.txt" || true
fi
update=yes
if [ $real = yes ] && [ -s build/update/latest.json ]; then test/update.sh || update=no; fi

"$adb" logcat -d > "$out/logcat.txt" || true
# Android 11 shows an app's own files to nobody else.
if [ "$api" -lt 31 ]; then "$adb" root > /dev/null && "$adb" wait-for-device; fi
"$adb" pull /sdcard/Android/data/app.sang.watch.debug/files "$out/files" > /dev/null 2>&1 || true
echo "--- notes"; cat "$out/files/notes.txt" 2> /dev/null || true
echo "--- result"
grep -hE '^INSTRUMENTATION_STATUS: (test|stack)=|^OK|^FAILURES|^Tests run|^INSTRUMENTATION_(FAILED|ABORTED|RESULT)' "$out"/{result,real}.txt 2> /dev/null | sort -u | head -60 || true
grep -hA14 'stack=' "$out"/{result,real}.txt 2> /dev/null | grep -vE 'androidx|java\.|reflect|junit' | head -80 || true
grep -q '^OK (' "$out/result.txt"
[ $real = no ] || grep -q '^OK (' "$out/real.txt"
[ $update = yes ]
