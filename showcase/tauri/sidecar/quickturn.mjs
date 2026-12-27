// Calls that answer fast, and several questions in one sentence ("the weather, my calendar and …"). No model in any of this.
import { tidy } from './phrases.mjs';
import { parseSend } from './sendword.mjs';

export const HOLD_MS = 1500;
/** The one short line said while the answer is being fetched. */
export function holdLine(words) {
  const t = String(words ?? '').toLowerCase();
  if (/\b(?:message|text|whats ?app|send|tell)\b/.test(t)) return 'Working on your message.';
  if (/\b(?:calendar|schedule|agenda|meetings?|appointments?)\b|\bam i (?:free|busy)\b/.test(t)) return 'Checking your calendar.';
  if (/\b(?:weather|rain|umbrella)\b/.test(t)) return 'Checking the weather.';
  if (/\be-?mails?\b|\binbox\b/.test(t)) return 'Checking your mail.';
  return 'One moment.';
}
/** Waits for work; after ms without an answer calls hold(signal) once. The signal is aborted when a real answer is there. */
export async function withHold(work, { ms = HOLD_MS, hold = null } = {}) {
  if (!hold) return work;
  const ctl = new AbortController(); let done = false, speaking = null;
  const timer = setTimeout(() => { if (!done) speaking = Promise.resolve().then(() => hold(ctl.signal)).catch(() => {}); }, ms);
  try { const got = await work; if (got) ctl.abort(); return got; } finally { done = true; clearTimeout(timer); await speaking; }
}

const DAY = '(today|tonight|tomorrow)';
const WEATHER = [
  `(?:(?:what's|what is|whats|how's|how is|check|show me|give me|tell me) )?(?:the )?weather(?: like)?(?: (?:for )?${DAY})?(?: like)?`,
  `(?:what's|what is|whats|how's|how is) ${DAY}'s weather`,
  `(?:will it|is it going to|is it gonna) rain(?: ${DAY})?`, `do i need (?:an )?umbrella(?: ${DAY})?`,
].map((p) => new RegExp(`^${p}$`));
/** → { day: 0 | 1 } for a whole weather question about where he lives, or null (another city goes to the model). */
export function parseWeatherAsk(said) {
  const t = tidy(said).toLowerCase().replace(/[‘’]/g, "'").replace(/[.!?]+$/, '').replace(/^(?:hey |ok |okay )?(?:jarvis[, ]+)?(?:please )?(?:(?:can|could) you )?(?:please )?(?:tell me )?/, '').replace(/ please$/, '');
  if (!t || t.length > 70) return null;
  const m = WEATHER.map((r) => r.exec(t)).find(Boolean);
  return m ? { day: m[1] === 'tomorrow' ? 1 : 0 } : null;
}
export function weatherLine(w, day = 0) {
  if (!w) return 'I could not get the weather just now.';
  return `${day ? 'Tomorrow' : 'Today'}: ${w.text.replace(/°C/g, ' degrees').replace(/(\d)% chance/, '$1 percent chance')}.`;
}

// Never split: anything that writes, sends or starts something. "Send Erez a message saying I'm late and hungry" is one thing.
const DOING = /^(?:send|text|message|e-?mail|mail|tell(?! me\b)|reply|answer|remind|add|put|create|make|schedule|book|set|write|note|remember|save|delete|cancel|remove|call|ring|invite|share|post|buy|if|when|unless|every)\b/i;
const LEAD = /^(?:(?:hey |ok |okay )?jarvis[,.:! ]+|please |also |and |then |plus |(?:can|could|would|will) you |i (?:want|need)(?: you)? to )+/i;
const bare = (s) => String(s).trim().replace(LEAD, '').replace(/[.!\s]+$/, '').trim();
/** A bare "my calendar" or "the weather today" inside a list is a question about it. */
function asQuestion(p) {
  const m = /^(?:(?:tell me|check|show me) )?(?:about )?(?:my |the )?(calendar|schedule|agenda)( (?:for )?(?:today|tomorrow))?$/i.exec(p);
  if (m) return `what's on my calendar${m[2] ?? ''}`;
  return p;
}
/** One sentence → its questions, or null when it is one thing (or anything that must stay whole). */
export function splitAsk(said) {
  const t = String(said ?? '').trim(); if (!t || t.startsWith('(') || t.length > 240) return null;
  if (parseSend(t) || DOING.test(bare(t)) || /\b(?:saying|says|that says)\b|["“”:]/i.test(t)) return null;
  const parts = t.split(/\s*(?:[,;]|\?+|(?<=[a-z])\.(?=\s)|\band\b|\balso\b|\bthen\b|\bplus\b)\s*/i).map(bare).filter((p) => p && !/^(?:please|thanks?|thank you)$/i.test(p));
  if (parts.length < 2 || parts.length > 5 || parts.some((p) => DOING.test(p) || parseSend(p))) return null;
  return parts.map(asQuestion);
}
/** parts + answerer(part) → a function that reads the answer, or null. Only when two or more can be answered here: → { runs, rest }. */
export function planAsks(said, answerer) {
  const parts = splitAsk(said); if (!parts) return null;
  const all = parts.map((p) => ({ part: p, run: answerer(p) })), runs = all.filter((x) => x.run);
  return runs.length < 2 ? null : { runs, rest: all.filter((x) => !x.run).map((x) => x.part).join(', and ') };
}
/** The code answers, in his order, as one reply. */
export async function runAsks(plan) {
  const got = await Promise.all(plan.runs.map((x) => Promise.resolve().then(x.run).catch(() => 'One of those did not answer just now.')));
  return got.map((g) => (typeof g === 'string' ? g : g?.say)).filter(Boolean).join(' ');
}
