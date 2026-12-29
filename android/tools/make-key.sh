#!/usr/bin/env bash
# Makes the key that signs the Android app, once, on the owner's own computer, and gives GitHub a copy to build with.
# The key is never shown and never touches the repository. Whoever loses it can't update the app any more:
# everyone would have to remove it and install a new one. So keep the folder it names, in two places.
#
#   bash android/tools/make-key.sh
set -euo pipefail
cd "$(dirname "$0")" # so that gh knows which repository this is

folder="${SANG_KEY_FOLDER:-${XDG_DATA_HOME:-$HOME/.local/share}/sang-app-key}"
place=android-release
branches=(main claude/project-thread-jhenbk)

for tool in openssl gh; do command -v "$tool" > /dev/null || { echo "Needs $tool. Install it, then run this again."; exit 1; }; done
gh auth status > /dev/null 2>&1 || { echo "Run 'gh auth login' first, then this again."; exit 1; }
repo="$(gh repo view --json nameWithOwner --jq .nameWithOwner)"

umask 077
mkdir -p "$folder"
if [ -s "$folder/sang.p12" ] && [ -s "$folder/password" ]; then
  echo "There is a key already. GitHub gets a copy of that one."
else
  openssl rand -hex 24 > "$folder/password"
  work="$(mktemp -d)"
  trap 'rm -rf "$work"' EXIT
  openssl req -x509 -newkey rsa:4096 -sha256 -days 20000 -nodes -subj "/CN=Sang" \
    -keyout "$work/key.pem" -out "$work/cert.pem" 2> /dev/null
  openssl pkcs12 -export -name sang -inkey "$work/key.pem" -in "$work/cert.pem" \
    -passout "file:$folder/password" -out "$folder/sang.p12"
fi

# Only builds from these branches can use the key.
echo '{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}' |
  gh api -X PUT "repos/$repo/environments/$place" --input - > /dev/null
for branch in "${branches[@]}"; do
  gh api -X POST "repos/$repo/environments/$place/deployment-branch-policies" -f name="$branch" > /dev/null 2>&1 || true
done
base64 < "$folder/sang.p12" | tr -d '\n' | gh secret set SANG_KEYSTORE_B64 --repo "$repo" --env "$place"
tr -d '\n' < "$folder/password" | gh secret set SANG_KEYSTORE_PASSWORD --repo "$repo" --env "$place"

print="$(openssl pkcs12 -in "$folder/sang.p12" -passin "file:$folder/password" -nokeys 2> /dev/null |
  openssl x509 -noout -fingerprint -sha256 | cut -d= -f2)"
# Not a secret: the site shows it so that Android opens room links in the app.
gh variable set SANG_APP_FINGERPRINT --repo "$repo" --env "$place" --body "$print"

# The newest build stopped where the key was missing. Let it go on now. Never an older one: that would send out an old app.
run="$(gh run list --repo "$repo" --workflow android.yml --branch claude/project-thread-jhenbk --limit 1 \
  --json databaseId,conclusion --jq '.[] | select(.conclusion == "success") | .databaseId' 2> /dev/null || true)"
job="$([ -z "$run" ] || gh run view "$run" --repo "$repo" --json jobs --jq '.jobs[] | select(.name == "release") | .databaseId' 2> /dev/null || true)"
if [ -n "$job" ] && gh run rerun --repo "$repo" --job "$job" > /dev/null 2>&1; then
  next="The app is being built now and is on the beta in about ten minutes."
else
  next="The next change to the app puts it on the beta."
fi

echo
echo "Done. The key is in $folder"
echo "Copy that folder somewhere safe too, such as your password manager or a USB stick."
echo "Its public fingerprint: $print"
echo "$next"
