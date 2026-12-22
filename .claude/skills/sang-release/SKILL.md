---
name: sang-release
description: Tag and publish a GitHub release of Sang (and, when it changed, the Omarchy plugin submodule), and what Sang's version numbers mean. Use when asked to tag, release or publish a version, or about versions.
---

# Release Sang

Sang's version is the date it went live (`2026.12.23`, then `2026.12.23.2` for
the second one that day). Every push to `main` goes live and names itself, so
there is nothing to bump: see "Versions" in `AGENTS.md`. A GitHub release is
extra, for a version worth pointing people to.

1. The Deploy Worker run for `main` is green. Read the version it became:
   `curl -s https://<your domain>/version.json`.
2. Plugin changed? Release it first in `plugins/omarchy` (bump `version` in its
   `manifest.json`, commit, `git tag v<x.y.z>`, push with tags), then in Sang
   `git add plugins/omarchy` to point the submodule at that commit. That goes
   live too, so read the version again.
3. Tag that commit `v<version>` and push the tag. The Release workflow checks
   the tag is a date, runs the tests and publishes a GitHub release with
   generated notes.
4. On the PC: `git pull && pnpm install && pnpm build && sang restart` (check
   `pgrep -x ffmpeg` first: a restart starts a running conversion over).
