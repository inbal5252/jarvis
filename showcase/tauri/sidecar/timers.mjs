// Kitchen timers: "set a pasta timer for 9 minutes", "how long is left", "add 2 minutes to the pasta timer", "cancel the timer". Any number of
// them, saved with their end time, so a restart loses none. The countdown shows on the pill and on Home; ring() says it and notifies.
import { tidy, clip } from './phrases.mjs';

const WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, 'twenty five': 25, thirty: 30, 'thirty five': 35, forty: 40, 'forty five': 45, fifty: 50, ninety: 90 };
const NUM = `\\d+(?:\\.\\d+)?|${Object.keys(WORDS).sort((a, b) => b.length - a.length).join('|')}`, U = '(hours?|hrs?|minutes?|mins?|seconds?|secs?)';
const PART = `(?:half an hour|half a minute|(?:${NUM})[ -]?(?:hours?|hrs?|minutes?|mins?|seconds?|secs?)(?: and a half)?)`;
export const DURATION = `${PART}(?:(?:,? and |,? )${PART})*`;
const ONE = new RegExp(`(half an hour|half a minute)|(${NUM})[ -]?${U}( and a half)?`, 'gi');
export const MAX_TIMERS = 10, MAX_MS = 24 * 36e5, LATE_MS = 36e5;

