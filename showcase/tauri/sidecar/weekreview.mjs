// "How was my week": the last seven days in a few sentences, from what this Mac already knows (the task log, habits, reading, Apple Health,
// his channel, PayPal, and next week's calendar). Rules and fixed sentences, no model call. A part with no data is left out, never guessed.
import { didPhrases, failLine, joinDid } from './didlines.mjs';
const LEAD = '^\\s*(?:(?:hey\\s+)?jarvis[,.]?\\s+)?(?:please\\s+)?(?:(?:can|could|would)\\s+you\\s+)?';
const ASK = new RegExp(`${LEAD}(?:how\\s+(?:was|is|did)\\s+my\\s+week(?:\\s+go(?:ing)?)?|(?:give\\s+me\\s+|show\\s+me\\s+|do\\s+)?(?:my\\s+|a\\s+|the\\s+)?week(?:ly)?\\s+(?:review|recap|summary|wrap[- ]?up)|(?:recap|review|sum\\s+up|summari[sz]e|wrap\\s+up)\\s+my\\s+week)\\s*(?:please)?\\s*[.!?]*\\s*$`, 'i');
/** Is the whole utterance a request for the week ("how was my week", "weekly review")? */
export const isWeekRequest = (said) => ASK.test(String(said ?? '')) && String(said).length < 80;

const DAY = 864e5, n = (k, one, many = `${one}s`) => `${k} ${k === 1 ? one : many}`, num = (v) => Math.round(v).toLocaleString('en-US');
const clip = (s, k = 45) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > k ? `${t.slice(0, k - 1)}…` : t; };
const mean = (xs) => { const v = xs.filter((x) => Number.isFinite(x) && x > 0); return v.length >= 3 ? v.reduce((a, b) => a + b, 0) / v.length : null; }; // fewer than three days say nothing about a week
const hours = (h) => `${Math.floor(h + 1 / 120)} h ${String(Math.round(h * 60) % 60).padStart(2, '0')} min`;

/**
 * ctx: { now, name, tasks: [{instruction, status, startedAt, source, result, events}], full: is the task log cut before the week began, goals: goals.view(), life, channel, money, budget: budgetView,
 *        calendar: { state, events }, deadlines: [{title, due, status}] } → { text, parts }
 */
export function buildWeek(ctx = {}) {
  const now = ctx.now ?? Date.now(), from = now - 7 * DAY, parts = [], g = ctx.goals ?? {};
  const mine = (ctx.tasks ?? []).filter((t) => t.startedAt >= from && t.startedAt <= now && t.source !== 'scheduled').sort((a, z) => a.startedAt - z.startedAt);
  const did = joinDid(mine.flatMap((t) => didPhrases(t, now)), ctx.full ? 'Among other things,' : ''), bad = mine.filter((t) => failLine(t)).length;
  if (did) parts.push(did);
  if (bad) parts.push(`${n(bad, 'thing')} did not work.`);
  const habits = (g.habits ?? []).map((h) => ({ title: h.title, days: h.week.filter(Boolean).length }));
  if (habits.length) parts.push(`Habits: ${habits.slice(0, 4).map((h) => `${clip(h.title, 30)} ${h.days} of 7 days`).join(', ')}.`);
  const read = (g.reading?.days ?? []).slice(-7).reduce((a, d) => a + d.v, 0); if (read) parts.push(`You read for ${n(read, 'minute')}.`);
  for (const [key, say] of [['sleep', (a) => `You slept ${hours(a)} a night`], ['steps', (a) => `You walked ${num(a)} steps a day`]]) {
    const s = ctx.life?.metrics?.find((m) => m.key === key)?.series; if (!s) continue;
    const a = mean(s.slice(-7)), b = mean(s.slice(-14, -7)); if (a == null) continue;
    const p = b ? Math.round((a / b - 1) * 100) : 0;
    parts.push(`${say(a)} on average${b == null ? '' : Math.abs(p) < 4 ? ', about the same as the week before' : `, ${Math.abs(p)}% ${p > 0 ? 'more' : 'less'} than the week before`}.`);
  }
  if (ctx.life?.workouts?.week) parts.push(`${n(ctx.life.workouts.week, 'workout')}, ${ctx.life.workouts.minutes} minutes in all.`);
  const w = ctx.channel?.week; if (w && Number.isFinite(w.views)) parts.push(`${clip(ctx.channel.name, 40)} got ${num(Math.max(0, w.views))} views${w.subs ? ` and ${w.subs > 0 ? 'gained' : 'lost'} ${n(Math.abs(w.subs), 'subscriber')}` : ''}.`);
  const b = ctx.budget; if (b && !b.why) parts.push(b.over ? `You are ${num(b.over)} ${b.cur} over this month's budget (PayPal only).` : `${num(b.left)} ${b.cur} of this month's budget is left (PayPal only).`);
  if (!parts.length) parts.push('I have nothing written down for this week yet.');
  const next = [], cal = ctx.calendar ?? { state: 'none' }, evs = (cal.events ?? []).filter((e) => e.start >= now).sort((a, z) => a.start - z.start), day = (t) => new Date(t).toLocaleDateString('en-GB', { weekday: 'long' });
  if (cal.state === 'ok') next.push(evs.length ? `${n(evs.length, 'event')} in the next seven days, first ${clip(evs[0].title, 40)} on ${day(evs[0].start)}` : 'nothing on your calendar for the next seven days');
  else if (cal.state === 'error') next.push('I could not read your calendar just now');
  const due = (ctx.deadlines ?? []).filter((d) => d.status === 'open' && d.due <= now + 7 * DAY).sort((a, z) => a.due - z.due); if (due.length) next.push(`due: ${due.slice(0, 3).map((d) => clip(d.title, 35)).join(', ')}`);
  if (next.length) parts.push(`Ahead: ${next.join('; ')}.`);
  return { text: `Your last seven days${ctx.name ? `, ${ctx.name}` : ''}. ${parts.join(' ')}`.slice(0, 1200), parts };
}
