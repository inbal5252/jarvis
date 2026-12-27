#!/bin/bash
# The hidden fast browser for websites: obscura (github.com/h4ckf0r0day/obscura, Apache-2.0), its official macOS Apple Silicon build (the one without stealth).
# Downloaded once into vendor/, checked against the SHA-256 published with the release AND the one pinned here, then copied next to the bundle.
# It never fails the build: without it Jarvis just uses Chrome.   ./fetch-obscura.sh <destination folder>
set -u
cd "$(dirname "$0")" || exit 0
VERSION="v0.2.9"
ASSET="obscura-aarch64-macos.tar.gz"
SHA="4b3dbc9326c935954c6e7f7f119d5e0919b7e9c8647e713f415b87bd036813ca"
BASE="https://github.com/h4ckf0r0day/obscura/releases/download/$VERSION"
DEST="${1:-dist/obscura}"
CACHE="${OBSCURA_CACHE:-vendor}/obscura-$VERSION"
skip() { echo "fetch-obscura: $1. Jarvis will use Chrome for websites." >&2; exit 0; }
[ "$(uname -s)-$(uname -m)" = "Darwin-arm64" ] || skip "only for Apple Silicon Macs"
if [ ! -f "$CACHE/obscura" ]; then
  TMP="$(mktemp -d)" || skip "no temporary folder"; trap 'rm -rf "$TMP"' EXIT
  echo "fetch-obscura: downloading $ASSET $VERSION" >&2
  curl -fsSL --retry 2 --connect-timeout 20 --max-time 300 -o "$TMP/$ASSET" "$BASE/$ASSET" || skip "the download failed"
  curl -fsSL --retry 2 --max-time 60 -o "$TMP/SHA256SUMS" "$BASE/SHA256SUMS" || skip "the checksum list did not download"
  PUBLISHED="$(awk -v a="$ASSET" '$2 == a { print $1 }' "$TMP/SHA256SUMS")"
  if command -v shasum >/dev/null; then GOT="$(shasum -a 256 "$TMP/$ASSET" | cut -d' ' -f1)"; else GOT="$(sha256sum "$TMP/$ASSET" | cut -d' ' -f1)"; fi
  [ "$GOT" = "$SHA" ] && [ "$PUBLISHED" = "$SHA" ] || skip "REFUSED: checksum mismatch"
  mkdir -p "$TMP/x" "$CACHE" && tar -xzf "$TMP/$ASSET" -C "$TMP/x" || skip "could not unpack"
  # Only the programs (obscura, and obscura-worker when there is one).
  find "$TMP/x" -type f -name 'obscura-*' -exec cp {} "$CACHE/" \;
  BIN="$(find "$TMP/x" -type f -name obscura | head -1)"
  [ -n "$BIN" ] && cp "$BIN" "$CACHE/obscura" || skip "the archive has no obscura program"
  chmod 755 "$CACHE"/obscura*
fi
mkdir -p "$DEST" && cp -p "$CACHE"/obscura* "$DEST/" || skip "could not copy it into the app"
