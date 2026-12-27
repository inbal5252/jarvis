// Is he at home? Then a finished job is said on the Mac. If not, Jarvis rings his iPhone. And quiet times (school, sleep): no call at all, what was done is
// told in one call when they are over.
//  - He says it, or presses the button. Or his iPhone does it: two small shortcuts, "Jarvis Away" and "Jarvis Home", run by the iPhone's own location
//    automations (Leave and Arrive, with a circle he draws). This Mac only ever hears "left" or "arrived", never where he is.
//  - A web app may not know the location while it is closed, so the page can't do this by itself.
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { action, fields, sealShortcut, uuid } from './healthlink.mjs';
import { tidy } from './phrases.mjs';
import { weekdays } from './callme.mjs';
import { createWhereabouts, parseWhere } from './whereabouts.mjs';
import { followHim, followHome } from './weather.mjs';

let latest = null; // the whereabouts of the presence made last, for the phone server (mobile.mjs)
export const whereNow = () => latest;

export const PLACE_PATH = '/api/place', PLACES = { away: 'Jarvis Away', home: 'Jarvis Home' };
const text = (string) => ({ Value: { string }, WFSerializationType: 'WFTextTokenString' });
/** One step: tell the Mac "left" or "arrived". No key and no location in it; the address opens for his own devices only (Tailscale). */
export const buildPlace = ({ url, at }) => sealShortcut(PLACES[at], [action('downloadurl', { UUID: uuid(), WFURL: text(`${url.replace(/\/$/, '')}${PLACE_PATH}`), WFHTTPMethod: 'POST', ShowHeaders: true, WFHTTPBodyType: 'JSON', WFHTTPHeaders: fields({ 'X-Jarvis': 'place' }), WFJSONValues: fields({ at }) })], at === 'away' ? 4274264319 : 1440408063);

