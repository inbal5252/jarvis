#!/bin/bash
# The local Jarvis launcher. Always ask the current build to show Chat, including when it is already running.
set -e
jarvis_debug="$HOME/Developer/roamies-src/showcase/tauri/src-tauri/target/debug"
if [ ! -x "$jarvis_debug/roamies" ]; then
  osascript -e 'display dialog "The current Jarvis build is missing. Run jarvis-build.command, then open Jarvis again." buttons {"OK"} with icon caution' >/dev/null 2>&1
  exit 1
fi
cd "$jarvis_debug"
echo "== open current Jarvis $(date)" >> "$HOME/Developer/jarvis-run.log"
exec ./roamies --panel >> "$HOME/Developer/jarvis-run.log" 2>&1
