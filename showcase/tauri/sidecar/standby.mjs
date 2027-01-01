// Standby: Jarvis waits with everything closed until Inbal claps twice; then he opens all his screens (panel/rise.js) and gives the briefing.
// The helper roamies-ear (src-tauri/ear) sends only how loud and how sharp each 5 ms were, no sound, and this file decides what was a double clap.
// Nothing is recorded and nothing leaves the Mac. While it listens, the light at the top of the screen says so, with a Stop.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

const FRAME = 5, REOPEN_AFTER = 3000;
export const CLAP = { loud: 0.05, over: 7, rise: 4, sharp: 0.2, gapMin: 170, gapMax: 900, before: 700, after: 420, likeness: 5 };
export const earHelper = (hands = process.env.ROAMIES_HANDS) => { if (!hands) return null; const p = path.join(path.dirname(hands), 'roamies-ear'); return existsSync(p) ? p : null; };

/**
 * createClaps(onDouble) → { feed({ t, f }) }. A clap: a sudden, bright, very short sound well over the room. A double clap: two alike, 0.17 to 0.9 seconds
 * apart, with quiet before, between and after. So applause, typing, music, knocking on and on, and talking are none.
 */
export function createClaps(onDouble, { rules = CLAP, onEvent = () => {} } = {}) {
  let floor = 0.004, past = [], at = 0, hit = null, claps = [], lastNoise = -1e9, blind = 0, keys = -1e9;
  const max = (a, from, to) => { let m = 0; for (let i = Math.max(0, from); i < Math.min(a.length, to); i++) if (a[i] > m) m = a[i]; return m; }, mean = (a, from, to) => { let s = 0, n = 0; for (let i = Math.max(0, from); i < Math.min(a.length, to); i++) { s += a[i]; n++; } return n ? s / n : 0; };
  function judge(h) { // 130 ms after a loud start: was it a clap?
    const peak = Math.max(...h.r.slice(0, 8)), sharp = h.r.slice(0, 5).reduce((s, r, i) => s + h.s[i] * r * r, 0) / Math.max(1e-9, h.r.slice(0, 5).reduce((s, r) => s + r * r, 0)), long = h.r.filter((r) => r > peak * 0.5).length * FRAME, tail = mean(h.r, 16, 26) / peak;
    const ok = sharp >= rules.sharp && long <= 45 && tail < 0.3 && h.r.indexOf(peak) <= 5; onEvent({ t: h.t, ok, peak, sharp, long, tail }); return ok ? { t: h.t, peak, sharp } : null;
  }
  function frame(r, s) {
    const t = at; at += FRAME;
    if (hit) { hit.r.push(r); hit.s.push(s); if (hit.r.length >= 26) { const c = judge(hit); if (c) claps.push(c); else { lastNoise = hit.t; claps = []; } blind = 0; hit = null; } }
    else if (r > rules.loud && r > floor * rules.over && r > rules.rise * max(past, past.length - 6, past.length - 1)) hit = { t, r: [r], s: [s] };
    else if (r > rules.loud && r > floor * rules.over && t - (claps.at(-1)?.t ?? -1e9) > 200) { if (++blind > 8) { lastNoise = t; claps = []; } } // loud without a sudden start, and it goes on: talking, music
    else if (r < rules.loud) blind = Math.max(0, blind - 1);
    floor += (Math.min(r, floor * 4) - floor) * (r > floor ? 0.004 : 0.02); floor = Math.max(0.0015, floor);
    past.push(r); if (past.length > 60) past = past.slice(-12);
    while (claps.length && t - claps[0].t > 2600) claps.shift();
    if (claps.length && claps[0].t - keys < 1000 && claps[0].t > keys - 1000) claps = []; // that was his keyboard or his mouse
    const [a, b] = claps.slice(-2); // only when nothing else came after it
    if (b && !hit && t - b.t > rules.after) {
      const gap = b.t - a.t, alone = claps.length === 2 && a.t - lastNoise > rules.before;
      if (alone && gap >= rules.gapMin && gap <= rules.gapMax && Math.max(a.peak, b.peak) / Math.min(a.peak, b.peak) <= rules.likeness) { claps = []; onDouble({ gap, peak: Math.max(a.peak, b.peak) }); }
      else if (t - b.t > rules.gapMax) claps = claps.length > 2 ? [] : [b];
    }
  }
  return {
    feed(m) {
      if (!Array.isArray(m?.f) || typeof m.t !== 'number') return; const gap = Math.min(3000, m.t - at); // nothing is sent while it is quiet: that time was quiet
      if (m.t < at - 1000) at = m.t; if (typeof m.k === 'number' && m.k < 5) keys = m.t + m.f.length * FRAME - m.k * 1000; for (let q = 0; q + FRAME <= gap; q += FRAME) frame(0, 0); at = m.t;
      for (const x of m.f.slice(0, 400)) if (Array.isArray(x) && Number.isFinite(x[0]) && Number.isFinite(x[1])) frame(x[0], x[1]);
    },
  };
}

/**
 * createStandby({ helper, start, locked() -> Promise<bool>, wake(), changed(), note(text), log }) → { on(), off(why), view(), active }
 * wake() runs once per double clap, and standby is over then.
 */
