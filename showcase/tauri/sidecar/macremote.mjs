// The phone app's Mac page (mobile.mjs): a fixed list of buttons for this Mac, pressed by him on his paired iPhone. Nothing here takes a command, a path or a script.
//  - Seeing the screen is off until he allows it on the Mac, and never shows while a password manager or another private window is in front.
//  - "Keep my Mac awake" runs macOS's own caffeinate for as long as Jarvis runs: the phone can only reach a Mac that is awake.
import { spawn } from 'node:child_process';
import { createMusic } from './integrations.mjs';
import { runInput } from './secrets.mjs';
import { spotifyNow } from './dashboard.mjs';

/** `pmset -g batt` → { percent, charging } or null (a Mac without a battery). */
export function readBattery(out) { const m = /(\d{1,3})%;\s*([a-z ]+)/i.exec(String(out ?? '')); return m ? { percent: Math.min(100, Number(m[1])), charging: !/^discharging/i.test(m[2]) } : null; }
const MUSIC = { play: 'play', pause: 'pause', next: 'next', previous: 'previous' };

export function createMacRemote({ exec = runInput, start = spawn, music = createMusic(), playing = () => spotifyNow(), capture = async () => null, front = async () => null, isPrivate = () => false, status = async () => ({}), openUrl = () => {}, getAwake = () => false, setAwake = () => {}, log = () => {}, pid = process.pid, platform = process.platform } = {}) {
  let awake = null;
  const quick = (p, ms = 3000) => Promise.race([Promise.resolve(p).catch(() => null), new Promise((r) => { setTimeout(r, ms, null).unref?.(); })]);
  // -i: no idle sleep; -s: nor while it charges; -w: ends with Jarvis, whatever happens to him.
  function keepAwake(on) {
    if (platform !== 'darwin') return;
    if (on && !awake) { const c = awake = start('/usr/bin/caffeinate', ['-i', '-s', '-w', String(pid)], { stdio: 'ignore' }); const gone = () => { if (awake === c) awake = null; }; c.on?.('exit', gone); c.on?.('error', gone); c.unref?.(); }
    else if (!on && awake) { const c = awake; awake = null; c.kill?.(); }
  }
  const osa = (line) => exec('/usr/bin/osascript', ['-e', line], '', 5000);
  const api = {
    keepAwake,
    async view() {
      const [batt, vol, song, s] = await Promise.all([quick(exec('/usr/bin/pmset', ['-g', 'batt'], '', 3000)), quick(osa('set v to get volume settings\nreturn (output volume of v as text) & "|" & (output muted of v as text)')), quick(playing()), quick(status())]);
      const v = /^(\d+)\|(true|false)/.exec(String(vol?.stdout ?? '').trim());
      return { ...(s ?? {}), battery: readBattery(batt?.stdout), volume: v ? { level: Number(v[1]), muted: v[2] === 'true' } : null, music: song ?? null, awake: getAwake() };
    },
    /** One button. → a short line when there is something to say, else null. */
    async run(m) {
      const what = String(m?.do ?? ''); log('mobile_mac', { do: what.slice(0, 20) });
      if (Object.hasOwn(MUSIC, what)) { const r = String(await music({ action: MUSIC[what] })); return /^Spotify reports/.test(r) ? null : r.split(/ (?:Do NOT|I did not change)/)[0]; }
      if (what === 'volume') { const n = Math.round(Number(m.level)); if (n >= 0 && n <= 100) await osa(`set volume output volume ${n}${n > 0 ? ' without output muted' : ''}`); return null; }
      if (what === 'display_off') { const r = await exec('/usr/bin/pmset', ['displaysleepnow'], '', 5000); return r.code === 0 ? 'The screen is off.' : 'The screen did not turn off.'; }
      if (what === 'awake') { setAwake(m.on === true); keepAwake(m.on === true); return m.on === true ? 'Your Mac stays awake while Jarvis runs. Closing the lid still puts it to sleep.' : 'Your Mac sleeps as usual again.'; }
      if (what === 'copy') { const t = String(m.text ?? '').slice(0, 5000); if (!t.trim()) return 'There was nothing to copy.'; const r = await exec('/usr/bin/pbcopy', [], t, 5000); return r.code === 0 ? 'Copied on your Mac. Press Command V there.' : 'It could not be copied.'; }
      if (what === 'open') { let u; try { u = new URL(String(m.text ?? '').trim()); } catch { return 'That is not a web address.'; } if (!/^https?:$/.test(u.protocol)) return 'Only web addresses can be opened.'; openUrl(u.href); return 'Sent to your Mac’s browser.'; }
      return 'I don’t know that button.';
    },
    /** live: one of many while he watches from his phone: smaller, so it keeps up on mobile data. */
    async screen({ live = false } = {}) {
      const f = await quick(front(), 2000);
      if (!f) return { say: 'I could not check what is in front on your Mac, so I won’t show the screen. Try again.' };
      if (isPrivate(f)) return { say: 'A private window (like a password manager) is in front on your Mac, so I won’t show the screen.' };
      const data = await quick(capture(live ? '1100' : '1600'), 12_000); if (!data) return { say: 'I could not take a picture of the screen. It may be locked, or Jarvis may need Screen Recording in System Settings.' };
      if (!live) log('mobile_mac', { do: 'screen' }); return { jpg: Buffer.from(data, 'base64') };
    },
  };
  return api;
}
