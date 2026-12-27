// The Goals screen's own small store (goals.json in the data folder) and its voice commands: yearly goals, daily habits, reading minutes, one
// savings goal, one countdown, trips. Everything here is what he told Jarvis; nothing is guessed. No tool and no prompt text: a phrase route.
import { randomBytes } from 'node:crypto';
import { readJson, writeJson } from './store.mjs';
import { parseDateText } from './deadlines.mjs';
import { dayKey } from './usage.mjs';

const MAX = { goals: 12, habits: 12, trips: 100 }, KEEP_DAYS = 400;
const clean = (s, n = 60) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const id = () => randomBytes(4).toString('hex');
const same = (a, b) => clean(a).toLowerCase() === clean(b).toLowerCase();
const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, hundred: 100 };
const N = `(\\d[\\d,]*(?:\\.\\d+)?|${Object.keys(NUM).join('|')})`;
const num = (s) => NUM[String(s).toLowerCase()] ?? Number(String(s).replace(/,/g, ''));
const LEAD = '^\\s*(?:(?:hey\\s+)?jarvis[,.]?\\s+)?(?:please\\s+)?', END = '\\s*[.!]?\\s*$';
const rx = (s) => new RegExp(`${LEAD}${s}${END}`, 'i');

const CUR = { shekel: 'ILS', shekels: 'ILS', nis: 'ILS', ils: 'ILS', '₪': 'ILS', dollar: 'USD', dollars: 'USD', usd: 'USD', $: 'USD', euro: 'EUR', euros: 'EUR', eur: 'EUR', '€': 'EUR' };
const sum = (v, cur) => (cur ? `${v.toLocaleString('en-US')} ${cur}` : v.toLocaleString('en-US'));
/** This month's budget against what the Money screen knows he paid: { amount, used, left, over, cur } or { amount, why } when they can't be compared.
 *  money: moneyView (importdata.mjs) or null. Only PayPal is known, so whoever shows it says so. */
export function budgetView(budget, money, now = Date.now()) {
  if (!budget) return null;
  const { amount, cur = null } = budget;
  if (!money) return { amount, cur, why: 'no payments to compare yet' };
  if (cur && cur !== money.currency) return { amount, cur, why: `your budget is in ${cur} and your payments are in ${money.currency}` };
  const used = money.months.find((m) => m.month === dayKey(now).slice(0, 7))?.out ?? 0, left = Math.round((amount - used) * 100) / 100;
  return { amount, cur: money.currency, used, left: Math.max(0, left), over: Math.max(0, -left) };
}
/** "How much of my budget is left": one honest line. */
export function budgetLine(b) {
  if (!b) return 'You have no monthly budget yet. Say “set my monthly budget to 2000”.';
  if (b.why) return `Your monthly budget is ${sum(b.amount, b.cur)}, but ${b.why}.`;
  return b.over ? `You are ${sum(b.over, b.cur)} over your ${sum(b.amount, b.cur)} budget this month, counting PayPal only.` : `${sum(b.left, b.cur)} left of ${sum(b.amount, b.cur)} this month, counting PayPal only.`;
}

