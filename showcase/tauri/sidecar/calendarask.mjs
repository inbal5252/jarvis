// "What's on my calendar tomorrow?" answered from the calendar itself, without a model: the voice model looked for a tool that no longer exists and gave up.
import { tidy } from './phrases.mjs';
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'], DAY = 864e5;
const WHEN = `(today|tonight|tomorrow|(?:this|the) week|(?:the )?next (?:7|seven|few) days|(?:on |this |next )?(?:${DAYS.join('|')}))`;
/** → { from, to, name } (ms) or null */
export function parseCalendarAsk(said, now = Date.now()) {
  const t = tidy(said).toLowerCase().replace(/[‘’]/g, "'"); if (!t || t.length > 90) return null;
  const MINE = '(?:my |the )?(?:google )?(?:calendar|schedule|agenda)', m = [
    `(?:what's|what is|whats|what do i have|show me|show|read|read me|check|look at|tell me|tell me what's|open and read) (?:on |in |is on )?${MINE}(?: (?:for|on))?(?: ${WHEN})?`,
    `what's ${WHEN} (?:on|in) ${MINE}`, `(?:do i have|have i got|is there) (?:anything|something|any (?:events?|meetings?|plans?))(?: (?:on|in) ${MINE})?(?: (?:for|on))? ${WHEN}`,
    `what (?:do i have|have i got|are my plans|events do i have|meetings do i have)(?: (?:on|in) ${MINE})?(?: (?:for|on))? ${WHEN}`, `(?:am i|i'm i) (?:free|busy) ${WHEN}`,
    // "What's on today?" (a suggestion in the phone app, 28 December: a model wrote its own notes to him instead): his calendar and his list for the day
    `(?:what's|what is|whats) (?:on|happening|going on|planned)(?: for)? ${WHEN}`, `(?:is there )?anything (?:on|happening|planned)(?: for)? ${WHEN}`, `what do i have on(?: for)? ${WHEN}`,
  ].map((p) => new RegExp(`^${p}$`).exec(t)).find(Boolean); if (!m) return null;
  const w = m[1] ?? 'today', dawn = new Date(now); dawn.setHours(0, 0, 0, 0); const at = (n) => { const d = new Date(dawn); d.setDate(d.getDate() + n); return d.getTime(); };
  if (/week|days/.test(w)) return { from: now, to: at(7), name: 'in the next seven days', many: true }; if (w === 'tomorrow') return { from: at(1), to: at(2), name: 'tomorrow' }; if (/today|tonight/.test(w)) return { from: at(0), to: at(1), name: 'today' };
  const d = DAYS.findIndex((x) => w.endsWith(x)), n = ((d - dawn.getDay() + 7) % 7) || 7; return { from: at(n), to: at(n + 1), name: `on ${DAYS[d][0].toUpperCase()}${DAYS[d].slice(1)}` };
}
const hm = (t) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
/** events: parseEvents' rows { title, start, end, allDay? }; start as a time or an ISO text */
export function calendarLine(events, ask) {
  const at = (v) => (typeof v === 'number' ? v : Date.parse(String(v ?? ''))), rows = (events ?? []).map((e) => ({ title: String(e.title ?? e.summary ?? 'Busy').slice(0, 80), at: at(e.start), all: e.allDay === true || /^\d{4}-\d\d-\d\d$/.test(String(e.start)) })).filter((e) => Number.isFinite(e.at)).sort((a, b) => a.at - b.at);
  if (!rows.length) return `You have nothing on your calendar ${ask.name}.`;
  const say = (e) => `${ask.many ? `${new Date(e.at).toLocaleDateString('en-GB', { weekday: 'long' })}${e.all ? '' : ' '}` : ''}${e.all ? (ask.many ? '' : 'All day') : `${ask.many ? 'at' : 'At'} ${hm(e.at)}`}: ${e.title}`;
  return `You have ${rows.length} thing${rows.length === 1 ? '' : 's'} ${ask.name}. ${rows.slice(0, 6).map(say).join('. ')}.${rows.length > 6 ? ` And ${rows.length - 6} more.` : ''}`;
}
/** His own list for the day, after the calendar: what is due today or overdue, in words, no ids. texts: plain strings. → '' when there is nothing */
export function dayListLine(texts, late = 0) {
  const t = [...new Set((texts ?? []).map((x) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)).filter(Boolean))];
  if (!t.length) return 'Nothing is due on your list today.';
  const list = t.length === 1 ? t[0] : `${t.slice(0, Math.min(t.length, 5) - 1).join(', ')} and ${t[Math.min(t.length, 5) - 1]}`;
  return `On your list for today: ${list}${t.length > 5 ? `, and ${t.length - 5} more` : ''}.${late ? ` ${late === 1 ? 'One of them is' : `${late} of them are`} overdue.` : ''}`;
}
