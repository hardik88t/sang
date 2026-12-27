#!/usr/bin/env bash
# Succeeds if the pull request this commit came from passed every check on exactly these files.
# It was tested as it would be merged. When its branch has the same files as main has now, nothing
# else was merged in between that it didn't have, so that is what was tested.
set -euo pipefail
no() { echo "Not tested before: $1"; exit 1; }
api="repos/$GITHUB_REPOSITORY"
here=$(git rev-parse "$GITHUB_SHA^{tree}")
head=$(gh api "$api/commits/$GITHUB_SHA/pulls" --jq "[.[] | select(.merge_commit_sha == \"$GITHUB_SHA\" and .base.ref == \"main\" and .head.repo.full_name == \"$GITHUB_REPOSITORY\")][0].head.sha // empty") || no 'GitHub didn’t say'
[ -n "$head" ] || no 'no pull request'
there=$(gh api "$api/git/commits/$head" --jq .tree.sha) || no 'GitHub didn’t say'
[ "$here" = "$there" ] || no 'main had changes its branch didn’t'
# The newest run counts, whatever an older one said.
run=$(gh api "$api/actions/workflows/test.yml/runs?head_sha=$head&event=pull_request&per_page=1" --jq '.workflow_runs[0] | "\(.status) \(.conclusion) \(.html_url)"') || no 'GitHub didn’t say'
case "$run" in
  'completed success '*) echo "These files passed every check already: ${run##* }" ;;
  *) no "its checks: $run" ;;
esac
