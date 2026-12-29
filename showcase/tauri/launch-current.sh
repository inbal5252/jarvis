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
if pgrep -x roamies >/dev/null 2>&1; then
  exec ./roamies --panel >> "$HOME/Developer/jarvis-run.log" 2>&1
fi
# The current debug app already has its working permissions through Terminal. Keep that launch identity instead
# of asking for a second set of Accessibility, screen and Automation grants for this shell wrapper.
exec open "$HOME/Developer/jarvis-run.command"
