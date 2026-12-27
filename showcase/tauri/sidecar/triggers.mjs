// "When I open Figma, remind me to export the logo", "when I get home, run movie night", "when my battery is below 20, tell me": said once, done once
// ("every time": each time). Looked at by code every few seconds; what happens is either a reminder or his own words, sent as if he said them then.
import { randomBytes } from 'node:crypto';
import { clip, tidy } from './phrases.mjs';

export const MAX_TRIGGERS = 30, IDLE_BACK = 10 * 60;
const WHEN = [
  [/^i (?:get|come|arrive|am|'m)(?: back)? home$/i, () => ({ on: 'home' })], [/^i (?:leave|go out|leave home|leave the house)$/i, () => ({ on: 'leave' })],
  [/^i(?:'m| am| get| come) back(?: (?:at|to) (?:my |the )?(?:mac|computer|desk))?$/i, () => ({ on: 'back' })],
  [/^(?:my |the )?(?:mac'?s? )?battery (?:is |gets |goes |falls )?(?:below|under) (\d{1,2})(?: ?%| percent)?$/i, (m) => ({ on: 'battery', what: +m[1] })],
  [/^i (?:open|go to|visit|start|use|launch) (.{2,50})$/i, (m) => ({ on: 'open', what: m[1].replace(/^(?:the|my) | (?:app|website|site)$/gi, '').toLowerCase() })],
];
const RUN = /^(?:run|start|open|play|close|turn|switch|show|read|give|brief|do|set)\b/i;
export function parseTrigger(said) {
  let t = tidy(said).replace(/[’]/g, "'").replace(/[.!]+$/, ''); if (/^(?:(?:what|list|show)(?: me)?(?: are)? )?(?:my )?(?:triggers|when-?reminders)$/i.test(t)) return { do: 'list' };
  let m = /^(?:delete|remove|cancel) trigger (\d+)$/i.exec(t); if (m) return { do: 'drop', n: +m[1] };
  let when, what, every = false;
  if ((m = /^(when(?:ever)?|every time|each time|next time|the next time) (.+?),\s*(?:please )?(.+)$/i.exec(t))) { every = /ever|every|each/i.test(m[1]); when = m[2]; what = m[3]; }
  else if ((m = /^(?:remind me (?:to |that )|tell me (?:to )?)(.+?) (when(?:ever)?|every time|each time|(?:the )?next time) (i\b.+|my battery.+|the battery.+)$/i.exec(t))) { what = `remind me to ${m[1]}`; every = /ever|every|each/i.test(m[2]); when = m[3]; }
  else return null;
  for (const [re, make] of WHEN) { const w = re.exec(when.trim()); if (!w) continue;
    const r = /^(?:remind me|tell me|say)(?: to| that|:)?\s+(.+)$/i.exec(what); if (!r && !RUN.test(what)) return null; // "when I say X, …" is a macro, and anything else is talk
    return { do: 'add', ...make(w), every, ...(r ? { say: r[1] } : { run: what }) }; }
  return null;
}
const NAMES = { home: () => 'you get home', leave: () => 'you leave', back: () => 'you are back at the Mac', battery: (w) => `the battery is below ${w}%`, open: (w) => `you open ${w}` };
export const triggerText = (x) => `${x.every ? 'Every time' : 'When'} ${NAMES[x.on](x.what)}: ${x.say ? `remind you to ${x.say}` : x.run}`;
/** see() → { app, host, away, idle, battery }; tell(text) says it on both; act(words) does it. */
export function createTriggers({ files, see, tell, act, now = Date.now, changed = () => {} }) {
  const load = () => files.load('triggers')?.list ?? [], save = (list) => { changed(); return files.save('triggers', { list }); }; let was = null;
  async function add(c) {
    const list = load(); if (list.length >= MAX_TRIGGERS) return `You have ${MAX_TRIGGERS} of those, the most I keep. Delete one first.`;
    const x = { id: randomBytes(3).toString('hex'), on: c.on, what: c.what ?? null, every: !!c.every, ...(c.say ? { say: clip(c.say, 200) } : { run: clip(c.run, 300) }), at: now() }; await save([...list, x]); return `${triggerText(x)}.`;
  }
  const same = (x, s) => { const a = String(s.app ?? '').toLowerCase(), h = String(s.host ?? '').toLowerCase().replace(/^www\./, ''), w = String(x.what); return a === w || a.includes(w) || (!!h && (h === w || h.split('.')[0] === w || h.startsWith(`${w}.`))); };
  /** Something counts at the moment it becomes true, never because it already was when Jarvis started. */
  async function tick() {
    const list = load(); if (!list.length) { was = null; return []; }
    const s = await see(), p = was; was = s; if (!p || !s) return [];
    const hit = list.filter((x) => (x.on === 'home' ? p.away === true && s.away === false : x.on === 'leave' ? p.away === false && s.away === true : x.on === 'back' ? p.idle >= IDLE_BACK && s.idle < 60 : x.on === 'battery' ? s.battery != null && s.battery < x.what && !(p.battery < x.what) : same(x, s) && !same(x, p)));
    if (!hit.length) return []; const gone = new Set(hit.filter((x) => !x.every).map((x) => x.id)); if (gone.size) await save(list.filter((x) => !gone.has(x.id)));
    for (const x of hit) { try { if (x.say) await tell(x.say); else await act(x.run); } catch { /* the next one still runs */ } } return hit;
  }
  return { add, tick, list: load, drop: async (n) => { const l = load(), x = l[n - 1]; if (!x) return 'There is no trigger with that number.'; await save(l.filter((y) => y !== x)); return `Deleted: ${triggerText(x)}.`; }, remove: async (id) => save(load().filter((y) => y.id !== id)),
    say: () => { const l = load(); return l.length ? l.map((x, i) => `${i + 1}. ${triggerText(x)}.`).join(' ') : 'You have none yet. Say “when I open YouTube, remind me to upload”.'; } };
}
