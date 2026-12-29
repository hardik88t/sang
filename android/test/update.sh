#!/usr/bin/env bash
# Puts the app on a phone as people get it (made small, signed) and lets it fetch and install the next version from the
# real site on this computer. Nothing here is the real key: it is made for this one run.
#   android/test/update.sh build    makes the two versions and gives the second one to the site
#   android/test/update.sh          installs the first on the phone that is on, and presses Update
set -euo pipefail
cd "$(dirname "$0")/.."
out="$PWD/build/phone"
apks="$PWD/build/update"
first=2026010101
next=2026010102
mkdir -p "$out" "$apks"

if [ "${1:-}" = build ]; then
  export SANG_KEYSTORE="$apks/only-for-tests.p12" SANG_KEYSTORE_PASSWORD=only-for-tests SANG_KEY_ALIAS=test
  rm -f "$SANG_KEYSTORE"
  keytool -genkeypair -alias test -keyalg RSA -keysize 2048 -validity 30 -dname CN=test -storetype PKCS12 \
    -keystore "$SANG_KEYSTORE" -storepass "$SANG_KEYSTORE_PASSWORD" 2> /dev/null
  for code in $first $next; do
    ./gradlew -q --no-configuration-cache -Psang.origin=http://localhost:5173 -Psang.code=$code -Psang.version="$code" :app:assembleRelease
    cp app/build/outputs/apk/release/app-release.apk "$apks/$code.apk"
  done
  bytes="$(stat -c %s "$apks/$next.apk")"
  # As if older versions couldn't be used any more, so that the question stays on the screen until it is pressed.
  echo "{\"code\":$next,\"version\":\"$next\",\"minCode\":$next,\"bytes\":$bytes,\"sha256\":\"$(sha256sum "$apks/$next.apk" | cut -d' ' -f1)\",\"url\":\"/app/$next.apk\"}" > "$apks/latest.json"
  cd ../apps/server
  npx wrangler kv key put --local --binding APP "$next.apk" --path "$apks/$next.apk" --metadata "{\"bytes\":$bytes}" > /dev/null
  npx wrangler kv key put --local --binding APP latest.json --path "$apks/latest.json" > /dev/null
  exit 0
fi

adb="${ANDROID_HOME:?}/platform-tools/adb"
app=app.sang.watch
version() { "$adb" shell dumpsys package $app | sed -n 's/.*versionCode=\([0-9]*\).*/\1/p' | head -1; }
shot() { "$adb" exec-out screencap -p > "$out/$1.png" || true; }

# Where on the screen a button is, by its words.
place() {
  "$adb" shell uiautomator dump /sdcard/screen.xml > /dev/null 2>&1 || return 1
  "$adb" shell cat /sdcard/screen.xml | tr '>' '\n' | grep -iE "(text|content-desc)=\"$1\"" | grep 'clickable="true"' |
    sed -n 's/.*bounds="\[\([0-9]*\),\([0-9]*\)\]\[\([0-9]*\),\([0-9]*\)\]".*/\1 \2 \3 \4/p' | tail -1
}
press() {
  local end=$((SECONDS + $2)) at
  until at="$(place "$1")" && [ -n "$at" ]; do
    if [ $SECONDS -gt $end ]; then echo "::error::Nothing to press that says $1"; shot "update-no-button"; return 1; fi
    sleep 1
  done
  read -r left top right bottom <<< "$at"
  "$adb" shell input tap $(((left + right) / 2)) $(((top + bottom) / 2))
}

"$adb" reverse tcp:5173 tcp:5173 > /dev/null
"$adb" uninstall $app > /dev/null 2>&1 || true
"$adb" install "$apks/$first.apk" > /dev/null
"$adb" shell appops set $app REQUEST_INSTALL_PACKAGES allow
"$adb" shell monkey -p $app -c android.intent.category.LAUNCHER 1 > /dev/null 2>&1
press Update 90
shot update-asked
end=$((SECONDS + 90))
until [ "$(version)" = $next ]; do
  if [ $SECONDS -gt $end ]; then echo "::error::Still version $(version)"; shot update-failed; exit 1; fi
  # Android asks too, the first time. Its button is another one, with the same word.
  at="$(place 'Update|Install' || true)"
  if [ -n "$at" ]; then
    shot update-android-asks
    read -r left top right bottom <<< "$at"
    "$adb" shell input tap $(((left + right) / 2)) $(((top + bottom) / 2))
  fi
  sleep 1
done
echo "The app brought itself from $first to $next"
"$adb" shell monkey -p $app -c android.intent.category.LAUNCHER 1 > /dev/null 2>&1
sleep 5
shot update-done
"$adb" shell pidof $app > /dev/null || { echo "::error::The new version doesn't start"; exit 1; }