export function createGoals({ file, now = Date.now } = {}) {
  const blank = () => ({ goals: [], habits: [], reading: {}, savings: null, budget: null, countdown: null, trips: [] });
  const read = () => { const d = readJson(file, { backup: true }); const b = blank(); if (!d || typeof d !== 'object') return b; for (const k of ['goals', 'habits', 'trips']) if (Array.isArray(d[k])) b[k] = d[k].filter((x) => x && typeof x === 'object'); for (const k of ['savings', 'budget', 'countdown']) if (d[k] && typeof d[k] === 'object') b[k] = d[k]; if (d.reading && typeof d.reading === 'object') b.reading = d.reading; return b; };
  let mem = null;
  const data = () => (mem ??= read());
  const save = () => { const old = dayKey(now() - KEEP_DAYS * 864e5); for (const o of [mem.reading, ...mem.habits.map((h) => h.log ??= {})]) for (const k of Object.keys(o)) if (k < old) delete o[k]; return writeJson(file, mem, { backup: true }); };
  const edit = async (fn) => { data(); const r = fn(mem); await save(); return r; };
  const today = () => dayKey(now());
  const find = (list, q) => { const w = clean(q).toLowerCase(); return list.find((x) => same(x.title, q)) ?? list.find((x) => w.length > 2 && (x.title.toLowerCase().includes(w) || (x.unit && w.includes(x.unit.replace(/s$/, ''))))); };
  /** Days in a row up to today (today not done yet doesn't break it). */
  const streak = (log) => { let n = 0, t = now(); if (!log[dayKey(t)]) t -= 864e5; while (log[dayKey(t)]) { n++; t -= 864e5; } return n; };
  return {
    /** For "undo that": everything as it is now, and putting it back. */
    snapshot: () => JSON.stringify(data()), restore: (s) => edit((d) => { for (const k of Object.keys(d)) delete d[k]; Object.assign(d, { ...blank(), ...JSON.parse(s) }); return { ok: true }; }),
    addGoal: (title, target, unit = '') => edit((d) => {
      title = clean(title); target = Math.max(1, Math.min(1e9, Number(target) || 1));
      if (!title) return { ok: false, say: 'What is the goal?' };
      const old = d.goals.find((g) => same(g.title, title));
      if (old) { old.target = target; return { ok: true, say: `Your goal “${old.title}” is now ${old.done} of ${target}.` }; }
      if (d.goals.length >= MAX.goals) return { ok: false, say: `You have ${MAX.goals} goals, the most I keep. Remove one first.` };
      d.goals.push({ id: id(), title, target, unit: clean(unit, 20), done: 0, year: new Date(now()).getFullYear() });
      return { ok: true, say: `Added the goal “${title}”${target > 1 ? `: 0 of ${target}` : ''}.` };
    }),
    bump: (q, by = 1) => edit((d) => { const g = d.goals.find((x) => x.id === q) ?? find(d.goals, q); if (!g) return { ok: false, say: `I don't have a goal like “${clean(q, 40)}”.` }; g.done = Math.max(0, Math.round((g.done + by) * 100) / 100); return { ok: true, say: `${g.title}: ${g.done} of ${g.target}${g.done >= g.target ? '. That one is reached, well done' : ''}.` }; }),
    addHabit: (title) => edit((d) => { title = clean(title, 40); if (!title) return { ok: false, say: 'Which habit?' }; if (d.habits.some((h) => same(h.title, title))) return { ok: false, say: `“${title}” is already one of your habits.` }; if (d.habits.length >= MAX.habits) return { ok: false, say: `You have ${MAX.habits} habits, the most I keep.` }; d.habits.push({ id: id(), title, log: {} }); return { ok: true, say: `Added the habit “${title}”.` }; }),
    tick: (q, on = true) => edit((d) => { const h = d.habits.find((x) => x.id === q) ?? find(d.habits, q); if (!h) return { ok: false, say: `I don't have a habit like “${clean(q, 40)}”.` }; h.log ??= {}; if (on) h.log[today()] = 1; else delete h.log[today()]; const s = streak(h.log); return { ok: true, say: on ? `${h.title}: done today${s > 1 ? `, ${s} days in a row` : ''}.` : `${h.title}: not done today.` }; }),
    read: (minutes) => edit((d) => { const m = Math.round(minutes); if (!(m > 0 && m <= 1440)) return { ok: false, say: 'How many minutes?' }; d.reading[today()] = (d.reading[today()] ?? 0) + m; return { ok: true, say: `Logged ${m} minutes of reading. ${d.reading[today()]} today.` }; }),
    savings: (o) => edit((d) => { if (o.add != null) { if (!d.savings) return { ok: false, say: 'Set a savings goal first: “set my savings goal to 5000 for a laptop”.' }; d.savings.saved = Math.max(0, d.savings.saved + o.add); } else d.savings = { title: clean(o.title || 'Savings', 40), target: Math.max(1, o.target), saved: d.savings?.saved ?? 0 }; const s = d.savings; return { ok: true, say: `Savings for ${s.title}: ${s.saved.toLocaleString('en-US')} of ${s.target.toLocaleString('en-US')}.` }; }),
    budget: (amount, cur = null) => edit((d) => { d.budget = amount > 0 ? { amount: Math.min(1e9, Math.round(amount * 100) / 100), ...(cur ? { cur } : {}) } : null; return { ok: true, say: d.budget ? `Your monthly budget is ${sum(d.budget.amount, d.budget.cur)}. The Money screen shows what is left of it.` : 'Monthly budget removed.' }; }),
    countdown: (title, date) => edit((d) => { d.countdown = title ? { title: clean(title, 50), date } : null; return { ok: true, say: title ? `Counting down to ${clean(title, 50)}.` : 'Countdown removed.' }; }),
    addTrip: (place, from, to) => edit((d) => { if (d.trips.length >= MAX.trips) return { ok: false, say: 'That is a lot of trips; remove an old one first.' }; d.trips.push({ id: id(), place: clean(place, 50), from, to: Math.max(from, to ?? from) }); return { ok: true, say: `Added the trip to ${clean(place, 50)}.` }; }),
    remove: (q) => edit((d) => { for (const k of ['goals', 'habits', 'trips']) { const x = d[k].find((i) => i.id === q) ?? (k === 'trips' ? d.trips.find((i) => same(i.place, q)) : find(d[k], q)); if (x) { d[k] = d[k].filter((i) => i !== x); return { ok: true, say: `Removed “${x.title ?? x.place}”.` }; } } return { ok: false, say: `I don't have “${clean(q, 40)}”.` }; }),
    view: () => {
      const d = data(), day = today(), year = new Date(now()).getFullYear(), week = [...Array(7)].map((_, i) => dayKey(now() - (6 - i) * 864e5));
      const trips = d.trips.filter((t) => new Date(t.from).getFullYear() === year && t.from <= now());
      return {
        goals: d.goals.map(({ id: i, title, target, done, unit }) => ({ id: i, title, target, done, unit })),
        habits: d.habits.map((h) => ({ id: h.id, title: h.title, today: !!h.log?.[day], week: week.map((k) => !!h.log?.[k]), streak: streak(h.log ?? {}) })),
        reading: { today: d.reading[day] ?? 0, days: [...Array(30)].map((_, i) => { const k = dayKey(now() - (29 - i) * 864e5); return { day: k, v: d.reading[k] ?? 0 }; }), any: Object.keys(d.reading).length > 0 },
        savings: d.savings, budget: d.budget && d.budget.amount > 0 ? d.budget : null, countdown: d.countdown && d.countdown.date >= new Date(now()).setHours(0, 0, 0, 0) ? d.countdown : null,
        travel: { trips: trips.length, places: new Set(trips.map((t) => t.place.toLowerCase())).size, nights: trips.reduce((a, t) => a + Math.max(0, Math.round((Math.min(t.to, now()) - t.from) / 864e5)), 0), next: d.trips.filter((t) => t.from > now()).sort((a, b) => a.from - b.from)[0] ?? null },
      };
    },
  };
}

