// The evening wrap-up: what got done today (the task log), what is on tomorrow's calendar (read-only; honest when Calendar is not connected),
// what is still open and waiting for a yes, deadlines due within three days, and the notes captured today. Plain rules and fixed sentences: no model
// call, and everything it reads (task titles, event names, notes) is data that is only quoted, clipped. "Wrap up my day" is answered now by a
// local phrase route and is never turned into a reminder or a job; the timed one (default 21:00) goes out through the proactive notification path.
import { didPhrases, failLine, failedNote, joinDid } from './didlines.mjs';
export const DEFAULT_WRAP_TIME = '21:00';
export const CATCH_UP_MS = 3 * 36e5, SOON_DAYS = 3;
const DAY = 24 * 36e5;

const LEAD = /^(?:(?:hey|ok|okay) )?(?:jarvis\s*[,.:!]?\s*)?(?:please\s*[,.:!]?\s*)?/i;
const plain = (text) => String(text ?? '').replace(/\s+/g, ' ').trim().replace(/^[\s,.:!]+/, '').replace(LEAD, '').replace(LEAD, '').toLowerCase()
  .replace(/['’]/g, '').replace(/-/g, ' ').replace(/[,\s]+please[.!]?$/, '').replace(/[.!?]+$/, '').trim();

const REQUEST = [
  /^(?:(?:can|could|would) you )?(?:give me |show me )?(?:my |an? |the )?(?:evening|end of day|end of the day|daily) (?:wrap ?up|summary|recap)$/,
  /^(?:(?:can|could|would) you )?wrap up (?:my|the) day$/,
  /^(?:how did my day go|recap my day|sum up my day|summarise my day|summarize my day)$/,
];
/** Is the WHOLE utterance a request for the wrap-up ("wrap up my day", "evening wrap-up")? A longer sentence, or a task like "wrap up the report", is not. */
export function isWrapUpRequest(text) {
  const t = plain(text);
  return !!t && t.length <= 60 && REQUEST.some((r) => r.test(t));
}
/** A reminder or job title that is only the wrap-up: it is answered now, never kept. */
export const isWrapUpOnly = (text) => isWrapUpRequest(text);
export const WRAP_NOW = 'Nothing was saved: the wrap-up is not a reminder or a job. It is answered at once when asked, and a daily one is set by its time in the Routines settings.';

export function parseWrapTime(s) {
  const m = String(s ?? '').trim().match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
export const wrapTimeText = (s) => { const t = parseWrapTime(s) ?? parseWrapTime(DEFAULT_WRAP_TIME); return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
export const dayKey = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** Is the timed wrap-up due? On unless set off; from the set time to three hours later, once per calendar day. */
export function wrapUpDue({ on, time = DEFAULT_WRAP_TIME, lastDay, now = Date.now() } = {}) {
  if (on === false) return false;
  if (lastDay === dayKey(now)) return false;
  const t = parseWrapTime(time) ?? parseWrapTime(DEFAULT_WRAP_TIME), d = new Date(now);
  const at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, t).getTime();
  return now >= at; // from the set time to the end of that evening: a focus block that ends later the same night still gets it
}

const clip = (s, n = 50) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const hhmm = (ms) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const dayName = (ms) => new Date(ms).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const n = (k, one, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;

/**
 * ctx: { now, name, failures: [{what, why}], tasks: [{id, instruction, status, startedAt, source, result, events}], calendar: { state: 'ok'|'none'|'error', events }, open: [text], held: [text],
 *        deadlines: [{id, title, due, status, amount?}], notes: [{text, at}] } → { text, parts: [string] }
 */
export function buildWrapUp(ctx = {}) {
  const now = ctx.now ?? Date.now(), d = new Date(now), midnight = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const parts = [];
  const todays = (ctx.tasks ?? []).filter((t) => Number.isFinite(t.startedAt) && t.startedAt >= midnight && t.startedAt <= now + 36e5);
  const mine = todays.filter((t) => t.source !== 'scheduled'), ran = todays.filter((t) => t.source === 'scheduled');
  const open = (ctx.open ?? []).filter(Boolean), held = (ctx.held ?? []).filter(Boolean);
  const soon = (ctx.deadlines ?? []).filter((x) => x.status === 'open' && Number.isFinite(x.due) && x.due <= midnight + (SOON_DAYS + 1) * DAY).sort((a, b) => a.due - b.due);
  const notes = (ctx.notes ?? []).filter((x) => Number.isFinite(x.at) && x.at >= midnight);

  // What failed comes first: the phone's notification shows only the start.
  const oops = [...new Set([...mine.map(failLine), ...(ctx.failures ?? []).filter((x) => x.what).map(failedNote)].filter(Boolean))];
  if (oops.length) parts.push(`${oops.slice(0, 4).join(' ')}${oops.length > 4 ? ` ${oops.length - 4} more did not work.` : ''}`);
  const did = joinDid([...mine].sort((a, b) => a.startedAt - b.startedAt).flatMap((t) => didPhrases(t, now)));
  if (did) parts.push(did);
  if (ran.filter((t) => t.status === 'done').length) parts.push(`${n(ran.filter((t) => t.status === 'done').length, 'scheduled run')} also finished.`);
  if (held.length) parts.push(`${n(held.length, 'approval')} waiting for you.`);
  if (open.length) parts.push(`Still open: ${open.slice(0, 2).map((x) => clip(x, 90)).join(' ')}`);
  if (soon.length) parts.push(`Due soon: ${soon.slice(0, 3).map((x) => `${clip(x.title, 40)} ${x.due < midnight ? 'was due' : 'on'} ${dayName(x.due)}${x.amount ? ` (${clip(x.amount, 20)})` : ''}`).join('; ')}.`);
  if (notes.length) parts.push(`${n(notes.length, 'note')} captured today.`);
  if (!parts.length) parts.push('A quiet day: nothing to report and nothing waiting.');

  const cal = ctx.calendar ?? { state: 'none' };
  if (cal.state === 'ok') {
    const tomorrow = (cal.events ?? []).filter((e) => Number.isFinite(e.start) && e.start >= midnight + DAY && e.start < midnight + 2 * DAY).sort((a, b) => a.start - b.start);
    parts.push(tomorrow.length ? `Tomorrow: ${n(tomorrow.length, 'event')}, first ${clip(tomorrow[0].title, 40)} at ${hhmm(tomorrow[0].start)}.` : 'Nothing on your calendar tomorrow.');
  } else if (cal.state === 'error') parts.push('I could not read your calendar just now, so tomorrow is unchecked.');
  else parts.push('Your calendar is not connected, so I cannot tell you about tomorrow.');

  const text = `Good evening${ctx.name ? `, ${ctx.name}` : ''}. ${parts.join(' ')}`.slice(0, 880);
  return { text, parts };
}
