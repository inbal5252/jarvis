#!/bin/bash
# ffmpeg and ffprobe for the video editor (videotools.mjs): static Apple Silicon builds, downloaded once into vendor/ and checked against the SHA-256 pinned here.
# They stay on his Mac and are never in the repository. Without them everything else works; only the video editor says that a part is missing.
#   ./fetch-ffmpeg.sh <destination folder>
set -u
cd "$(dirname "$0")" || exit 0
VERSION="b6.1.1"
BASE="https://github.com/eugeneware/ffmpeg-static/releases/download/$VERSION"
DEST="${1:-dist/ffmpeg}"
CACHE="${FFMPEG_CACHE:-vendor}/ffmpeg-$VERSION"
skip() { echo "fetch-ffmpeg: $1. The video editor will be missing." >&2; exit 0; }
[ "$(uname -s)-$(uname -m)" = "Darwin-arm64" ] || skip "only for Apple Silicon Macs"
get() { # name, sha of the .gz
  [ -f "$CACHE/$1" ] && return 0
  TMP="$(mktemp -d)" || skip "no temporary folder"
  echo "fetch-ffmpeg: downloading $1 $VERSION" >&2
  curl -fsSL --retry 2 --connect-timeout 20 --max-time 600 -o "$TMP/$1.gz" "$BASE/$1-darwin-arm64.gz" || { rm -rf "$TMP"; skip "the download failed"; }
  [ "$(shasum -a 256 "$TMP/$1.gz" | cut -d' ' -f1)" = "$2" ] || { rm -rf "$TMP"; skip "REFUSED: checksum mismatch"; }
  mkdir -p "$CACHE" && gunzip -c "$TMP/$1.gz" > "$CACHE/$1.part" && chmod 755 "$CACHE/$1.part" && mv "$CACHE/$1.part" "$CACHE/$1" || { rm -rf "$TMP"; skip "could not unpack"; }
  rm -rf "$TMP"
}
get ffmpeg 8923876afa8db5585022d7860ec7e589af192f441c56793971276d450ed3bbfa
get ffprobe d986a8ec7b030899fe66a8a288ed809a3543338705a3ce178cfb85869c5d80be
mkdir -p "$DEST" && cp -p "$CACHE/ffmpeg" "$CACHE/ffprobe" "$DEST/" || skip "could not copy it into the app"