/** The whole utterance as a Goals command, or null. has(kind, q): is there a habit / goal by that name (so "mark it paid" stays a deadline). */
export function parseGoals(said, { has = () => false, now = Date.now() } = {}) {
  const s = String(said ?? '').trim();
  let m;
  if ((m = rx('(?:add|set|create|make|new)\\s+(?:me\\s+)?(?:a\\s+|another\\s+)?(?:new\\s+)?goal(?:\\s+to|\\s*:|\\s+of)?\\s+(.{3,80}?)(?:\\s+this\\s+year)?').exec(s)) && !/^(?:for|by)\b/i.test(m[1])) {
    const n = new RegExp(`\\b(\\d[\\d,]*)\\s+([a-z]+)`, 'i').exec(m[1]);
    return { kind: 'goal', title: m[1], target: n ? num(n[1]) : 1, unit: n ? n[2].toLowerCase() : '' };
  }
  if ((m = rx('(?:add|create|new|start)\\s+(?:a\\s+)?(?:new\\s+)?(?:daily\\s+)?habit(?:\\s+of|\\s+to|\\s*:)?\\s+(.{2,40}?)').exec(s))) return { kind: 'habit', title: m[1] };
  if ((m = rx(`(?:add|log|put)\\s+${N}\\s+(?:more\\s+)?(?:to|for|on|towards?)\\s+(?:my\\s+)?savings(?:\\s+goal)?`).exec(s))) return { kind: 'save', add: num(m[1]) };
  if ((m = rx(`(?:set\\s+)?(?:my\\s+)?savings\\s+goal\\s+(?:to|of|is)\\s+${N}\\s*(?:shekels?|dollars?|euros?|nis|ils|usd|eur)?(?:\\s+for\\s+(?:a\\s+|an\\s+|my\\s+)?(.{2,40}?))?`).exec(s))) return { kind: 'savings', target: num(m[1]), title: m[2] };
  if ((m = rx(`(?:set|make|change)?\\s*(?:my\\s+|a\\s+)?(?:monthly\\s+)?budget(?:\\s+for\\s+(?:the|each|every)\\s+month)?\\s+(?:to|of|is|at)\\s+([$€₪])?\\s*${N}\\s*(shekels?|dollars?|euros?|nis|ils|usd|eur|[$€₪])?(?:\\s+(?:a|per|each|every)\\s+month)?`).exec(s)) && /\b(?:set|make|change|monthly|month)\b/i.test(s)) return { kind: 'budget', amount: num(m[2]), cur: CUR[(m[1] ?? m[3] ?? '').toLowerCase()] ?? null };
  if (rx('(?:remove|delete|drop|clear)\\s+(?:my\\s+|the\\s+)?(?:monthly\\s+)?budget').test(s)) return { kind: 'budget', amount: 0 };
  if (rx("(?:how\\s+much\\s+(?:of\\s+)?(?:my\\s+)?(?:monthly\\s+)?budget\\s+(?:is|do\\s+i\\s+have)\\s+left|how(?:\\s+is|'s)\\s+my\\s+(?:monthly\\s+)?budget(?:\\s+doing)?|what(?:\\s+is|'s)\\s+(?:left\\s+(?:of|in)\\s+)?my\\s+(?:monthly\\s+)?budget|am\\s+i\\s+over\\s+(?:my\\s+)?budget)\\??").test(s)) return { kind: 'budgetAsk' };
  if ((m = rx(`(?:add|log)\\s+${N}\\s+(?:more\\s+)?(?:to|for|on|towards?)\\s+(?:my\\s+)?(?:goal\\s+)?(.{2,60}?)(?:\\s+goal)?`).exec(s)) && has('goal', m[2])) return { kind: 'bump', q: m[2], by: num(m[1]) };
  if ((m = rx(`i(?:'ve| have)?\\s+(?:just\\s+)?finished\\s+${N}\\s+([a-z]+)`).exec(s)) && has('goal', m[2])) return { kind: 'bump', q: m[2], by: num(m[1]) };
  if (rx('i(?:\'ve| have)?\\s+(?:just\\s+)?read(?:\\s+for)?\\s+half\\s+an\\s+hour(?:\\s+today)?').test(s)) return { kind: 'read', minutes: 30 };
  if ((m = rx(`(?:i(?:'ve| have)?\\s+(?:just\\s+)?read|log)(?:\\s+for)?\\s+${N}\\s+(minutes?|mins?|hours?)(?:\\s+of\\s+reading)?(?:\\s+today)?`).exec(s)) && (/\bread/i.test(s))) return { kind: 'read', minutes: num(m[1]) * (/^h/i.test(m[2]) ? 60 : 1) };
  if ((m = rx('(?:mark|check off|tick off|tick|check)\\s+(?:my\\s+|the\\s+)?(.{2,40}?)(?:\\s+habit)?(?:\\s+as)?(?:\\s+(?:done|off|complete))?(?:\\s+(?:for\\s+)?today)?').exec(s)) && has('habit', m[1])) return { kind: 'tick', q: m[1], on: true };
  if ((m = rx('(?:uncheck|untick|unmark)\\s+(?:my\\s+|the\\s+)?(.{2,40}?)(?:\\s+habit)?').exec(s)) && has('habit', m[1])) return { kind: 'tick', q: m[1], on: false };
  if ((m = rx('(?:start\\s+(?:a\\s+)?)?count(?:\\s*)down\\s+(?:to|for|until)\\s+(?:my\\s+|the\\s+)?(.{2,50}?)(?:\\s+on|\\s*,|\\s*:)\\s+(.{3,30}?)').exec(s))) { const date = parseDateText(m[2], now); return date ? { kind: 'countdown', title: m[1], date } : { kind: 'unclear', say: 'I didn’t get the date. Say it like “count down to my exam on March 3”.' }; }
  if ((m = rx('add\\s+(?:a\\s+|my\\s+)?trip\\s+to\\s+(.{2,50}?)\\s+(?:from|on)\\s+(.{3,25}?)(?:\\s+(?:to|until|till)\\s+(.{3,25}?))?').exec(s))) { const from = parseDateText(m[2], now), to = m[3] ? parseDateText(m[3], now) : from; return from ? { kind: 'trip', place: m[1], from, to: to ?? from } : { kind: 'unclear', say: 'I didn’t get the dates. Say it like “add a trip to Rome from May 3 to May 10”.' }; }
  if ((m = rx('(?:remove|delete|drop)\\s+(?:my\\s+|the\\s+)?(goal|habit|trip)\\s+(?:to\\s+)?(.{2,60}?)').exec(s))) return { kind: 'remove', q: m[2] };
  if (rx('(?:remove|delete|stop)\\s+(?:my\\s+|the\\s+)?countdown').test(s)) return { kind: 'countdown', title: null };
  if (rx("(?:how\\s+are\\s+my\\s+(?:goals|habits)(?:\\s+going|\\s+doing)?|what\\s+are\\s+my\\s+(?:goals|habits)|(?:show|read)\\s+me\\s+my\\s+goals\\s+out\\s+loud)\\??").test(s)) return { kind: 'list' };
  return null;
}

