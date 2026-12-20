---
name: sang-privacy-check
description: Check that nothing personal or secret is about to be committed or pushed to Sang's public repo (keys, passwords, ts.net names, home paths, real film titles, account ids, screenshots with real data). Use before every commit and push.
---

# Privacy check before pushing

The repo is public. Run all of these; stop and fix anything they find.

1. Secret scan of the working tree and of the commits about to go out:

   ```sh
   gitleaks dir . --no-banner
   gitleaks git . --no-banner --log-opts="origin/main..HEAD"
   ```

2. Personal patterns in what's staged or committed but not pushed:

   ```sh
   git diff origin/main --stat
   git diff origin/main | grep -nE '^\+.*(/home/[a-z]|/Users/[A-Za-z]|\.ts\.net|AIza[0-9A-Za-z_-]{20}|@gmail\.com|100\.[0-9]+\.[0-9]+\.[0-9]+)' \
     | grep -vE '<machine>\.<tailnet>\.ts\.net|example\.ts\.net'
   ```

   Only placeholders like `<machine>.<tailnet>.ts.net` may remain.
3. No files that should never be here: `git ls-files | grep -E '\.env$|\.env\.local|\.log$|\.(mp4|mkv|webm|mov)$|wrangler\.jsonc$|settings\.local\.json'`
   must print nothing (`.env.schema` and `wrangler.example.jsonc` are fine).
4. Commit author: `git log origin/main..HEAD --format='%ae %ce'` shows only the
   GitHub noreply address.
5. Images: look at every added or changed PNG/JPG. Demo data only: no real
   names, hostnames, paths, film titles, browser tabs or bookmarks.
6. Anything compromised already pushed? Rotate the secret first; rewriting
   history doesn't un-leak it.
