#!/bin/bash
# Update Jarvis: rebuild the source already on this Mac and restart it. Never fetch, merge or discard local work.
# Run by the panel's Update Jarvis
# button (sidecar/jarvis-update.mjs); it takes no arguments and reads only these environment variables:
#   ROAMIES_SRC_DIR   the source checkout (default ~/Developer/roamies-src)
#   ROAMIES_APP_PID   the running app's process id, which is waited for before the new build starts
# Output protocol, one line each: "STEP <text>" progress, "FAIL <plain English>" the reason it stopped, "DONE".
# Everything is inside main() and the script exits straight after it, so bash never reads a changed copy of this
# file halfway. ROAMIES_UPDATE_RESTART=0 builds only, for the local desktop build shortcut.
BRANCH="jarvis/integration"

main() {
  export PATH="$HOME/.cargo/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
  local src="${ROAMIES_SRC_DIR:-$HOME/Developer/roamies-src}"
  src="${src/#\~/$HOME}"
  fail() { echo "FAIL $1"; exit 1; }

  echo "STEP Checking the source folder"
  [ -e "$src/.git" ] || fail "I can't find the Jarvis source folder at $src. Nothing was changed."
  cd "$src" || fail "I can't open $src. Nothing was changed."
  command -v git >/dev/null || fail "git isn't installed on this Mac, so I can't update. Nothing was changed."
  [ "$(git rev-parse --abbrev-ref HEAD 2>/dev/null)" = "$BRANCH" ] || fail "The source folder isn't on the $BRANCH branch, so I won't touch it. Nothing was changed."
  echo "STEP Using the version already on this Mac"

  # A build needs about 3 GB; a full disk stops it halfway, so look first.
  local free_kb; free_kb="$(df -Pk . 2>/dev/null | awk 'NR==2 {print $4}')"
  if [ -n "$free_kb" ] && [ "$free_kb" -lt 3000000 ]; then
    fail "Your Mac has only $((free_kb / 1048576)) GB free and a build needs about 3 GB. Free some space and try again. Your Jarvis wasn't changed."
  fi

  cd showcase/tauri || fail "The source folder looks incomplete. Your Jarvis wasn't changed."
  # Do not wipe installed parts or silently download replacements during a local rebuild.
  [ ! -f sidecar/package-lock.json ] || [ -x sidecar/node_modules/.bin/esbuild ] || fail "Jarvis's installed build parts are missing. I kept your current Jarvis running."

  echo "STEP Building Jarvis (this takes a few minutes)"
  command -v cargo >/dev/null || fail "The build tools (Rust) aren't installed on this Mac. Your Jarvis wasn't changed."
  CARGO_INCREMENTAL=0 ./build.sh dev 2>&1 || fail "The build didn't work, so I kept your current Jarvis running. The last lines above say why; save them for whoever helps you."
  local bin="$PWD/src-tauri/target/debug/roamies"
  [ -x "$bin" ] || fail "The build finished but the app is missing. I kept your current Jarvis running."

  if [ "${ROAMIES_UPDATE_RESTART:-1}" = 0 ]; then echo "DONE"; return 0; fi
  echo "STEP Restarting Jarvis"
  # A separate background launcher: it outlives this script and the app being quit, waits for the old app to be
  # gone (up to 30 s), then starts the new one. If the old one never quits, nothing is started twice.
  nohup bash -c '
    pid="$1"; bin="$2"; launcher="$3"
    if [ -n "$pid" ]; then
      for _ in $(seq 1 60); do kill -0 "$pid" 2>/dev/null || break; sleep 0.5; done
      kill -0 "$pid" 2>/dev/null && exit 1
    fi
    # Keep the same Terminal launch identity and its existing permissions.
    if [ -f "$launcher" ]; then exec /bin/bash "$launcher"; fi
    exec "$bin" --panel
  ' _ "${ROAMIES_APP_PID:-}" "$bin" "$PWD/launch-current.sh" >/dev/null 2>&1 </dev/null &
  echo "DONE"
  exit 0
}

main "$@"
exit $?
