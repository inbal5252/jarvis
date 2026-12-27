// "Keep Jarvis open": a small helper of macOS itself (a LaunchAgent) that opens Jarvis when he logs in, and again within two minutes when it has stopped. Without Jarvis the
// iPhone app, the calls and the reminders are dead, and nothing said so (23 December, 21:53 until the next morning). Off until he switches it on. Quitting from the menu counts: then it stays closed.
import { execFile } from 'node:child_process'; import { existsSync } from 'node:fs'; import fs from 'node:fs/promises'; import path from 'node:path';
const ID = 'local.jarvis.keeper', EVERY_S = 120;
export const QUIT = `/tmp/jarvis-closed-${process.getuid?.() ?? 0}`; // macOS empties /tmp when it starts: after a restart Jarvis opens again
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'), sq = (s) => `'${s.replace(/'/g, `'\\''`)}'`;
/** Looks twice, some seconds apart: an update closes the old Jarvis and opens the new one, and two of them would both answer. */
export const script = (app, quit = QUIT) => `[ -e ${sq(quit)} ] && exit 0; up() { /usr/bin/pgrep -xi roamies >/dev/null; }; up && exit 0; sleep 12; up && exit 0; [ -e ${sq(quit)} ] || /usr/bin/open ${sq(app)}`;
export const plist = (app, quit = QUIT) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>Label</key><string>${ID}</string><key>ProgramArguments</key><array><string>/bin/sh</string><string>-c</string><string>${esc(script(app, quit))}</string></array><key>RunAtLoad</key><true/><key>StartInterval</key><integer>${EVERY_S}</integer><key>ProcessType</key><string>Background</string></dict></plist>
`;
export function createKeeper({ home, mac = process.platform === 'darwin', there = existsSync, io = fs, uid = process.getuid?.() ?? 0, quit = QUIT, log = () => {}, run = (args) => new Promise((res) => execFile('/bin/launchctl', args, { timeout: 10_000 }, (e, out, err) => res({ ok: !e, text: String(err || out || '') }))) }) {
  const file = path.join(home, 'Library', 'LaunchAgents', `${ID}.plist`), app = () => [path.join(home, 'Developer', 'Jarvis.app'), '/Applications/Jarvis.app'].find((p) => there(p)) ?? null;
  return {
    can: () => mac && !!app(), on: () => mac && there(file),
    async set(on) {
      if (!mac || (on && !app())) return false; await run(['bootout', `gui/${uid}/${ID}`]); // a second time over the first one is refused otherwise
      if (!on) { await io.rm(file, { force: true }); log('keeper', { on: false }); return true; }
      await io.mkdir(path.dirname(file), { recursive: true }); await io.writeFile(file, plist(app(), quit)); const r = await run(['bootstrap', `gui/${uid}`, file]); log('keeper', { on: r.ok, ...(r.ok ? {} : { text: r.text.slice(0, 120) }) }); if (!r.ok) await io.rm(file, { force: true }); return r.ok;
    },
    /** He quit it himself: leave it closed. */ async closed() { if (mac) await io.writeFile(quit, '').catch(() => {}); },
    async opened() { if (mac) await io.rm(quit, { force: true }).catch(() => {}); },
  };
}
