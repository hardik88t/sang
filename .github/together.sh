#!/usr/bin/env bash
# Runs commands at the same time, shows what each said once it's over, and fails if any did.
#   together.sh 'pnpm typecheck' 'pnpm test'
set -uo pipefail
logs=$(mktemp -d)
pids=()
for i in $(seq $#); do
  ( SECONDS=0; bash -c "${!i}" > "$logs/$i" 2>&1; code=$?; echo "$SECONDS" > "$logs/$i.took"; exit $code ) &
  pids+=($!)
done
failed=0
for i in $(seq $#); do
  if wait "${pids[$((i - 1))]}"; then
    echo "::group::${!i} ($(cat "$logs/$i.took") s)"; cat "$logs/$i"; echo '::endgroup::'
  else
    failed=1
    cat "$logs/$i"; echo "::error::${!i} failed"
  fi
done
exit $failed