export function createStandby({ helper = earHelper, start = spawn, clapEnabled = () => true, locked = async () => false, wake = () => {}, changed = () => {}, note = () => {}, log = () => {}, now = Date.now, later = (f, ms) => { const t = setTimeout(f, ms); t.unref?.(); return t; } } = {}) {
  let want = false, p = null, since = 0, tries = 0, timer = null, firing = false;
  const quit = () => { const was = p; p = null; clearTimeout(timer); if (was) { try { was.stdin.end(); } catch { /* gone */ } later(() => { try { was.kill(); } catch { /* gone */ } }, 500); } };
  function off(why = 'asked') { if (!want) return false; want = false; quit(); log('standby', { on: false, why }); changed(); return true; }
  async function trigger(source = 'clap', info = {}) {
    if (!want || firing || (source==='clap'&&!clapEnabled())) return; firing = true;
    const at = now();
    try {
      if (await locked().catch(() => true)) { log('standby', { wake:source, blocked:'locked_or_unknown' }); return false; }
      if (!want) return false;
      log('standby', { wake:source, ...(source==='clap'?{clap:true,gap:info.gap}:{}), checkMs:now()-at });
      off(source); wake({source,at}); return true;
    } finally { firing = false; }
  }
  /** → '' once it listens, or why it can't, in plain words. */
  function listen() {
    if(!clapEnabled())return Promise.resolve('');
    const bin = helper(); if (!bin) return Promise.resolve('The part that hears a clap is missing from this build. Quit me and open me again, and look for “standby helper: built”.');
    return new Promise((ok) => {
      const mine = start(bin, [], { stdio: ['pipe', 'pipe', 'ignore'] }), claps = createClaps((x) => { if (p === mine) void trigger('clap',x); }); p = mine; let buf = '', said = false; const born = now(), tell = (t) => { if (!said) { said = true; clearTimeout(slow); ok(t); } }, slow = later(() => tell('The microphone did not start. Try once more.'), 20_000);
      mine.stdin.on('error', () => {}); mine.on('error', () => { if (p === mine) p = null; tell('The part that hears a clap did not start. Try once more.'); });
      mine.on('exit', () => { if (p !== mine) return tell('Stopped.'); p = null; if (!want) return tell('Stopped.'); if (!said) return tell('The microphone did not start. Try once more.'); if (now() - born > 60_000) tries = 0; if (++tries > 6) { note('I stopped listening for a clap: the microphone kept changing. Say “standby” to start again.'); return off('mic'); } timer = later(() => { if (want && !p) void listen().then((why) => { if (why && want) { note(why); off('error'); } }); }, 700 * tries); });
      mine.stdout.on('data', (d) => { buf += d; for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) { let m; try { m = JSON.parse(buf.slice(0, i)); } catch { continue; } if (m.ready) tell(''); else if (m.error) tell(m.error === 'permission' ? 'macOS is not letting me use the microphone. Open System Settings, Privacy & Security, Microphone, and switch Jarvis on.' : 'I found no microphone that works.'); else claps.feed(m); } if (buf.length > 200_000) buf = ''; });
    });
  }
  return {
    async on() { if (want) return ''; want = true; since = now(); tries = 0; changed(); const why = await listen(); if (!want) return ''; if (why) { off('error'); return why; } log('standby', { on: true }); return ''; },
    /** He opened the app again while it waits: that wakes it, like a press. Not in the first seconds, when standby itself shows the window. */
    reopen: () => (want && now() - since >= REOPEN_AFTER ? trigger('button') : Promise.resolve(false)),
    off, trigger, get active() { return want; }, view: () => ({ on: want, since: want ? since : null }),
  };
}
const NAME = "(?:(?:hey|ok|okay) )?(?:jarvis )?", POLITE = '(?:(?:please|can you|could you|now) )*';
/** Whole sentences only: "standby", "go to standby", "wait for my clap", "wake up" (only while he waits) → { on } or null. */
export function parseStandby(said, { waiting = false } = {}) {
  const t = String(said ?? '').toLowerCase().replace(/’/g, "'").replace(/[.,!?]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (new RegExp(`^${NAME}${POLITE}(?:turn off|switch off|stop|leave|exit|end|cancel) (?:the )?stand ?by(?: mode)?(?: please)?$`).test(t) || (waiting && new RegExp(`^${NAME}(?:wake up|i'm back|i am back|come back)$`).test(t))) return { on: false, wake: /wake|back/.test(t) };
  if (new RegExp(`^${NAME}${POLITE}(?:(?:go|switch|get|enter|activate|start|turn on|go into|go to|go on|be on|stay on)(?: (?:to|into|on|in))? )?(?:the )?stand ?by(?: mode)?(?: jarvis)?(?: please)?$`).test(t) || new RegExp(`^${NAME}${POLITE}(?:wait|listen) for (?:my |a |the )?(?:double )?claps?(?: please)?$`).test(t) || /^(?:עבור ל|היכנס ל)?מצב המתנה$/.test(t)) return { on: true };
  return null;
}
