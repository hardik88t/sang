---
name: sang-dev
description: Run Sang locally and check a change end to end (tests, a throwaway server, phone and laptop layouts in a headless browser). Use when changing server.js, room.js, gate.js, settings.js or anything in public/.
---

# Run and check a change to Sang

1. `npm ci` once, then `npm test`. All tests must pass; add one for any new rule
   the server enforces.
2. Start a throwaway server that can't touch the owner's real settings or state:

   ```sh
   T=$(mktemp -d)
   PORT=8095 SANG_SETTINGS_FILE=$T/settings.json XDG_STATE_HOME=$T/state \
     MOVIES_DIR=$T/films SANG_DIR=$T/converted node server.js
   ```

   Put a short test video in `$T/films` (e.g. `ffmpeg -f lavfi -i testsrc=d=20 -f lavfi -i sine=d=20 -shortest $T/films/Test.mp4`).
   Never use real film names in anything committed.
3. Drive it with Playwright at a phone size (390x844, `isMobile`, `hasTouch`)
   and a laptop size (1440x900). Open two pages in the same room to check sync,
   chat and reactions. Check the console has no errors.
4. Switches: `PORT=8095 ... node ctl.js settings chat=false` (the admin key comes
   from `$XDG_STATE_HOME/watch-party/secret`, so use the same env).
5. Changed files the service worker caches? Bump `CACHE` in `public/sw.js`.
6. Stop the server, then run the `sang-privacy-check` skill before committing.
