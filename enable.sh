#!/usr/bin/env bash
# One-time, manual N0C setup. Never run in Actions.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
state="$HOME/.groovely-deploy"
keys="$HOME/.ssh/authorized_keys"
key="$HOME/groovely-actions.key"
die(){ printf 'Stopped: %s\n' "$*" >&2; exit 1; }
[[ -f "$HOME/groovely/.htaccess" && -f "$HOME/.groovely-passwd" ]] || die 'Complete the protected first installation before enabling updates.'
[[ ! -e "$key" && ! -L "$key" && ! -L "$HOME/.ssh" && ! -L "$keys" && ! -L "$state" ]] || die 'Check for an existing key or symlink.'
if [[ -f "$keys" ]] && grep -qF '.groovely-deploy/receive.py' "$keys"; then
  die 'A Groovely deployment key is already registered. Do not run this twice.'
fi
py=/opt/alt/python312/bin/python3
if [[ ! -x "$py" ]]; then py=$(command -v python3) || die 'Python 3.9+ required.'; fi
[[ "$py" =~ ^/[a-zA-Z0-9_./-]+$ ]] || die 'Unexpected Python location.'
"$py" -I -c 'import sys, fcntl, zipfile; assert sys.version_info >= (3,9)'
command -v ssh-keygen >/dev/null || die 'ssh-keygen is required.'
mkdir -p "$state" "$HOME/.ssh"
cp scripts/release.py "$state/receive.py"
ssh-keygen -q -t ed25519 -N '' -C groovely-actions -f "$key"
# Append, never replace, preserving the other site's SSH configuration.
printf '\nrestrict,command="%s -I .groovely-deploy/receive.py receive" %s\n' "$py" "$(cat "$key.pub")" >> "$keys"
chmod 600 "$keys"
printf 'PH_USER: %s\nPH_DEPLOY_KEY: use the contents of %s and remove the private file after verification.\n' "$(id -un)" "$key"
