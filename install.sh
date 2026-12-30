#!/usr/bin/env bash
# Run from a release extracted outside the web root in an N0C account.
set -euo pipefail
umask 077
url=https://groovely.louispthibault.ca
root="$HOME/groovely"
source_dir="$(cd "$(dirname "$0")" && pwd -P)/public"
credentials="$HOME/.groovely-passwd"
die(){ printf 'Stopped: %s\n' "$*" >&2; exit 1; }
for bin in openssl curl cp chmod; do command -v "$bin" >/dev/null || die "$bin is required."; done
[[ -d $root && ! -L $root ]] || die "Create the independent subdomain with document root groovely first."
# Do not copy stray files from a previous extraction into the website.
assets=(app.js entry.js game.js record.js spotify.js wikidata.js years.js style.css entry.css type.css icon.png manifest.webmanifest index.html)
for name in "${assets[@]}"; do
  [[ ! -L $source_dir && -f $source_dir/$name && ! -L $source_dir/$name && -s $source_dir/$name ]] ||
    die "Missing or invalid $name. Extract the entire release in your home folder."
done
[[ ! -e $credentials && ! -L $credentials ]] || die 'Password file already exists. No changes made.'
shopt -s nullglob dotglob
for file in "$root"/*; do
  [[ $file == "$root/.well-known" ]] || die "The folder $root must be empty. Check it before continuing."
done

# Keep credentials out of commands, history, the repository and the public directory.
password=$(openssl rand -hex 16)
if command -v php >/dev/null; then
  hash=$(printf %s "$password" | php -r 'echo password_hash(stream_get_contents(STDIN), PASSWORD_BCRYPT, ["cost"=>11]);')
elif command -v perl >/dev/null; then
  salt=$(openssl rand -base64 16 | tr + .)
  hash=$(printf %s "$password" | perl -e 'print crypt(<STDIN>, q{$2y$11$}.substr($ARGV[0],0,22))' "$salt")
else
  die 'PHP CLI or Perl with bcrypt is required.'
fi
[[ $hash == '$2y$11$'* && ${#hash} == 60 ]] || die 'Cannot generate a bcrypt password file.'
marker="check-$(openssl rand -hex 12).txt"
# Roll back only files created by this run if the private access check fails.
created=0
ready=0
cleanup(){
  if ((created)); then
    rm -f -- "$root/$marker"
    if ((!ready)); then
      rm -f -- "$root/.htaccess" "$credentials"
    fi
  fi
}
trap cleanup EXIT
set -C
printf 'groovely:%s\n' "$hash" > "$credentials"
created=1
cat > "$root/.htaccess" <<RULES
AuthType Basic
AuthName "Groovely"
AuthUserFile "$credentials"
Require valid-user
DirectoryIndex index.html
RewriteEngine On
RewriteCond %{HTTPS} !=on
RewriteRule ^ https://groovely.louispthibault.ca%{REQUEST_URI} [R=302,L]
RULES
printf '%s' "$marker" > "$root/$marker"
chmod 644 "$root/.htaccess" "$root/$marker"
check_private(){
  local code
  code=$(curl -q -sS --max-time 15 -o /dev/null -w '%{http_code}' "$url/$1") || die 'Check DNS and HTTPS, then try again.'
  [[ $code == 401 ]] || die "Expected password protection, got HTTP $code. Check the root, SSL and .htaccess."
}
fetch_private(){
  printf 'user = "groovely:%s"\n' "$password" | curl -q -sS --max-time 15 --config - --write-out '\n%{http_code}' "$url/$1"
}
check_private "$marker"
response=$(fetch_private "$marker") || die 'Could not reach the protected URL over HTTPS.'
if [[ ${response##*$'\n'} == 500 ]]; then
  # Apache can run as a separate user. Only expose the bcrypt hash to the
  # local web server when needed. The file remains outside the document root.
  chmod 644 "$credentials"
  response=$(fetch_private "$marker") || die 'Could not reach the protected URL over HTTPS.'
fi
[[ $response == "$marker"$'\n200' ]] ||
  die "Authenticated test returned HTTP ${response##*$'\n'} or unexpected content. Check the N0C Apache access log."
ready=1
printf 'Private access verified. Save this login now.\nUsername: groovely\nPassword: %s\n' "$password"
# Copy only the static assets, with index.html last.
for name in "${assets[@]}"; do
  cp "$source_dir/$name" "$root/$name"
  chmod 644 "$root/$name"
done
for path in '' app.js spotify.js; do check_private "$path"; done
response=$(fetch_private '') || die 'Could not reach the protected homepage over HTTPS.'
expected=$(cat "$source_dir/index.html" && printf '\n200')
[[ $response == "$expected" ]] || die 'Check the deployed index page.'
printf 'Groovely installed at %s/\n' "$url"
