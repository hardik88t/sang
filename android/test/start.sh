# Starts an emulated phone that goes away with the script that asked for it, and leaves $adb and $out behind.
#   source "$(dirname "$0")/start.sh" 36
api="$1"
cd "$(dirname "${BASH_SOURCE[0]}")/.."
sdk="${ANDROID_HOME:?}"
tools="$sdk/cmdline-tools/latest/bin"
image="system-images;android-$api;google_apis;x86_64"
out="build/phone"
# avdmanager and the emulator look in different places when XDG_CONFIG_HOME is set, as on GitHub's computers.
export ANDROID_AVD_HOME="${ANDROID_AVD_HOME:-$HOME/.android/avd}"
mkdir -p "$out" "$ANDROID_AVD_HOME"

# The emulator needs the processor's virtualisation, which GitHub's computers have but keep for root.
if [ -n "${GITHUB_ACTIONS:-}" ]; then sudo chmod 666 /dev/kvm; fi
# Google's servers sometimes cut the phone (over a gigabyte) off halfway: the second time fetches what is missing.
# Not a pipe: "yes" is cut off at the end, and that would count as a failure.
fetch() { "$tools/sdkmanager" --install platform-tools emulator "$image" > "$out/sdk.log" 2>&1 < <(yes 2> /dev/null); }
fetch || fetch || { tr '\r' '\n' < "$out/sdk.log" | tail -20; exit 1; }
echo "Fetched after $SECONDS s"
echo no | "$tools/avdmanager" create avd --force --name phone --package "$image" --device pixel_6 > /dev/null

"$sdk/emulator/emulator" -avd phone -no-window -no-boot-anim -no-snapshot -gpu ${GPU:-swiftshader_indirect} -memory 4096 -cores 4 ${MORE:-} \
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
# Android's own card "Viewing full screen" comes once on a phone and would lie on the film in the tests.
"$adb" shell settings put secure immersive_mode_confirmations confirmed
"$adb" shell svc power stayon false
"$adb" logcat -c || true
