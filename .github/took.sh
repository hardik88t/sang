#!/usr/bin/env bash
# How long this run's slowest job took. They run side by side, so that is how long one waits, but for the
# time GitHub needs to find machines for them, which nothing in here can change. Slow checks make people
# skip them, so over two minutes it says so and over three it fails: split the slow part or make it
# cheaper, don't raise the limit.
set -euo pipefail
jobs=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID/attempts/$GITHUB_RUN_ATTEMPT/jobs?per_page=100" \
  --jq '[.jobs[] | select(.conclusion == "success" or .conclusion == "failure")
         | {name, from: (.started_at | fromdate), to: (.completed_at | fromdate)} | select(.to > .from)]')
took=$(jq 'map(.to - .from) | max // 0' <<< "$jobs")
{
  echo "**The slowest check took $took seconds**"
  echo
  echo '| Job | Seconds |'
  echo '| --- | --- |'
  jq -r 'sort_by(.from - .to)[] | "| \(.name) | \(.to - .from) |"' <<< "$jobs"
} | tee -a "$GITHUB_STEP_SUMMARY"
if [ "$took" -gt 180 ]; then
  echo "::error::The slowest check took $took seconds. Each has 180: see \"Fast checks\" in AGENTS.md."
  exit 1
elif [ "$took" -gt 120 ]; then
  echo "::warning::The slowest check took $took seconds. Each should stay under 120."
fi
