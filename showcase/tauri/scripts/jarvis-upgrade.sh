#!/bin/bash
# Installs (or undoes) one of Jarvis's own upgrades: puts the files in the source, builds, restarts, and watches that
# Jarvis comes back. If he does not, the previous files go back and are built again. Started only by sidecar/upgrade.mjs,
# from a copy of this file, so nothing here changes halfway. Usage: jarvis-upgrade.sh <restore-point> install|goback
#   ROAMIES_SRC_DIR, ROAMIES_LOGS (where <date>.log is written)
#   UPGRADE_WAIT_S (120), UPGRADE_SETTLE_S (20), UPGRADE_START_CMD, UPGRADE_ALIVE_CMD (tests replace these)
main() {
  export PATH="${PATH}:$HOME/.cargo/bin:/opt/homebrew/bin:/usr/local/bin"
  local point="$1" mode="${2:-install}" src="${ROAMIES_SRC_DIR:-$HOME/Developer/roamies-src}"
  local logs="${ROAMIES_LOGS:-$HOME/Roamies/Data/logs}" root; root="$(cd "${point:?}/../.." && pwd)" || exit 1
  local want=new back=old
  [ "$mode" = goback ] && { want=old; back=new; }
  [ -s "$point/files.txt" ] && [ -d "$src/showcase/tauri" ] || exit 1

  result() { printf '{"outcome":"%s","point":"%s","pid":%d,"told":false}\n' "$1" "$(basename "$point")" "$$" > "$root/result.json"; }
  put() { # copies that side's files over the source; a file that side does not have is taken out (cp gives a new date, so the build sees it)
    local f
    while IFS= read -r f; do
      [ -n "$f" ] || continue
      case "$f" in /*|*..*) return 1 ;; showcase/*) ;; *) return 1 ;; esac
      if [ -f "$point/$1/$f" ]; then mkdir -p "$(dirname "$src/$f")" && cp "$point/$1/$f" "$src/$f" || return 1
      else rm -f -- "${src:?}/${f:?}" || return 1; fi
    done < "$point/files.txt"
  }
  build() { (cd "$src/showcase/tauri" && ./build.sh dev); }
  start() {
    if [ -n "${UPGRADE_START_CMD:-}" ]; then bash -c "$UPGRADE_START_CMD"; return; fi
    # His own restart file: it closes the old Jarvis and opens the new one in Terminal, with the same permissions as always.
    if [ -x "$HOME/Developer/jarvis-restart.command" ]; then open "$HOME/Developer/jarvis-restart.command" && return; fi
    pkill -x roamies; sleep 2; nohup "$src/showcase/tauri/src-tauri/target/debug/roamies" >/dev/null 2>&1 </dev/null &
  }
  # Came back = a new "start" line in the log after the restart, and the app still running a little later.
  healthy() {
    local since="$1" left="${UPGRADE_WAIT_S:-120}"
    while :; do
      if cat "$logs"/20??-??-??.log 2>/dev/null | awk -v s="$since" '$2 == "start" && $1 > s { found = 1 } END { exit !found }'; then
        sleep "${UPGRADE_SETTLE_S:-20}"
        bash -c "${UPGRADE_ALIVE_CMD:-pgrep -x roamies >/dev/null}"; return
      fi
      [ "$left" -le 0 ] && return 1
      sleep 1; left=$((left - 1))
    done
  }
  restart() { local since; since="$(date -u +%Y-%m-%dT%H:%M:%S)"; start; healthy "$since"; }
  failed() { if [ "$mode" = goback ]; then result goback_failed; else result "$1"; fi; }

  result installing
  if ! put "$want"; then put "$back"; failed build_failed; exit 1; fi
  if ! build; then echo "BUILD FAILED"; put "$back"; build; failed build_failed; exit 1; fi
  result restarting
  if restart; then
    if [ "$mode" = goback ]; then touch "$point/reverted"; result goback_done; else touch "$point/installed"; result installed; fi
    exit 0
  fi
  echo "DID NOT START: putting the previous version back"
  put "$back" && build && restart && { failed rolled_back; exit 1; }
  result rollback_failed
  exit 1
}
main "$@"
exit $?
