#!/bin/bash
# Compile Apple's local helper, or reuse only a matching, verified helper built on this Mac.
set -euo pipefail
umask 077
source_file="${1:?Swift source required}"
output="${2:?Output required}"
cache="${JARVIS_LOCAL_CACHE:-$HOME/Library/Caches/Jarvis/local-helper}"
source_hash=$(shasum -a 256 "$source_file" | cut -d' ' -f1)
reuse() {
  local dir="$1" verify="$2" expected actual
  [ -x "$dir/jarvis-local" ] && [ -f "$dir/ondevice.sha256" ] || return 1
  [ "$(cat "$dir/ondevice.sha256")" = "$source_hash" ] || return 1
  if [ "$verify" = yes ]; then
    [ -f "$dir/binary.sha256" ] || return 1
    expected=$(cat "$dir/binary.sha256")
    actual=$(shasum -a 256 "$dir/jarvis-local" | cut -d' ' -f1)
    [ "$expected" = "$actual" ] || return 1
  fi
  cp -p "$dir/jarvis-local" "$output"
  echo 'Reused the verified local helper for unchanged Swift source.'
}
if [ -n "${JARVIS_PREBUILT_LOCAL:-}" ]; then
  reuse "$JARVIS_PREBUILT_LOCAL" no || { echo 'Cached local helper source does not match.' >&2; exit 1; }
elif reuse "$cache" yes; then
  : # Unchanged, verified source needs no compiler or missing compiler plug-in.
elif swiftc -O -swift-version 5 "$source_file" -o "$output"; then
  echo 'Built the local Apple helper.'
else
  echo 'The Apple helper could not compile, and no verified helper matches this source. Install the matching Xcode tools before rebuilding changed Swift code.' >&2
  exit 1
fi
# Cache only after a successful compile or an explicitly supplied matching local helper.
# No downloaded executable is ever used for this fallback.
if mkdir -p "$cache"; then
  staged=$(mktemp -d "$cache/staging.XXXXXX")
  if cp -p "$output" "$staged/jarvis-local" && printf '%s\n' "$source_hash" > "$staged/ondevice.sha256" &&
      shasum -a 256 "$staged/jarvis-local" | cut -d' ' -f1 > "$staged/binary.sha256"; then
    mv -f "$staged/jarvis-local" "$cache/jarvis-local"
    mv -f "$staged/ondevice.sha256" "$cache/ondevice.sha256"
    mv -f "$staged/binary.sha256" "$cache/binary.sha256"
  fi
  rm -rf "$staged"
fi
