// "Add a dentist appointment to my calendar tomorrow at 3" done at once by fixed code. The live voice only talked about it, the check behind it took nine
// seconds, two models gave no answer, and after half a minute he hung up.
import { tidy } from './phrases.mjs';

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'], MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAY = `(?:on |for |this |next |the )*(today|tonight|tomorrow|the day after tomorrow|${DAYS.join('|')}|(?:the )?\\d{1,2}(?:st|nd|rd|th)?(?: of)? (?:${MONTHS.join('|')})[a-z]*|(?:${MONTHS.join('|')})[a-z]* \\d{1,2}(?:st|nd|rd|th)?)`;
const TIME = '(?:at |from |around )?(\\d{1,2})(?:[:.](\\d{2}))? ?(am|pm|a\\.m\\.|p\\.m\\.|o[\'’]?clock)?(?: (?:in the )?(morning|afternoon|evening|night))?', TO = '(?: ?(?:-|to|till|until) ?(\\d{1,2})(?:[:.](\\d{2}))? ?(am|pm|a\\.m\\.|p\\.m\\.)?)?';
const CAL = '(?:(?:to|on|in|into) (?:my |the )?(?:google )?(?:calendar|schedule|agenda|diary))', p2 = (n) => String(n).padStart(2, '0');
/** → { title, start, end?, allDay? } as local times "2026-12-24T15:00:00", { ask: 'time' | 'day', … } when that is missing, or null */
export function parseCalendarAdd(said, now = Date.now()) {
  let t = tidy(said).replace(/[‘’]/g, "'").replace(/^(?:hey |ok |okay )?jarvis[, ]+/i, '').replace(/^(?:can you |could you |i want (?:you )?to |i need (?:you )?to )/i, ''); if (!t || t.length > 200) return null;
  if (!/^(?:add|put|create|make|schedule|book|set ?up|write)\b/i.test(t)) return null;
  // "… tomorrow at 5 and then open it": more than an entry, so not done here (25 December: an event called "And then open it").
  if (/(?:,|\band\b|\bthen\b)\s*(?:then\s+)?(?:open|show|send|call|ring|tell|remind|text|email|invite|share|play)\b/i.test(t)) return null; const cal = new RegExp(CAL, 'i').test(t);
  if (!cal && !/^(?:add|create|make|schedule|set ?up|put) (?:an? |another )?(?:new )?(?:calendar )?(?:event|appointment|meeting)\b/i.test(t)) return null; if (/\b(?:reminder|alarm|timer|business|goal|habit|call me)\b/i.test(t) || /\bevery\b|\beach\b/i.test(t)) return null;
  t = t.replace(new RegExp(CAL, 'i'), ' ').replace(/\s+/g, ' ').trim(); const d0 = new Date(now); d0.setHours(0, 0, 0, 0);
  const dm = new RegExp(`\\b${DAY}\\b`, 'i').exec(t); let day = null;
  if (dm) { const w = dm[1].toLowerCase(), plus = (n) => { const x = new Date(d0); x.setDate(x.getDate() + n); return x; };
    if (/after tomorrow/.test(w)) day = plus(2); else if (w === 'tomorrow') day = plus(1); else if (/^to(?:day|night)$/.test(w)) day = plus(0); else if (DAYS.includes(w)) day = plus(((DAYS.indexOf(w) - d0.getDay() + 7) % 7) || 7);
    else { const n = Number(/\d{1,2}/.exec(w)[0]), mo = MONTHS.findIndex((x) => w.includes(x)); day = new Date(d0.getFullYear(), mo, n); if (day.getMonth() !== mo) return null; if (day < d0) day.setFullYear(day.getFullYear() + 1); }
    t = `${t.slice(0, dm.index)} ${t.slice(dm.index + dm[0].length)}`.replace(/\s+/g, ' ').trim(); }
  const all = [...t.matchAll(new RegExp(`(?:^|\\s)${TIME}${TO}(?=$|[\\s,.])`, 'gi'))].filter((m) => /^\s*(?:at|from|around)\b/i.test(m[0]) || m[2] || m[3]), tm = all.at(-1); let from = null, to = null;
  if (tm) { const h24 = (h, m, ap, part, after) => { let x = Number(h); const y = Number(m ?? 0), a = String(ap ?? '').replace(/\./g, '').toLowerCase(), q = String(part ?? '').toLowerCase(); if (x > 23 || y > 59) return null; if ((a === 'pm' || /afternoon|evening|night/.test(q) || /tonight/i.test(dm?.[1] ?? '')) && x < 12) x += 12; else if ((a === 'am' || q === 'morning') && x === 12) x = 0; else if (!a.startsWith('a') && !q && x > 0 && x < 7) x += 12; if (after != null && x * 60 + y <= after && x < 12) x += 12; return x * 60 + y; };
    from = h24(tm[1], tm[2], tm[3], tm[4]); if (from == null) return null; if (tm[5]) { to = h24(tm[5], tm[6], tm[7], null, from); if (to == null || to <= from) to = null; }
    t = `${t.slice(0, tm.index)} ${t.slice(tm.index + tm[0].length)}`.replace(/\s+/g, ' ').trim(); }
  let title = t.replace(/^(?:add|put|create|make|schedule|book|set ?up|write)(?: down)? /i, '').replace(/^(?:an? |another |the )?(?:new )?(?:calendar )?event (?:called |named |titled |for |about )?/i, '').replace(/^(?:an? |another |the |my )(?=\S)/i, '').replace(/\b(?:called|named|titled) /i, '').replace(/[\s,.;:]+$|^[\s,.;:]+/g, '').replace(/\s+(?:for|at|on|from|to|in)$/i, '').replace(/^["“'](.*)["”']$/, '$1').trim();
  if (!title || /^(?:add|put|create|event|it|this|that|something)$/i.test(title)) return null; title = title.charAt(0).toUpperCase() + title.slice(1);
  if (!day && from == null) return null; if (!day) { day = new Date(d0); if (from * 60_000 + d0.getTime() < now) day.setDate(day.getDate() + 1); }
  if (from == null) return { ask: 'time', title }; const iso = (m) => `${day.getFullYear()}-${p2(day.getMonth() + 1)}-${p2(day.getDate())}T${p2(Math.floor(m / 60))}:${p2(m % 60)}:00`; return { title, start: iso(from), ...(to ? { end: iso(to) } : {}) };
}
const when = (iso) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }) + ' at ' + iso.slice(11, 16);
/** create(args) → the tool's own answer. → the line for him */
export async function calendarAdd(c, create) {
  if (c.ask) return `At what time is ${c.title}?`;
  try { const out = String(await create(c)); return /^Added\b/.test(out) ? `Added: ${c.title}, ${when(c.start)}.` : /accepted/.test(out) ? `Google took “${c.title}” for ${when(c.start)}, but I could not see it there yet. Have a look at your calendar.` : out.slice(0, 200); }
  catch (e) { const w = String(e?.message ?? e); return /said no/.test(w) ? 'OK. I added nothing.' : /not be connected|not connected|no (?:active )?connect/i.test(w) ? 'Your calendar is not connected. Say “connect my calendar”.' : 'Google Calendar did not take it just now, so nothing was added. Try again in a minute.'; }
}
