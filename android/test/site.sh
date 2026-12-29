#!/usr/bin/env bash
# The real site on this computer, as built for the live one, for test/emulator.sh to open in the app. Any name signs in.
set -euo pipefail
cd "$(dirname "$0")/../../apps/server"
mkdir -p ../../android/build
pnpm --dir ../.. build
CI=1 npx wrangler d1 migrations apply sang-beta --local
nohup npx wrangler dev --port 5173 --var DEV_SIGN_IN:yes --var SITE_SECRET:only-for-tests > ../../android/build/site.log 2>&1 &
until curl -sf -o /dev/null http://localhost:5173/api/health; do
  if [ $SECONDS -gt 120 ]; then tail -40 ../../android/build/site.log; exit 1; fi
  sleep 1
done
echo "The site is up after $SECONDS s"
