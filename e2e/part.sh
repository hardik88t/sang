#!/usr/bin/env bash
# One part of the browser tests: `bash e2e/part.sh phone 2 3` is the second of three, on a phone's screen.
#
# The tests are dealt out like cards. Playwright's own --shard cuts the list into pieces instead, and the long
# tests stand next to each other in it, so one part took twice as long as the others.
set -euo pipefail
cd "$(dirname "$0")"
list=$(mktemp)
pnpm exec playwright test --project "$1" --list | grep ' › ' | awk -v part="$2" -v parts="$3" 'NR % parts == part % parts' > "$list"
pnpm exec playwright test --project "$1" --test-list "$list"
