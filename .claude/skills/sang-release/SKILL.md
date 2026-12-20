---
name: sang-release
description: Release a new version of Sang (and, when it changed, the Omarchy plugin submodule). Use when asked to tag, release or publish a version.
---

# Release Sang

1. `npm test` passes and the `sang-privacy-check` skill is clean.
2. Pick the version (semver): bump `version` in `package.json`
   (`npm version <x.y.z> --no-git-tag-version`), and `CACHE` in `public/sw.js`.
3. Plugin changed? Release it first in `plugins/omarchy` (bump `version` in its
   `manifest.json`, commit, `git tag v<x.y.z>`, push with tags), then in Sang
   `git add plugins/omarchy` to point the submodule at that commit.
4. Commit "Sang <x.y.z>", tag `v<x.y.z>`, push the branch and the tag.
   The Release workflow checks the tag matches `package.json`, runs the tests and
   publishes a GitHub release with generated notes.
5. On the PC: `git pull && npm ci && sang restart` (check `pgrep -x ffmpeg`
   first: a restart starts a running conversion over).
