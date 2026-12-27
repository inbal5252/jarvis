// Reasons to call him that are about his life or his business: he walks or sleeps clearly less than he usually does, a business task is late, the
// business goal is close and not reached, a bill or deadline is due by tomorrow. Decided by code from his own numbers, never by a model, and compared
// only with his own usual. Nothing here is medical advice, and nothing is said about weight or food. Each thing is told once (health: once a week).
import { clip } from './phrases.mjs';

const H = 36e5, DAY = 24 * H, WEEK = 7 * DAY, MAX_A_DAY = 2;
const avg = (l) => l.reduce((a, b) => a + b, 0) / l.length, some = (l) => l.filter((v) => Number.isFinite(v)), n = (v) => Math.round(v).toLocaleString('en-US');
const hm = (h) => { const m = Math.round(h * 60); return `${Math.floor(m / 60)} hours${m % 60 ? ` ${m % 60} minutes` : ''}`; };

/** series: one value a day, today last, null where there is none. Today is not over, so it never counts. */
export function healthNews(metrics = []) {
  const get = (k) => (metrics.find((m) => m.key === k)?.series ?? []).slice(0, -1), out = [];
  const steps = get('steps'), sNow = some(steps.slice(-7)), sWas = some(steps.slice(-29, -7));
  if (sNow.length >= 4 && Number.isFinite(steps.at(-1) ?? steps.at(-2) ?? NaN) && sWas.length >= 8 && avg(sNow) < avg(sWas) * 0.7) out.push({ id: 'health:steps', every: WEEK, title: 'You moved less this week', body: `About ${n(avg(sNow))} steps a day, and your usual is ${n(avg(sWas))}. A run or a walk today would help.`, line: `He moved less this week: about ${n(avg(sNow))} steps a day, and his usual is ${n(avg(sWas))}. Suggest a run or a walk today, kindly, in one sentence, and offer to put it in his calendar.` });
  const sleep = get('sleep'), zNow = some(sleep.slice(-3)), zWas = some(sleep.slice(-24, -3));
  if (zNow.length === 3 && zWas.length >= 8 && avg(zNow) < 7 && avg(zNow) < avg(zWas) * 0.85) out.push({ id: 'health:sleep', every: WEEK, title: 'You slept less than usual', body: `About ${hm(avg(zNow))} a night for three nights, and your usual is ${hm(avg(zWas))}. Try an earlier night tonight.`, line: `He slept about ${hm(avg(zNow))} a night for the last three nights, and his usual is ${hm(avg(zWas))}. Suggest an earlier night tonight, kindly, in one sentence.` });
  return out;
}
export function businessNews(biz, now = Date.now()) {
  const out = []; if (!biz?.any) return out;
  const late = (biz.tasks ?? []).filter((t) => t.due && t.due < now - DAY);
  for (const t of late.slice(0, 3)) out.push({ id: `biz:${t.id}`, title: 'A business task is late', body: `${clip(t.text, 100)}${t.who ? ` (${t.who})` : ''}`, line: `A task for his business is late: ${JSON.stringify(clip(t.text, 100))}${t.who ? `, for ${clip(t.who, 20)}` : ''}. Ask if it is done or needs a new date.` });
  const g = biz.target, have = g ? (biz.money ?? []).find((x) => (x.cur ?? null) === (g.cur ?? null))?.in ?? 0 : 0;
  if (g?.by && g.by > now && g.by - now < WEEK && have < g.sum) out.push({ id: `goal:${g.by}`, title: 'Your business goal is close', body: `${n(have)} of ${n(g.sum)} so far, and it ends within a week.`, line: `His business goal ends within a week: ${n(have)} of ${n(g.sum)} so far. Ask what he wants to do next for it.` });
  return out;
}
export const dueNews = (list = [], now = Date.now()) => list.filter((d) => d.due > now - DAY && d.due < now + 1.5 * DAY).slice(0, 3).map((d) => ({ id: `due:${clip(d.title, 40)}:${d.due}`, title: 'Due by tomorrow', body: clip(d.title, 100), line: `This is due by tomorrow: ${JSON.stringify(clip(d.title, 100))}. You will not pay or send anything yourself.` }));

/** gather() → { metrics, business, deadlines }; tell({ title, body, line }) */
export function createLifeCalls({ load, save, gather, tell, config = {}, now = Date.now, log = () => {} }) {
  let busy = false;
  async function check() {
    if (busy) return []; busy = true;
    try {
      const t = now(), d = load() ?? {}, told = Object.fromEntries(Object.entries(d.told ?? {}).filter(([, at]) => t - at < 120 * DAY)), today = new Date(t).toLocaleDateString('en-CA'), used = d.day === today ? d.n ?? 0 : 0;
      const g = await gather(), all = [...dueNews(g.deadlines, t), ...businessNews(g.business, t), ...healthNews(g.metrics)].filter((x) => !told[x.id] || (x.every && t - told[x.id] > x.every)).slice(0, Math.max(0, MAX_A_DAY - used));
      for (const x of all) told[x.id] = t;
      await save({ at: t, day: today, n: used + all.length, told }); log('life_calls', { found: all.map((x) => x.id.split(':')[0]) }); for (const x of all) tell(x); return all;
    } finally { busy = false; }
  }
  return { check, async tick() { const h = new Date(now()).getHours(); if (config.lifeCalls === false || h < 10 || h >= 21 || now() - (load()?.at ?? 0) < H) return; await check(); } };
}
