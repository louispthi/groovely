#!/usr/bin/env bash
set -euo pipefail
if [[ -z "${PH_DEPLOY_KEY:-}" || -z "${PH_USER:-}" ]]; then
  echo '::notice::No upload. Complete first installation, set PH_USER and PH_DEPLOY_KEY, then run this workflow manually on main.'
  echo '### Tests passed. Deployment not configured.' >> "$GITHUB_STEP_SUMMARY"
  exit 0
fi
[[ "$PH_USER" =~ ^[a-zA-Z0-9_][a-zA-Z0-9_-]*$ ]] || exit 1
umask 077
tmp=$(mktemp -d)
trap 'rm -f "$tmp/id" "$tmp/hosts" "$tmp/site.zip"; rmdir "$tmp"' EXIT
printf '%s\n' "$PH_DEPLOY_KEY" | tr -d '\r' > "$tmp/id"
unset PH_DEPLOY_KEY
host=node5-ca.n0c.com
echo '[node5-ca.n0c.com]:5022 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIHCMDxRK58bBB3i1Dc4zHuHg4NVKQWMgT/0eQzHvcWts' > "$tmp/hosts"
python3 scripts/release.py pack-update "$GITHUB_SHA" > "$tmp/site.zip"
current=$(gh api "repos/$GITHUB_REPOSITORY/git/ref/heads/main" --jq .object.sha)
if [[ "$current" != "$GITHUB_SHA" || "$(git rev-parse HEAD)" != "$GITHUB_SHA" ]]; then
  echo '::error::Only the newest main commit can publish.'
  exit 1
fi
unset GH_TOKEN
ssh -T -p 5022 -i "$tmp/id" -o IdentitiesOnly=yes -o BatchMode=yes \
  -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$tmp/hosts" -o GlobalKnownHostsFile=/dev/null \
  -o ConnectTimeout=15 "$PH_USER@$host" groovely-update < "$tmp/site.zip"
echo "Published $GITHUB_SHA to https://groovely.louispthibault.ca/" >> "$GITHUB_STEP_SUMMARY"
