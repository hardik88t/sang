#!/usr/bin/env bash
# How long this run's jobs took, from the first one's start to the last one's end. Slow checks make
# people skip them, so over two minutes it says so and over three it fails: split the slow part or
# make it cheaper, don't raise the limit.
set -euo pipefail
jobs=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID/attempts/$GITHUB_RUN_ATTEMPT/jobs?per_page=100" \
  --jq '[.jobs[] | select(.conclusion == "success" or .conclusion == "failure")
         | {name, from: (.started_at | fromdate), to: (.completed_at | fromdate)} | select(.to > .from)]')
took=$(jq 'if length == 0 then 0 else (map(.to) | max) - (map(.from) | min) end' <<< "$jobs")
{
  echo "**The checks took $took seconds**"
  echo
  echo '| Job | Seconds |'
  echo '| --- | --- |'
  jq -r 'sort_by(.from - .to)[] | "| \(.name) | \(.to - .from) |"' <<< "$jobs"
} | tee -a "$GITHUB_STEP_SUMMARY"
if [ "$took" -gt 180 ]; then
  echo "::error::The checks took $took seconds. They have 180: see \"Fast checks\" in AGENTS.md."
  exit 1
elif [ "$took" -gt 120 ]; then
  echo "::warning::The checks took $took seconds. They should stay under 120."
fi