const AWAY = /^(?:i(?:['’]?m| am) (?:not (?:at )?home|not at home|away(?: from home)?|out(?: of the house)?|leaving(?: (?:home|the house|now))?|going out|heading out|off to .{2,30}|on my way out)|i(?:['’]?ve| have)? left(?: (?:home|the house))?|away mode(?: on)?|turn on away mode)(?: now)?$/i;
const HOME = /^(?:i(?:['’]?m| am) (?:home|at home|back(?: home)?|in the house)|i(?:['’]?ve| have)? (?:got|came|come|arrived) (?:back )?home|(?:turn off )?away mode(?: off)?|home mode)(?: now| again)?$/i;
const CLOCK = '(\\d{1,2})(?:[:.](\\d{2}))? ?(am|pm|a\\.m\\.|p\\.m\\.)?';
const pad = (n) => String(n).padStart(2, '0');
/** "8 to 14", "from 8:00 to 1:30 pm, Sunday to Thursday", "10 pm to 7 every day" → { from, to, days } or null. days null: every day. */
export function parseQuietTime(said) {
  const t = String(said ?? '').toLowerCase().replace(/[–—]/g, '-'), m = new RegExp(`${CLOCK} ?(?:-|to|till|until|and) ?${CLOCK}`).exec(t); if (!m) return null;
  const at = (h, mm, ap, after) => { let x = Number(h); const y = Number(mm ?? 0), a = String(ap ?? '').replace(/\./g, ''); if (x > 23 || y > 59) return null; if (a === 'pm' && x < 12) x += 12; if (a === 'am' && x === 12) x = 0; if (!a && after != null && x < 12 && x * 60 + y <= after) x += 12; return x * 60 + y; };
  const from = at(m[1], m[2], m[3], null), to = from == null ? null : at(m[4], m[5], m[6], m[3] && /p/.test(m[3]) ? null : from); if (from == null || to == null || from === to) return null;
  const NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'], day = '(sun|mon|tue|wed|thu|fri|sat)[a-z]*', span = new RegExp(`\\b${day} ?(?:-|to|till|through) ?${day}`).exec(t); let days = null;
  if (span) { days = []; for (let i = NAMES.indexOf(span[1]); ; i = (i + 1) % 7) { days.push(i); if (i === NAMES.indexOf(span[2])) break; } }
  else if (/\b(?:weekdays?|school ?days?|work ?days?)\b/.test(t)) days = weekdays();
  else { const l = [...t.matchAll(new RegExp(`\\b${day}`, 'g'))].map((x) => NAMES.indexOf(x[1])); if (l.length) days = [...new Set(l)].sort(); }
  if (days?.length === 7) days = null; const f = (n) => `${pad(Math.floor(n / 60) % 24)}:${pad(n % 60)}`; return { from: f(from), to: f(to), days };
}
/** What he says about it → { kind: 'away' | 'home' | 'quiet' | 'quietOff' | 'where', … } or null */
export function parsePresence(said) {
  const t = tidy(said).replace(/^(?:hey |ok |okay )?jarvis[, ]+/i, ''); if (!t || t.length > 160) return null;
  const h = parseWhere(t); if (h) return h;
  if (AWAY.test(t)) return { kind: 'away' }; if (HOME.test(t) && !/^away mode on/i.test(t)) return { kind: 'home' };
  if (/^(?:do you (?:know|think) (?:if |that )?i(?:['’]?m| am) (?:at )?home|am i (?:at )?home|where do you think i am)$/i.test(t)) return { kind: 'where' };
  if (/^(?:turn off|stop|delete|remove|cancel|clear|forget) (?:all )?(?:my |the )?quiet (?:times?|hours?)$/i.test(t)) return { kind: 'quietOff' };
  if (/\bquiet (?:times?|hours?)\b|\b(?:don['’]?t|do not|never) (?:call|ring|phone|disturb|bother) me\b|\bat school\b.*\bquiet\b/i.test(t)) { const q = parseQuietTime(t); if (q) return { kind: 'quiet', ...q }; }
  return null;
}
const NAME = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const daysText = (d) => { if (!d) return 'every day'; const l = [...d].sort((a, b) => a - b), run = l.every((x, i) => !i || x === l[i - 1] + 1); return l.length > 2 && run ? `${NAME[l[0]]} to ${NAME[l.at(-1)]}` : l.map((x) => NAME[x]).join(', '); };

const STALE = 12 * 36e5, HOLD = 10 * 60_000, TYPING = 3 * 60_000;
const WHY = { away: { button: 'you pressed the button', voice: 'you told me', location: 'your iPhone left home' }, home: { button: 'you pressed the button', voice: 'you told me', location: 'your iPhone arrived', network: 'your iPhone was on the home network', mac: 'you were using the Mac', old: '“Not home” was over 12 hours old' } };
const since = (at, t) => { const d = new Date(at), days = Math.round((new Date(t).setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 864e5); return `${pad(d.getHours())}:${pad(d.getMinutes())}${days === 0 ? '' : days === 1 ? ' yesterday' : ` on ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`}`; };
/** "Not home since 11:51 yesterday, you pressed the button" */
export function placeLine(away, at, by, t = Date.now()) { const why = WHY[away ? 'away' : 'home'][by]; return `${away ? 'Not home' : 'At home'}${at ? ` since ${since(at, t)}` : ''}${why ? `, ${why}` : ''}`; }

/** config: home { at, by } | null, away { at, by } | null, quietTimes [{ id, from, to, days }], placeMade, placeAt */
export function createPresence({ config, save = () => {}, changed = () => {}, log = () => {}, now = Date.now, dir = null, address = () => null, remind = () => {}, run = (cmd, args) => new Promise((res) => execFile(cmd, args, { timeout: 60_000 }, (e) => res({ ok: !e }))) }) {
  const list = () => (Array.isArray(config.quietTimes) ? config.quietTimes : []), min = (s) => { const [h, m] = String(s).split(':').map(Number); return h * 60 + m; };
  let first = 0, last = 0, seen = 0; // real use of this Mac: since when, the latest, how often looked
  const still = () => { first = last = seen = 0; };
  const p = {
    away: () => !!config.away,
    /** by: 'button' | 'voice' | 'location' | 'network' | 'mac' | 'old' */
    set(away, by = 'button') {
      const was = !!config.away;
      if (was === !!away && by !== 'location') { if (away && (by === 'button' || by === 'voice')) { config.away = { at: now(), by }; still(); save(); changed(); } return false; } // pressed again: it holds from now
      if (away) { config.away = { at: now(), by }; config.home = null; } else { config.away = null; if (was || by !== 'location') config.home = { at: now(), by }; }
      if (by === 'location') config.placeAt = now(); save(); if (was !== !!away) log('presence', { away: !!away, by }); still(); changed(); return was !== !!away;
    },
    /** Something shows he is home (his iPhone on the home network). Not in the ten minutes after "not home", so it can be tried out, or while he walks out. */
    seen(by = 'network') { return !!config.away && now() - config.away.at >= HOLD ? p.set(false, by) : false; },
    /** The quiet time that is on now → { until } or null. One that goes over midnight belongs to the day it begins. */
    quiet(t = now()) {
      const d = new Date(t), m = d.getHours() * 60 + d.getMinutes(), on = (q, day) => !q.days || q.days.includes(day); let until = 0;
      for (const q of list()) { const a = min(q.from), b = min(q.to), over = b <= a, end = (plus) => { const e = new Date(t); e.setDate(e.getDate() + plus); e.setHours(Math.floor(b / 60), b % 60, 0, 0); return e.getTime(); };
        if (!over && m >= a && m < b && on(q, d.getDay())) until = Math.max(until, end(0)); if (over && m >= a && on(q, d.getDay())) until = Math.max(until, end(1)); if (over && m < b && on(q, (d.getDay() + 6) % 7)) until = Math.max(until, end(0)); }
      return until ? { until } : null;
    },
    add(q) { const same = (x) => x.from === q.from && x.to === q.to; config.quietTimes = [...list().filter((x) => !same(x)), { id: crypto.randomBytes(3).toString('hex'), from: q.from, to: q.to, days: q.days ?? null }].slice(-8); save(); log('presence', { quiet: 'added', n: list().length }); changed(); return true; },
    remove(id) { const n = list().length; config.quietTimes = id == null ? [] : list().filter((x) => x.id !== id); if (n !== list().length) { save(); changed(); } return n - list().length; },
    view: () => ({ away: !!config.away, at: config.away?.at ?? null, by: config.away?.by ?? null, line: placeLine(!!config.away, (config.away ?? config.home)?.at, (config.away ?? config.home)?.by, now()), times: list().map((q) => ({ ...q, text: `${q.from} to ${q.to}`, on: daysText(q.days) })), quiet: p.quiet(), made: config.placeMade ?? null, heard: config.placeAt ?? null }),
    /** Looked at every 20 seconds: a "not home" he forgot. Older than 12 hours with nothing from the iPhone's location since: over. Or somebody uses this Mac
     *  for a few minutes (and it is not Jarvis): he is home. When the iPhone's location said he left, only the iPhone (or its network) says he is back. */
    tick(idle, working = false) {
      const a = config.away, t = now(); if (!a || a.by === 'location') { still(); return false; }
      if (t - a.at >= STALE && !(config.placeAt > a.at)) return p.set(false, 'old');
      if (working || t - a.at < HOLD || (last && t - last > 90_000)) still();
      if (working || t - a.at < HOLD || !(idle < 20_000)) return false;
      first ||= t; last = t; seen++; return t - first >= TYPING && seen >= 6 ? p.set(false, 'mac') : false;
    },
    /** His own words → the line he hears */
    run(c) {
      if (['whereami', 'howfar', 'placeRemind', 'placeForget'].includes(c.kind)) return p.where.say(c);
      if (c.kind === 'away') { p.set(true, 'voice'); return 'OK. When something is done I call your iPhone.'; }
      if (c.kind === 'home') { p.set(false, 'voice'); return 'Welcome home. I tell you things here again.'; }
      if (c.kind === 'where') return p.away() ? 'I think you are not home. Say “I’m home” if that is wrong.' : 'I think you are home. Say “I’m going out” when you leave.';
      if (c.kind === 'quietOff') return p.remove(null) ? 'Your quiet times are gone. I may call you again.' : 'You had no quiet times.';
      p.add(c); return `Quiet from ${c.from} to ${c.to}, ${daysText(c.days)}. I don’t call you then. What I finish, I tell you afterwards.`;
    },
    /** Writes, signs and opens the two shortcuts. */
    async make({ open = true } = {}) {
      const url = address(); if (!url || !dir) return { ok: false, say: 'Set up the Jarvis phone app first. This uses the same private connection.' };
      const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'jarvis-place-'));
      try {
        await fs.mkdir(dir, { recursive: true }); const made = [];
        for (const at of ['home', 'away']) {
          const raw = path.join(tmp, `${PLACES[at]}.shortcut`), out = path.join(dir, `${PLACES[at]}.shortcut`); await fs.writeFile(raw, buildPlace({ url, at }), { mode: 0o600 });
          const sign = () => run('/usr/bin/shortcuts', ['sign', '--mode', 'people-who-know-me', '--input', raw, '--output', out]); let r = await sign(); if (!r.ok) { await run('/usr/bin/plutil', ['-convert', 'binary1', raw]); r = await sign(); }
          if (!r.ok) { log('presence', { shortcuts: 'sign_failed' }); return { ok: false, say: 'macOS did not sign the shortcuts. Check that you are signed in to iCloud on this Mac and online, then try again.' }; } made.push(out);
        }
        config.placeMade = now(); save(); log('presence', { shortcuts: 'made' }); changed(); if (open) await run('/usr/bin/open', made);
        return { ok: true, say: 'Two shortcuts are open on this Mac, Jarvis Away and Jarvis Home. Press Add Shortcut for both. The next steps are on your iPhone: Jarvis, Dashboard, Calls.' };
      } finally { await fs.rm(tmp, { recursive: true, force: true }).catch(() => {}); }
    },
  };
  p.where = latest = createWhereabouts({ dir, set: (away, by) => p.set(away, by), remind, changed, log, now });
  followHim(() => p.where.awaySpot());
  followHome(() => p.where.homeSpot());
  return p;
}
