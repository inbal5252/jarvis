// Drop-down cards for finished tasks: a timer, the weather, a saved note, a scheduled reminder, focus, a new file, a contact.
// Pure: each builder turns what a task did into the plain data roamies/dropcard.js draws. The cards only show; they never act.
//   { type, head, lead: [words, quieter words], big?, until? (epoch ms, counts down), rows: [{ k?, v, copy? }], body?, copy? }
import path from 'node:path';

const clip = (s, n) => { const t = String(s ?? '').trim(); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t; };
const row = (k, v, copy) => ({ ...(k ? { k } : {}), v: clip(v, 200), ...(copy ? { copy: true } : {}) });
const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);
const hm = (ms) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const dayTime = (ms) => `${new Date(ms).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}, ${hm(ms)}`;

export function timerCard(t) {
  if (!t || !Number.isFinite(t.ends)) return null;
  return { type: 'timer', head: t.name ? `${cap(clip(t.name, 30))} timer` : 'Timer', lead: ['Timer running', ''], until: t.ends, rows: [row('Rings', hm(t.ends))] };
}
export function weatherCard(w, day = 0) {
  if (!w) return null;
  const main = w.now ?? w.high ?? w.low; if (main == null) return null;
  const rows = [w.what && row('Sky', cap(w.what)), w.high != null && row('High', `${w.high}°C`), w.low != null && row('Low', `${w.low}°C`), w.rainChance != null && row('Rain', `${w.rainChance}%`)].filter(Boolean);
  return { type: 'weather', head: day ? (day === 1 ? 'Tomorrow' : 'Forecast') : 'Weather now', lead: ['Here is the weather', ''], big: `${main}°`, rows };
}
export function noteCard(text) {
  const body = clip(text, 600);
  return body ? { type: 'note', head: 'Note saved', lead: ['Saved', ' to your notes.'], rows: [], body, copy: body } : null;
}
/** j: a scheduler job { kind, brief, due, cron?, repeat? }. */
export function scheduledCard(j, repeats = '') {
  if (!j?.brief) return null;
  const when = Number.isFinite(Date.parse(j.due)) ? dayTime(Date.parse(j.due)) : Number.isFinite(j.due) ? dayTime(j.due) : '';
  const head = { reminder: 'Reminder', research: 'Research', check: 'Check' }[j.kind] ?? 'Scheduled';
  return { type: 'scheduled', head, lead: ['Scheduled', ', I will take it from here.'], rows: [when && row(j.cron || repeats ? 'Next' : 'When', when), (repeats || j.cron) && row('Repeats', repeats || 'On a schedule')].filter(Boolean), body: clip(j.brief, 300) };
}
export function focusCard({ minutes, task, until } = {}) {
  const end = Number.isFinite(until) ? until : Number.isFinite(minutes) ? Date.now() + minutes * 60_000 : null;
  if (!end) return null;
  return { type: 'focus', head: 'Focus', lead: ['Focus is on', ''], until: end, rows: [task && row('On', task), row('Ends', hm(end))].filter(Boolean) };
}
const DOCS = /\.(md|txt|rtf|docx?|csv|html?|pdf)$/i;
/** Only documents he would open, never code files a build writes. */
export function fileCard(file, content, home = '') {
  const f = String(file ?? ''); if (!DOCS.test(f)) return null;
  const dir = path.dirname(f), where = home && dir.startsWith(home) ? `~${dir.slice(home.length)}` : dir;
  const text = /\.(md|txt|csv)$/i.test(f) ? clip(content, 280) : '';
  return { type: 'file', head: 'File ready', lead: ['Your file', ' is saved.'], rows: [row('Name', path.basename(f)), row('Folder', where, true)], ...(text ? { body: text, copy: String(content) .slice(0, 16000) } : {}) };
}
/** Tools that finish with a card. The card is read from what the tool reported, so a refused or failed task shows none. */
export function withCards(tools, { drop, job = () => null, repeats = (r) => r, home = '' }) {
  const after = {
    schedule_task: (args, out) => { const id = /\(id ([\w-]+)\)\.?$/.exec(out)?.[1], j = id ? job(id) : null; return j && scheduledCard(j, j.repeat ? repeats(j.repeat) : ''); },
    write_file: (args, out) => { const f = /^(?:Created|Replaced) (.+?): (?:wrote \d+ bytes|a Word document)/.exec(out)?.[1]; return f && fileCard(f, args?.content, home); },
  };
  for (const t of tools) {
    const make = after[t?.name]; if (!make) continue;
    const run = t.execute;
    t.execute = async (args, ctx) => { const out = await run(args, ctx); try { if (!ctx?.background && typeof out === 'string') drop(make(args, out) || null); } catch { /* a card never breaks a task */ } return out; };
  }
}
export function contactCard(matches) {
  if (!Array.isArray(matches) || matches.length !== 1) return null; // several matches: Jarvis asks which one
  const c = matches[0], name = String(c?.name ?? '').trim(); if (!name) return null;
  const val = (x) => (typeof x === 'string' ? x : x?.value ?? x?.number ?? x?.address ?? '');
  const rows = [...(c.phones ?? []).slice(0, 3).map((p) => row('Phone', val(p), true)), ...(c.emails ?? []).slice(0, 2).map((e) => row('Email', val(e), true))].filter((r) => r.v);
  return rows.length ? { type: 'contact', head: clip(name, 40), lead: ['Here is the contact', ''], rows } : null;
}
