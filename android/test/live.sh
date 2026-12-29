#!/usr/bin/env bash
# Gets the app from the beta as people do and opens it on a phone. It has to be signed with the key phones know, and the
# site has to come up in it. No picture is kept: it would show the address, and what a workflow keeps is public.
#   SANG_WORKER_DOMAIN=… SANG_APP_FINGERPRINT=… android/test/live.sh 36
set -euo pipefail
source "$(dirname "$0")/start.sh" "$1"
app=app.sang.watch
domain="$(node --input-type=module -e "import { betaDomain } from '../apps/server/scripts/config.ts'; console.log(betaDomain(process.env.SANG_WORKER_DOMAIN))")"
if [ -n "${GITHUB_ACTIONS:-}" ]; then echo "::add-mask::$domain"; fi

curl -fsSL --retry 2 -o build/live.apk "https://$domain/app/sang.apk"
signer="$(ls -d "$sdk"/build-tools/* | sort -V | tail -1)/apksigner"
print="$("$signer" verify --print-certs build/live.apk | awk '/certificate SHA-256 digest:/ && !seen++ { print $NF }')"
wanted="$(tr -d ':' <<< "${SANG_APP_FINGERPRINT:?}" | tr 'A-F' 'a-f')"
[ "$print" = "$wanted" ] || { echo "::error::The beta gives out an app signed with another key: $print"; exit 1; }

"$adb" install build/live.apk > /dev/null
"$adb" shell input keyevent KEYCODE_WAKEUP
"$adb" shell wm dismiss-keyguard
"$adb" shell svc power stayon true
"$adb" shell monkey -p $app -c android.intent.category.LAUNCHER 1 > /dev/null 2>&1
# On a phone that has just started, "uiautomator" gives up when the screen isn't still for a second: it leaves no file, and
# doesn't call that a failure. So it's asked again until it has seen the page.
look() { "$adb" shell 'rm -f /sdcard/screen.xml; uiautomator dump /sdcard/screen.xml 2>&1; cat /sdcard/screen.xml 2>&1' || true; }
end=$((SECONDS + 90))
screen=
until [[ "$screen" == *'Sign in to Sang'* ]]; do
  if [ $SECONDS -gt $end ]; then
    echo "::error::The app is open, but the site's first page isn't in it. It says:"
    grep -oE '(text|content-desc)="[^"]+"' <<< "$screen" | sort -u || echo "$screen"
    exit 1
  fi
  sleep 1
  screen="$(look)"
done
echo "Version $("$adb" shell dumpsys package $app | sed -n 's/.*versionName=//p' | head -1) opens the beta: $(stat -c %s build/live.apk) bytes, signed with $print"