/** "9 minutes", "an hour and a half", "2 min 30 sec" → ms, or null. */
export function parseSpan(text) {
  const t = String(text ?? '').toLowerCase().replace(/(\w)-(?=(?:five)\b)/g, '$1 '); let ms = 0;
  for (const m of t.matchAll(ONE)) {
    if (m[1]) { ms += /hour/.test(m[1]) ? 18e5 : 3e4; continue; }
    const n = /^\d/.test(m[2]) ? parseFloat(m[2]) : WORDS[m[2]], unit = /^h/.test(m[3]) ? 36e5 : /^m/.test(m[3]) ? 6e4 : 1e3;
    ms += (n + (m[4] ? 0.5 : 0)) * unit;
  }
  return ms > 0 ? Math.round(ms / 1000) * 1000 : null;
}
const START = /^(?:(?:set|start|put|make|create|give me|begin|run|need|i need)\s+)?(?:me\s+)?(?:up\s+)?(?:on\s+)?(?:a|an|another|the|my)?\s*(.*?)\s*\btimer\b\s*(.*)$/i, VERB = /^(?:set|start|put|make|create|give|begin|run|i need|timer|an?\s|\d)/i;
const NAME_OUT = /^(?:for|called|named|the|my|to|about|on|of|and|in)\s+|\s+(?:for|in|and)$/gi;
const name = (s) => { let t = String(s ?? '').replace(/[,"“”]/g, ' ').replace(/\s+/g, ' ').trim(), was; do { was = t; t = t.replace(NAME_OUT, '').replace(/^(?:for|called|named)$/i, '').trim(); } while (t !== was); return t; };
/** The whole utterance as a timer command, or null. active: is one running (only then does a bare "how long is left" mean a timer). */
export function parseTimer(said, { active = false } = {}) {
  const t = tidy(said).replace(/\b(twenty|thirty|forty)-five\b/gi, '$1 five'); if (!t || t.length > 120 || !/timer|how (?:long|much)/i.test(t)) return null;
  let m;
  if ((m = /^(?:cancel|stop|end|delete|remove|clear|turn off|kill|forget)\s+(all\s+)?(?:of\s+)?(?:the\s+|my\s+)*(.*?)\s*timers?$/i.exec(t))) return { kind: 'cancel', all: !!m[1] || /timers$/i.test(t) && !m[2], name: name(m[2]) || null };
  if ((m = /^how (?:long|much time)(?: is| do i have|[’']s)?(?: left| remaining| until)?(?: (?:on|for|until|in))?(?: the| my)?\s*(.*?)\s*timer(?: goes off| ends| is done| rings)?$/i.exec(t))) return { kind: 'left', name: name(m[1]) || null };
  if (active && /^how (?:long|much time)(?: is| do i have|[’']s)?(?: left| remaining)$/i.test(t)) return { kind: 'left', name: null };
  if ((m = new RegExp(`^add (?:another )?(${DURATION})(?: more)? to (?:the |my )?(.*?)\\s*timer$`, 'i').exec(t))) return { kind: 'add', ms: parseSpan(m[1]), name: name(m[2]) || null };
  if (!(m = START.exec(t)) || !(VERB.test(t) || new RegExp(`^${DURATION}`, 'i').test(t))) return null;
  const d = new RegExp(DURATION, 'i'), at = d.exec(m[2]) ? 2 : d.exec(m[1]) ? 1 : 0; if (!at) return null;
  const ms = parseSpan(d.exec(m[at])[0]), label = name(`${m[1].replace(at === 1 ? d : /$^/, ' ')} ${m[2].replace(at === 2 ? d : /$^/, ' ')}`);
  if (!ms || label.split(' ').length > 5) return null;
  return { kind: 'start', ms, name: label || null };
}
const two = (n) => String(n).padStart(2, '0');
/** 543000 → "9:03", with hours when there are any. */
export const clockLeft = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`; };
/** 540000 → "9 minutes". */
export function spanWords(ms) {
  const s = Math.max(1, Math.round(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60, w = (n, u) => (n ? `${n} ${u}${n === 1 ? '' : 's'}` : '');
  return [w(h, 'hour'), w(m, 'minute'), h ? '' : w(x, 'second')].filter(Boolean).join(' and ');
}
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
export const titleOf = (t) => (t.name ? `${cap(t.name)} timer` : 'Timer');

/** load() → [{ id, name, ends, ms }], save(list), ring(timer, { late }), show(label) every second while one runs ('' at the end). */
export function createTimers({ load = () => [], save = () => {}, ring = () => {}, show = () => {}, now = Date.now, every = setInterval, stop = clearInterval } = {}) {
  let list = (Array.isArray(load()) ? load() : []).filter((t) => t && Number.isFinite(t.ends)).slice(0, MAX_TIMERS), beat = null;
  const label = () => { const [t] = list; return t ? `${t.name ? `${cap(clip(t.name, 18))} ` : ''}${clockLeft(t.ends - now())}${list.length > 1 ? ` +${list.length - 1}` : ''}` : ''; };
  const keep = () => { list.sort((a, b) => a.ends - b.ends); save(list.map((t) => ({ ...t }))); };
  function tick() {
    const due = list.filter((t) => t.ends <= now());
    if (due.length) { list = list.filter((t) => t.ends > now()); keep(); for (const t of due) { const late = now() - t.ends; if (late < LATE_MS) ring(t, { late }); } }
    show(label());
    if (!list.length && beat) { stop(beat); beat = null; }
  }
  const go = () => { if (list.length && !beat) { beat = every(tick, 1000); beat?.unref?.(); } show(label()); };
  const find = (q) => { if (!q) return list; const w = q.toLowerCase(); return list.filter((t) => (t.name ?? '').toLowerCase() === w || (t.name ?? '').toLowerCase().includes(w)); };
  return {
    list: () => list.map((t) => ({ ...t, left: Math.max(0, t.ends - now()) })), active: () => list.length > 0, tick, resume: () => { if (list.length) { go(); tick(); } },
    remove(id) { const had = list.length; list = list.filter((t) => t.id !== id); keep(); tick(); return list.length < had; },
    /** → { say, id? } */
    run(c) {
      if (c.kind === 'start') {
        if (c.ms > MAX_MS) return { say: 'A timer can be up to 24 hours. For longer, ask me for a reminder.' };
        if (list.length >= MAX_TIMERS) return { say: `You already have ${MAX_TIMERS} timers, the most I keep.` };
        const t = { id: `t${now().toString(36)}${list.length}`, name: c.name ? clip(c.name, 40) : null, ms: c.ms, ends: now() + c.ms }; list.push(t); keep(); go();
        return { say: `${t.name ? `${cap(t.name)} timer` : 'Timer'} set for ${spanWords(c.ms)}.`, id: t.id };
      }
      const hit = c.all ? list : find(c.name);
      if (!list.length) return { say: 'No timer is running.' };
      if (!hit.length) return { say: `I don't have a ${c.name} timer. Running: ${list.map((t) => titleOf(t).toLowerCase()).join(', ')}.` };
      if (c.kind === 'left') return { say: hit.map((t) => `${spanWords(t.ends - now())} left${t.name ? ` on the ${t.name} timer` : ''}`).join(', ').replace(/^./, (x) => x.toUpperCase()) + '.' };
      if (hit.length > 1 && !c.all) return { say: `Which one? ${hit.map((t) => `${titleOf(t)}, ${clockLeft(t.ends - now())} left`).join('. ')}.` };
      if (c.kind === 'add') { const t = hit[0]; t.ends += c.ms; keep(); go(); return { say: `Added ${spanWords(c.ms)}. ${spanWords(t.ends - now())} left.`.replace(/\. ./, (x) => x.toUpperCase()) }; }
      const gone = new Set(hit.map((t) => t.id)), text = hit.length > 1 ? `All ${hit.length} timers are cancelled.` : `${titleOf(hit[0])} cancelled.`; list = list.filter((t) => !gone.has(t.id)); keep(); tick();
      return { say: text };
    },
  };
}
