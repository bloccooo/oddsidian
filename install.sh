#!/bin/sh
# Oddsidian installer: adds the Odd Manager plugin (and, if you agree, the team's
# Obsidian settings) to the Obsidian vault containing the current folder.
#
#   cd /path/to/your/vault
#   curl -fsSL https://raw.githubusercontent.com/bloccooo/oddsidian/main/install.sh | sh
#
# Without a terminal: ODDSIDIAN_SETTINGS=yes|no ODDSIDIAN_CREATE=yes|no
# Testing a branch:   ODDSIDIAN_REF=my-branch
set -eu

REPO="bloccooo/oddsidian"
REF="${ODDSIDIAN_REF:-main}"
PLUGIN_ID="odd-manager"
RAW="https://raw.githubusercontent.com/$REPO/$REF/vault-template"

# Files of vault-template/ to install. `missing` = only created when absent (never
# overwritten); `settings` = overwritten only if the user agrees.
# Keep in sync with vault-template/ (checked by scripts/check-installer.mjs in `pnpm lint`).
TEMPLATE_FILES="
settings .gitignore
settings .gitattributes
settings .obsidian/app.json
settings .obsidian/core-plugins.json
settings .obsidian/plugins/odd-manager/data.json
missing .obsidian/community-plugins.json
missing .obsidian/team-plugins.json
"

say() { printf '%s\n' "$*"; }
fail() {
  printf '\n✗ %s\n' "$*" >&2
  exit 1
}

# When piped from curl, stdin is this script: ask questions on the terminal instead.
TTY=""
if [ -r /dev/tty ] && (exec </dev/tty) 2>/dev/null; then TTY=/dev/tty; fi

TMP=""
cleanup() { [ -z "$TMP" ] || rm -rf "$TMP"; }
trap cleanup EXIT
trap 'exit 130' INT TERM

# ask_yes "question" default(y|n) [override] -> 0 for yes
ask_yes() {
  case "${3:-}" in
  y | Y | yes | YES) return 0 ;;
  n | N | no | NO) return 1 ;;
  esac
  if [ -z "$TTY" ]; then
    [ "$2" = y ]
    return
  fi
  if [ "$2" = y ]; then hint="[Y/n]"; else hint="[y/N]"; fi
  printf '%s %s ' "$1" "$hint" >/dev/tty
  read -r answer </dev/tty || answer=""
  case "$answer" in
  "") [ "$2" = y ] ;;
  y | Y | yes | YES) return 0 ;;
  *) return 1 ;;
  esac
}

# download <url> <file>: fails with a readable message
download() {
  code=$(curl -sS -L -o "$2" -w '%{http_code}' "$1" 2>/dev/null) || true
  case "$code" in
  200) ;;
  000* | "") fail "Can't reach GitHub. Check your internet connection." ;;
  *) fail "Download failed (error $code): $1" ;;
  esac
}

command -v curl >/dev/null 2>&1 || fail "curl is needed but isn't installed."

say ""
say "Oddsidian installer"
say "───────────────────"

# 1. Find the vault: the closest folder (here or above) that has a .obsidian folder.
dir=$(pwd -P)
while [ "$dir" != "/" ] && [ ! -d "$dir/.obsidian" ]; do dir=$(dirname "$dir"); done
if [ "$dir" != "/" ] && [ -d "$dir/.obsidian" ]; then
  VAULT=$dir
else
  VAULT=$(pwd -P)
  say "No Obsidian vault found in this folder or above it."
  ask_yes "Turn $VAULT into an Obsidian vault?" n "${ODDSIDIAN_CREATE:-}" ||
    fail "Open a terminal in your vault folder and run this again."
  mkdir -p "$VAULT/.obsidian"
fi
say "Vault: $VAULT"
ask_yes "Install Odd Manager in this vault?" y || fail "Cancelled."

# 2. Find the latest Odd Manager release in registry.json (written by CI, lists every
#    published plugin version; GitHub's own release list can lag for hours).
TMP=$(mktemp -d "${TMPDIR:-/tmp}/oddsidian.XXXXXX")
download "https://github.com/$REPO/releases/download/registry/registry.json" "$TMP/registry.json"
VERSION=$(tr -d ' \t\r\n' <"$TMP/registry.json" | grep -o "\"$PLUGIN_ID\":{[^}]*}" |
  grep -o '"latest":"[0-9]*\.[0-9]*\.[0-9]*"' | sed 's/.*:"\(.*\)"/\1/')
[ -n "$VERSION" ] || fail "No Odd Manager release found on github.com/$REPO."

# 3. Download into a temp folder first (never half-install), then copy.
mkdir -p "$TMP/plugin"
BASE="https://github.com/$REPO/releases/download/$PLUGIN_ID-$VERSION"
download "$BASE/manifest.json" "$TMP/plugin/manifest.json"
download "$BASE/main.js" "$TMP/plugin/main.js"
code=$(curl -sS -L -o "$TMP/plugin/styles.css" -w '%{http_code}' "$BASE/styles.css" 2>/dev/null) || true
[ "$code" = 200 ] || rm -f "$TMP/plugin/styles.css"

DEST="$VAULT/.obsidian/plugins/$PLUGIN_ID"
mkdir -p "$DEST"
rm -f "$DEST/main.js" "$DEST/manifest.json" "$DEST/styles.css"
cp "$TMP/plugin/"* "$DEST/"
say "✓ Odd Manager $VERSION installed in .obsidian/plugins/$PLUGIN_ID"

# 4. Team settings. Missing files are always added; existing ones only if you agree.
say ""
say "The team template sets: editor & link settings, attachments folder, core plugins,"
say "and git's .gitignore / .gitattributes (Git LFS for images, video, etc.)."
OVERWRITE=no
if ask_yes "Replace your existing settings with the team's?" n "${ODDSIDIAN_SETTINGS:-}"; then OVERWRITE=yes; fi

echo "$TEMPLATE_FILES" | while read -r mode file; do
  [ -n "$file" ] || continue
  target="$VAULT/$file"
  if [ -e "$target" ] && { [ "$mode" = missing ] || [ "$OVERWRITE" = no ]; }; then
    say "  · kept    $file"
    continue
  fi
  download "$RAW/$file" "$TMP/file"
  mkdir -p "$(dirname "$target")"
  cp "$TMP/file" "$target"
  say "  ✓ wrote   $file"
done

# 5. Make sure Odd Manager is in the enabled plugins list without dropping other entries.
f="$VAULT/.obsidian/community-plugins.json"
if ! grep -q "\"$PLUGIN_ID\"" "$f" 2>/dev/null; then
  if [ "$(tr -d ' \t\r\n' <"$f")" = "[]" ]; then
    printf '[\n  "%s"\n]\n' "$PLUGIN_ID" >"$f"
  else
    awk -v id="$PLUGIN_ID" '!done && sub(/\[/, "[\n  \"" id "\",") { done = 1 } { print }' "$f" >"$f.tmp" && mv "$f.tmp" "$f"
  fi
  say "  ✓ enabled odd-manager in .obsidian/community-plugins.json"
fi

say ""
say "Done! Next, in Obsidian:"
say "  1. Open (or reload) this vault."
say "  2. Settings → Community plugins → turn off Restricted mode; check Odd Manager is on."
say "  3. Settings → Odd Manager → paste the team token (ask a teammate)."
say "The team's plugins then install themselves."
if [ -d "$VAULT/.git" ]; then
  say ""
  say "This vault uses git: push these changes so your teammates get them too."
fi
