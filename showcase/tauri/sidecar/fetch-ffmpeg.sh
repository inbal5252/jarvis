#!/bin/bash
# ffmpeg for the Shorts studio: the static macOS Apple Silicon build from github.com/eugeneware/ffmpeg-static (has libx264 and libass).
# Downloaded once into vendor/, checked against the SHA-256 pinned here, then copied next to the bundle.
# It never fails the build: without it only "make a Short" is off.   ./fetch-ffmpeg.sh <destination folder>
set -u
cd "$(dirname "$0")" || exit 0
VERSION="b6.1.1"
ASSET="ffmpeg-darwin-arm64.gz"
SHA="8923876afa8db5585022d7860ec7e589af192f441c56793971276d450ed3bbfa"
URL="https://github.com/eugeneware/ffmpeg-static/releases/download/$VERSION/$ASSET"
DEST="${1:-dist/ffmpeg}"
CACHE="${FFMPEG_CACHE:-vendor}/ffmpeg-$VERSION"
skip() { echo "fetch-ffmpeg: $1. Making Shorts will be off." >&2; exit 0; }
[ "$(uname -s)-$(uname -m)" = "Darwin-arm64" ] || skip "only for Apple Silicon Macs"
if [ ! -x "$CACHE/ffmpeg" ]; then
  TMP="$(mktemp -d)" || skip "no temporary folder"; trap 'rm -rf "$TMP"' EXIT
  echo "fetch-ffmpeg: downloading $ASSET $VERSION" >&2
  curl -fsSL --retry 2 --connect-timeout 20 --max-time 600 -o "$TMP/$ASSET" "$URL" || skip "the download failed"
  GOT="$(shasum -a 256 "$TMP/$ASSET" | cut -d' ' -f1)"
  [ "$GOT" = "$SHA" ] || skip "REFUSED: checksum mismatch"
  gunzip -c "$TMP/$ASSET" > "$TMP/ffmpeg" || skip "could not unpack"
  mkdir -p "$CACHE" && cp "$TMP/ffmpeg" "$CACHE/ffmpeg" && chmod 755 "$CACHE/ffmpeg" || skip "could not save it"
fi
mkdir -p "$DEST" && cp -p "$CACHE/ffmpeg" "$DEST/ffmpeg" || skip "could not copy it into the app"
