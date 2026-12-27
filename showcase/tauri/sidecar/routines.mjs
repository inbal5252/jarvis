// Learns his routines: what he asks for again and again at about the same time, from Jarvis's own list of what he asked. Found by counting, not by a model, and
// nothing runs by itself before he said yes to that one. Things that send, buy, delete or change anything are never offered. A routine runs his own words, as
// if he had just said them, so every question for his OK still comes. When he is not at the Mac at that time, that day is left out.
import { randomBytes } from 'node:crypto';
import { clip, tidy } from './phrases.mjs';

const DAY = 864e5, LOOK = 28 * DAY, NEAR = 45, WINDOW = 40, MAX = 12, NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const LEAD = /^(?:(?:hey|ok|okay)[, ]+)?(?:jarvis[, ]+)?(?:(?:please|can you|could you|will you) )*/i;
const NEVER = /\b(?:send|text|message|email|e-mail|mail|whatsapp|reply|answer (?:him|her|them)|call|phone|post|publish|upload|share|buy|order|pay|book|cancel|delete|remove|erase|empty|trash|move|rename|install|uninstall|update|restart|shut ?down|log ?out|sign|password|forget|remember|remind|allow|approve|transfer|invite|unsubscribe|undo|yes|no)\b|שלח|תשלח|מחק|קנה|תקנה|שלם/i;
/** Only things that show, play, open or tell. */
const FINE = /^(?:open|show|play|start|read|give me|tell me|brief me|what(?:'s| is| are| do| did)?|how(?:'s| is| did| many| much| was)?|when(?:'s| is)?|which|check|run|put on|turn on|turn up|turn down|set (?:the )?volume|good morning|good night|focus|go to|launch|any|do i|search|find|close|hide|mute|pause|מה|תפתח|פתח|תראה|נגן|תנגן)\b/i;
export const keyOf = (s) => tidy(s).replace(LEAD, '').toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/ (?:please|now|jarvis)$/i, '').replace(/\s+/g, ' ').trim();
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1), minute = (t) => { const x = new Date(t); return x.getHours() * 60 + x.getMinutes(); }, away = (a, b) => { const x = Math.abs(a - b) % 1440; return Math.min(x, 1440 - x); }, dayOf = (t) => new Date(t).toLocaleDateString('en-CA'), hm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
/** tasks: [{ instruction, startedAt, source, status }] → [{ key, text, at (minute of the day), days: [0-6], n }], the clearest first */
export function findRoutines(tasks, now) {
  const by = new Map(); for (const t of tasks) { if (now - t.startedAt > LOOK || !['chat', 'voice', 'phone', 'local', undefined].includes(t.source)) continue; const raw = tidy(t.instruction ?? ''); if (!raw || raw.startsWith('(') || raw.length > 120) continue; const text = raw.replace(LEAD, '').replace(/[.!?]+$/, ''), k = keyOf(raw); if (k.length < 4 || !FINE.test(text) || NEVER.test(text)) continue; by.set(k, [...(by.get(k) ?? []), { t: t.startedAt, text }]); }
  const out = [];
  for (const [key, l] of by) {
    let best = null; for (const a of l) { const c = minute(a.t), near = l.filter((x) => away(minute(x.t), c) <= NEAR), days = new Set(near.map((x) => dayOf(x.t))); if (!best || days.size > best.days.size) best = { near, days, c }; }
    const n = best.days.size, all = new Set(l.map((x) => dayOf(x.t))).size, wd = [...new Set(best.near.map((x) => new Date(x.t).getDay()))].sort((a, b) => a - b); if (n < all * 0.6) continue; // asked at any time of the day: no routine
    const weekly = wd.length === 1 && n >= 3; if (!weekly && n < 5) continue; const off = best.near.map((x) => { let v = minute(x.t) - best.c; if (v > 720) v -= 1440; if (v < -720) v += 1440; return v; }).sort((a, b) => a - b), at = (Math.round((best.c + off[off.length >> 1]) / 5) * 5 + 1440) % 1440;
    out.push({ key, text: l.at(0).text, at, days: weekly ? wd : wd.length >= 5 ? [0, 1, 2, 3, 4, 5, 6] : wd, n });
  }
  return out.sort((a, b) => b.n - a.n).slice(0, 8);
}
export const whenText = (r) => `${r.days.length === 7 ? 'every day' : r.days.length === 1 ? `every ${NAMES[r.days[0]]}` : r.days.map((x) => NAMES[x].slice(0, 3)).join(', ')} at ${hm(r.at)}`;
export function parseRoutine(said) {
  const t = tidy(said).replace(/[’]/g, "'").replace(LEAD, '').replace(/[.!?]+$/, ''); let m;
  if (/^(?:(?:what|which) (?:are|routines do) (?:my routines|you (?:know|see))|(?:show|list)(?: me)? my (?:learned )?routines|learn my (?:routines|habits)|what have you learned about my (?:day|routine|routines|habits))$/i.test(t)) return { do: 'list' };
  if (/^(?:do (?:that|it) (?:by yourself|yourself|automatically)(?: from now on)?|yes,? (?:do it )?by yourself|make (?:that|it) (?:a routine|automatic))$/i.test(t)) return { do: 'yes' }; if (/^(?:don't suggest routines|stop suggesting routines)$/i.test(t)) return { do: 'off' }; if (/^(?:suggest routines again|you can suggest routines)$/i.test(t)) return { do: 'on' };
  if ((m = /^(?:stop|delete|remove|cancel) (?:my |the )?routine (\d+)$/i.exec(t))) return { do: 'drop', n: +m[1] }; return null;
}
/** d: { load, save, tasks() → list, act(words), here() → he is at the Mac, busy(), tell({title, body}), changed, log, now } */
export function createRoutines(d) {
  const now = d.now ?? Date.now; let mem = null, seen = [], looked = 0, offered = null; const get = () => (mem ??= { on: [], no: [], off: false, last: '', ...(d.load() ?? {}) }), keep = async () => { await d.save(mem); d.changed?.(); };
  const look = async () => { looked = now(); const m = get(); seen = findRoutines(await d.tasks(), now()).filter((r) => !m.no.includes(r.key) && !m.on.some((x) => x.key === r.key)); return seen; };
  async function accept(key) { const m = get(), r = seen.find((x) => x.key === key); if (!r) return 'I don’t see that routine any more.'; if (m.on.length >= MAX) return `You have ${MAX} routines, the most I keep. Remove one first.`; m.on.push({ id: randomBytes(3).toString('hex'), key: r.key, text: clip(r.text, 160), at: r.at, days: r.days, ran: dayOf(now()) }); seen = seen.filter((x) => x !== r); offered = null; await keep(); return `Done. I do “${clip(r.text, 80)}” ${whenText(r)} by myself, when you are at the Mac. It starts tomorrow.`; }
  async function tick() {
    const m = get(), t = now(), c = minute(t), today = dayOf(t), wd = new Date(t).getDay();
    for (const r of m.on) { const late = c - r.at; if (r.ran === today || !r.days.includes(wd) || late < 0 || late > WINDOW) continue; if (d.busy() || !(await d.here())) continue; r.ran = today; await keep(); d.log?.('routine', { at: r.at }); if ((await d.tasks()).some((x) => t - x.startedAt < 3 * 36e5 && keyOf(x.instruction ?? '') === r.key)) return null; d.act(r.text); return r; } // he already asked for it himself: not twice
    if (t - looked > 6 * 36e5) await look(); if (m.off || m.last === today || !seen.length || d.busy() || !(await d.here())) return null; // one offer a day, and each only once
    const r = seen.find((x) => !(m.asked ?? []).includes(x.key)); if (!r) return null; m.last = today; m.asked = [...(m.asked ?? []), r.key].slice(-60); offered = r.key; await keep(); d.tell({ title: 'Shall I do this by myself?', body: `You ask “${clip(r.text, 70)}” ${whenText(r)}, ${r.n} times in four weeks. Say “do that by yourself”, or choose on the Command screen.` }); return null;
  }
  const api = {
    tick, look, accept, no: async (key) => { get().no = [...get().no, key].slice(-100); seen = seen.filter((x) => x.key !== key); if (offered === key) offered = null; await keep(); return null; }, drop: async (id) => { const m = get(), r = m.on.find((x) => x.id === id); m.on = m.on.filter((x) => x !== r); if (r) m.no = [...m.no, r.key].slice(-100); await keep(); return r ? `I don’t do “${clip(r.text, 60)}” by myself any more.` : null; },
    said(text) {
      const c = parseRoutine(text); if (!c) return null; const m = get(); if (c.do === 'yes') return offered ? accept(offered) : null; // "do that by yourself" about anything else is talk
      if (c.do === 'off' || c.do === 'on') { m.off = c.do === 'off'; return keep().then(() => (m.off ? 'I won’t suggest routines any more.' : 'I look for routines again.')); } if (c.do === 'drop') { const r = m.on[c.n - 1]; return r ? api.drop(r.id) : Promise.resolve('There is no routine with that number.'); }
      return look().then((l) => [m.on.length ? `By myself: ${m.on.map((r, i) => `${i + 1}. “${clip(r.text, 60)}” ${whenText(r)}`).join('; ')}.` : '', l.length ? `I noticed: ${l.slice(0, 4).map((r) => `“${clip(r.text, 60)}” ${whenText(r)}`).join('; ')}. Choose on the Command screen.` : ''].filter(Boolean).join(' ') || 'I see no routine yet. I look for things you ask at about the same time on five days, or on the same weekday three times.');
    },
    card() { const m = get(); return { title: 'Your routines', zone: 'side', tuck: true, hint: m.on.length ? `${m.on.length} by myself` : seen.length ? `${seen.length} noticed` : 'None yet', lines: [...m.on.map((r) => ({ text: cap(r.text), sub: `By myself, ${whenText(r)}`, off: `routine:drop:${r.id}` })), ...seen.slice(0, 4).map((r) => ({ text: cap(r.text), sub: `You ask this ${whenText(r)}`, acts: [{ label: 'Do it by yourself', do: `routine:yes:${r.key}` }, { label: 'No', do: `routine:no:${r.key}` }] }))], note: m.on.length || seen.length ? '' : 'When you ask the same thing at the same time again and again, I offer to do it by myself.' }; },
    button: (what) => { const [op, id] = String(what).split(/:(.*)/s); return op === 'yes' ? accept(id) : op === 'no' ? api.no(id) : op === 'drop' ? api.drop(id) : Promise.resolve(null); },
  };
  return api;
}