/** Runs a parsed command → what to say. */
export async function runGoals(store, c, { money = async () => null } = {}) {
  if (c.kind === 'budgetAsk') { const b = store.view().budget; return budgetLine(budgetView(b, b ? await money().catch(() => null) : null)); }
  const r = c.kind === 'goal' ? await store.addGoal(c.title, c.target, c.unit) : c.kind === 'bump' ? await store.bump(c.q, c.by) : c.kind === 'habit' ? await store.addHabit(c.title)
    : c.kind === 'tick' ? await store.tick(c.q, c.on) : c.kind === 'read' ? await store.read(c.minutes) : c.kind === 'save' ? await store.savings({ add: c.add }) : c.kind === 'savings' ? await store.savings({ target: c.target, title: c.title })
      : c.kind === 'budget' ? await store.budget(c.amount, c.cur) : c.kind === 'countdown' ? await store.countdown(c.title, c.date) : c.kind === 'trip' ? await store.addTrip(c.place, c.from, c.to) : c.kind === 'remove' ? await store.remove(c.q) : null;
  if (r) return r.say;
  if (c.kind === 'unclear') return c.say;
  const v = store.view();
  if (!v.goals.length && !v.habits.length) return 'You have no goals yet. Say “add a goal to read 12 books” or “add a habit: stretch”.';
  const g = v.goals.map((x) => `${x.title}, ${x.done} of ${x.target}`), left = v.habits.filter((h) => !h.today).map((h) => h.title);
  return [g.length ? `Goals: ${g.join('; ')}.` : '', v.habits.length ? (left.length ? `Habits left today: ${left.join(', ')}.` : 'All habits are done today.') : ''].filter(Boolean).join(' ');
}
