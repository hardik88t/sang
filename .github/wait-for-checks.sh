#!/usr/bin/env bash
# Waits for other jobs of this run, named one per argument, and succeeds only if every one did.
# A job that failed, was cancelled or skipped, or isn't there, means no.
set -euo pipefail
end=$((SECONDS + ${WAIT_S:-900}))
while :; do
  # One failed look isn't an answer: look again.
  jobs=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID/jobs?filter=latest&per_page=100" --jq '.jobs[] | "\(.name)\t\(.status)\t\(.conclusion)"' || true)
  passed=0
  for name in "$@"; do
    line=$(awk -F '\t' -v n="$name" '$1 == n { print $2 " " $3 }' <<< "$jobs")
    case "$line" in
      'completed success') passed=$((passed + 1)) ;;
      completed*) echo "::error::$name: ${line#completed }, so nothing goes live."; exit 1 ;;
    esac
  done
  if [ "$passed" = "$#" ]; then echo "All passed: $*"; exit 0; fi
  if [ "$SECONDS" -ge "$end" ]; then echo "::error::The checks didn't finish in time, so nothing goes live."; printf '%s\n' "$jobs"; exit 1; fi
  sleep 1
done
