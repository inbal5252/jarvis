// The Import folder (~/Roamies/Import): files he drops there become the Life and Money screens. Everything is read on this Mac and stays on it:
// nothing is sent anywhere, nothing is logged but counts, and only per-day totals are kept (never raw records, account numbers or balances).
//   export.zip / export.xml   Apple Health (iPhone: Health > profile picture > Export All Health Data)
//   health*.json              a day from an iPhone Shortcut: { "date": "2026-12-22", "steps": 8000, "sleep_hours": 7.2, "hrv": 55, "resting_hr": 58 } (or a list)
//   activities.csv            Strava (strava.com > Settings > My Account > Download or Delete Your Account > Request Your Archive)
//   any other .csv            PayPal (paypal.com > Activity > Download > CSV)
import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { dayBook, KIND, kindOf, KINDS, mergeWorkouts, sport, valueOf } from './healthkinds.mjs';
import { dayKey } from './usage.mjs';

const KEEP_DAYS = 400, MAX_CSV = 40 * 1024 * 1024;

// ---- CSV
export function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  const s = String(text ?? '').replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; } else cell += c;
  }
  if (cell || row.length) { row.push(cell.replace(/\r$/, '')); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}
/** "1,234.56", "1.234,56" and "-12,5" → a number, or NaN. */
export function amount(s) {
  let t = String(s ?? '').replace(/[^\d.,-]/g, '');
  if (!/\d/.test(t)) return NaN;
  const c = t.lastIndexOf(','), d = t.lastIndexOf('.');
  if (c > d) t = t.length - c - 1 === 3 && d < 0 && !/^-?0,/.test(t) ? t.replace(/,/g, '') : t.replace(/\./g, '').replace(',', '.');
  else t = t.replace(/,/g, '');
  return Number(t);
}

// ---- Apple Health
const attr = (line, name) => { const i = line.indexOf(` ${name}="`); if (i < 0) return ''; const a = i + name.length + 3; return line.slice(a, line.indexOf('"', a)); };
const when = (s) => Date.parse(String(s).replace(/^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) ([+-]\d\d)(\d\d)$/, '$1T$2$3:$4'));
export async function readHealthXml(lines, { now = Date.now() } = {}) {
  const from = dayKey(now - KEEP_DAYS * 864e5), book = dayBook(), workouts = []; let seen = 0, w = null;
  for await (const line of lines) {
    if (line.includes('<Workout ')) {
      const day = attr(line, 'startDate').slice(0, 10), min = Number(attr(line, 'duration')) * ({ s: 1 / 60, hr: 60 }[attr(line, 'durationUnit')] ?? 1); w = null;
      if (day >= from && min > 0) { w = { day, start: when(attr(line, 'startDate')) || null, type: sport(attr(line, 'workoutActivityType')), min: Math.round(min) }; amounts(w, attr(line, 'totalDistance'), attr(line, 'totalDistanceUnit'), attr(line, 'totalEnergyBurned'), attr(line, 'totalEnergyBurnedUnit')); workouts.push(w); }
      if (line.trimEnd().endsWith('/>')) w = null;
      continue;
    }
    if (w && line.includes('</Workout>')) { w = null; continue; }
    // Newer iPhones write a workout's distance and energy on lines of their own.
    if (w && line.includes('<WorkoutStatistics ')) { const t = attr(line, 'type'); if (/Distance/.test(t)) amounts(w, attr(line, 'sum'), attr(line, 'unit')); else if (/ActiveEnergy/.test(t)) amounts(w, '', '', attr(line, 'sum'), attr(line, 'unit')); continue; }
    if (!line.includes('<Record ')) continue;
    const k = kindOf(attr(line, 'type')); if (!k) continue;
    const start = attr(line, 'startDate'), end = attr(line, 'endDate'), src = attr(line, 'sourceName');
    if (k.how === 'sleep' || k.how === 'minutes') {
      if (k.how === 'sleep' && !/Asleep/.test(attr(line, 'value'))) continue; // in bed or awake is not sleep
      const day = end.slice(0, 10), ms = when(end) - when(start); // a night belongs to the morning it ends on
      if (day >= from && ms > 0 && ms < 864e5) { book.add(k, day, k.how === 'sleep' ? ms / 36e5 : ms / 6e4, src); seen++; }
    } else { const day = start.slice(0, 10), v = day >= from ? valueOf(k, attr(line, 'value'), attr(line, 'unit')) : NaN; if (v > 0) { book.add(k, day, v, src, when(start) || 0); seen++; } }
  }
  return { days: book.days(), workouts, seen };
}
/** Distance and energy of a workout, in km and kcal, when there are any. */
export function amounts(w, dist, dUnit, energy, eUnit) {
  const km = dist ? valueOf(KIND.distance, dist, dUnit || 'km') : NaN, kcal = energy ? valueOf(KIND.energy, energy, eUnit || 'kcal') : NaN;
  if (km > 0) w.km = Math.round(km * 100) / 100; if (kcal > 0) w.kcal = Math.round(kcal); return w;
}
/** One day or a list of days written by an iPhone Shortcut (healthlink.mjs), or a JSON file from the Health Auto Export app: { data: { metrics: [{ name, data: [{ date, qty }] }] } }. */
const EXPORTED = { step_count: ['steps', true], sleep_analysis: ['sleep', true], heart_rate_variability: ['hrv', false], resting_heart_rate: ['rhr', false] };
function fromExporter(metrics) {
  const by = {};
  for (const m of metrics) {
    const [k, sum] = EXPORTED[m?.name] ?? []; if (!k) continue;
    for (const x of Array.isArray(m.data) ? m.data : []) { const v = Number(x?.qty ?? x?.totalSleep ?? x?.asleep), d = String(x?.date ?? '').slice(0, 10); if (!(v > 0)) continue; const o = (by[d] ??= {}), c = (o[k] ??= [0, 0, sum]); c[0] += v; c[1]++; }
  }
  return Object.entries(by).map(([date, o]) => ({ date, ...Object.fromEntries(Object.entries(o).map(([k, [t, n, sum]]) => [k, Math.round((sum ? t : t / n) * 100) / 100])) }));
}
export function readHealthJson(text) {
  let j; try { j = JSON.parse(text); } catch { return null; }
  if (Array.isArray(j?.data?.metrics)) j = fromExporter(j.data.metrics);
  const days = {}, pos = (v) => (Number(v) > 0 ? Number(v) : undefined), workouts = (Array.isArray(j?.workouts) ? j.workouts : []).filter((w) => /^\d{4}-\d\d-\d\d$/.test(w?.day) && w.min > 0);
  for (const d of Array.isArray(j?.days) ? j.days : Array.isArray(j) ? j : [j]) {
    const day = String(d?.date ?? '').slice(0, 10);
    if (!/^\d{4}-\d\d-\d\d$/.test(day)) continue;
    const o = { ...Object.fromEntries(KINDS.map((k) => [k.key, pos(d[k.key])])), sleep: pos(d.sleep_hours ?? d.sleep), rhr: pos(d.resting_hr ?? d.rhr) };
    for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k];
    if (Object.keys(o).length) days[day] = { ...days[day], ...o };
  }
  return Object.keys(days).length || workouts.length ? { days, workouts } : null;
}

// ---- Strava
const stravaSport = (t) => ({ run: 'Running', ride: 'Cycling', walk: 'Walking', hike: 'Hiking', swim: 'Swimming', workout: 'Workout' })[String(t).trim().toLowerCase()] ?? sport(t);
export function readStrava(rows, { now = Date.now() } = {}) {
  const h = rows[0]?.map((x) => x.trim().toLowerCase()) ?? [], iD = h.indexOf('activity date'), iT = h.indexOf('activity type');
  if (iD < 0 || iT < 0) return null;
  const iM = h.indexOf('moving time'), iE = h.indexOf('elapsed time'), iK = h.indexOf('distance'), from = now - KEEP_DAYS * 864e5, out = [];
  for (const r of rows.slice(1)) {
    const t = Date.parse(`${r[iD]} UTC`), sec = amount(r[iM]) || amount(r[iE]); // Strava writes UTC with no zone
    if (Number.isFinite(t) && t >= from) out.push(amounts({ day: dayKey(t), start: t, type: stravaSport(r[iT]), min: Math.round((sec || 0) / 60) }, iK >= 0 ? amount(r[iK]) : '', 'km'));
  }
  return { workouts: out };
}

// ---- PayPal
const NOT_SPENDING = /currency conversion|bank deposit|withdraw|transfer to|transfer from|authori[sz]ation|hold|top.?up|add(?:ed)? funds|bank account|credit card deposit/i;
export function readPayPal(rows, { now = Date.now() } = {}) {
  const h = rows[0]?.map((x) => x.trim().toLowerCase()) ?? [], at = (n) => h.indexOf(n);
  const iD = at('date'), iN = at('name'), iT = at('type'), iS = at('status'), iC = at('currency'), iG = at('gross') >= 0 ? at('gross') : at('amount'), iX = at('transaction id'), twin = {};
  if (iD < 0 || iC < 0 || iG < 0) return null;
  const parts = rows.slice(1).map((r) => String(r[iD]).match(/^(\d{1,4})[/.-](\d{1,2})[/.-](\d{1,4})$/)?.slice(1).map(Number)).filter(Boolean);
  // Day first or month first: a number over 12 settles it; else the reading with no date in the future; else day first.
  const late = (dayFirst) => parts.some(([a, b, y]) => new Date(y, (dayFirst ? b : a) - 1, dayFirst ? a : b).getTime() > now + 864e5);
  const dmy = parts.some(([a]) => a > 12 && a < 32) ? true : parts.some(([, b]) => b > 12) ? false : !late(true) || late(false);
  const list = [];
  for (const r of rows.slice(1)) {
    const p = String(r[iD]).match(/^(\d{1,4})[/.-](\d{1,2})[/.-](\d{1,4})$/)?.slice(1).map(Number); if (!p) continue;
    const [y, m, d] = p[0] > 31 ? p : dmy ? [p[2], p[1], p[0]] : [p[2], p[0], p[1]];
    const v = amount(r[iG]); if (!Number.isFinite(v) || !v) continue;
    if (iS >= 0 && r[iS] && !/complet/i.test(r[iS])) continue;
    if (iT >= 0 && NOT_SPENDING.test(r[iT] ?? '')) continue;
    list.push({ day: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, name: String(r[iN] ?? '').trim().slice(0, 40) || 'PayPal payment', type: String(r[iT] ?? ''), cur: String(r[iC]).trim().toUpperCase().slice(0, 3), v });
    // Two files that overlap hold the same payment twice; two equal payments on one day are two payments.
    const x = list.at(-1), k = `${x.day}|${x.name}|${v}|${x.cur}`; x.n = iX >= 0 && r[iX] ? String(r[iX]).slice(-8) : (twin[k] = (twin[k] ?? 0) + 1);
  }
  return { list };
}
/** Payments → what the Money screen shows, in the currency he pays in most (the others are named, never added together). */
export function moneyView(list, { now = Date.now() } = {}) {
  const seen = new Set(), all = list.filter((x) => { const k = `${x.day}|${x.name}|${x.v}|${x.cur}|${x.n ?? ''}`; return !seen.has(k) && seen.add(k); }).sort((a, b) => (a.day < b.day ? 1 : -1));
  if (!all.length) return null;
  const count = {}; for (const x of all) count[x.cur] = (count[x.cur] ?? 0) + 1;
  const cur = Object.keys(count).sort((a, b) => count[b] - count[a])[0], mine = all.filter((x) => x.cur === cur), months = {};
  for (const x of mine) { const m = months[x.day.slice(0, 7)] ??= { out: 0, in: 0 }; if (x.v < 0) m.out -= x.v; else m.in += x.v; }
  const by = new Map(); for (const x of mine) if (x.v < 0) (by.get(x.name) ?? by.set(x.name, []).get(x.name)).push(x);
  // Repeating: marked as a subscription by PayPal, or the same payee in three different months for about the same amount; and still going.
  const recent = dayKey(now - 45 * 864e5), recurring = [...by].filter(([, xs]) => xs[0].day >= recent && (xs.some((x) => /subscription|preapproved|recurring|automatic/i.test(x.type)) || (new Set(xs.map((x) => x.day.slice(0, 7))).size >= 3 && xs.slice(0, 3).every((x) => Math.abs(x.v - xs[0].v) <= Math.abs(xs[0].v) * 0.15))))
    .map(([name, xs]) => ({ name, amount: -xs[0].v, last: xs[0].day })).sort((a, b) => b.amount - a.amount).slice(0, 6);
  const month = dayKey(now).slice(0, 7), latest = mine[0].day;
  return { currency: cur, others: Object.keys(count).filter((c) => c !== cur), month: months[month] ? month : latest.slice(0, 7), months: Object.entries(months).sort().slice(-12).map(([m, x]) => ({ month: m, out: Math.round(x.out * 100) / 100, in: Math.round(x.in * 100) / 100 })), recent: mine.slice(0, 5).map(({ day, name, v }) => ({ day, name, amount: v })), recurring, upTo: latest };
}

// ---- the folder. The 2 in each file's key is this reader's version: a file read by an older one is read again.
const README = `Drop files here and Jarvis shows them on the Life and Money screens. They are read on this Mac only.

Apple Health   iPhone: Health app > your picture > Export All Health Data > save export.zip here.
Strava         strava.com > Settings > My Account > Download or Delete Your Account > Request Your Archive, then put activities.csv here.
PayPal         paypal.com > Activity > Download > CSV, then put the file here.
A daily iPhone Shortcut can also save health-2026-12-22.json here: {"date":"2026-12-22","steps":8000,"sleep_hours":7.2,"hrv":55,"resting_hr":58}
`;
const zipLines = (file, inside, not = []) => {
  const p = spawn('unzip', ['-p', file, inside, ...(not.length ? ['-x', ...not] : [])], { stdio: ['ignore', 'pipe', 'ignore'] });
  p.on('error', () => {});
  return createInterface({ input: p.stdout, crlfDelay: Infinity });
};
/** The newest Health export that AirDrop left in Downloads, copied into the Import folder. → 'ok' | 'none' | 'no' (macOS doesn't let me look there). */
export async function takeExport({ from, dir }) {
  let names; try { names = await fs.readdir(from); } catch { return 'no'; }
  const list = []; for (const n of names.filter((x) => /\.zip$/i.test(x) && !x.startsWith('.'))) { const st = await fs.stat(path.join(from, n)).catch(() => null); if (st) list.push({ n, at: st.mtimeMs }); }
  for (const { n } of list.sort((a, b) => b.at - a.at).slice(0, 12)) {
    const inside = await new Promise((res) => { const p = spawn('unzip', ['-Z1', path.join(from, n)], { stdio: ['ignore', 'pipe', 'ignore'] }); let t = ''; p.on('error', () => res('')); p.stdout.on('data', (d) => { if (t.length < 2e6) t += d; }); p.on('close', () => res(t)); });
    if (!/_cda\.xml$/im.test(inside) && !/^apple_health_export\//m.test(inside)) continue;
    await fs.mkdir(dir, { recursive: true, mode: 0o700 }); await fs.copyFile(path.join(from, n), path.join(dir, 'export.zip')); return 'ok';
  }
  return 'none';
}
/** scan() → { health, workouts, money, problems, files }. Files already read (same size and date) come from the cache, so a big Health export is read once. */
export function createImports({ dir, cacheFile, readJson, writeJson, now = Date.now, log = () => {} } = {}) {
  let busy = null;
  async function one(file, name, size) {
    if (/\.zip$/i.test(name)) {
      const r = await readHealthXml(zipLines(file, '*.xml', ['*cda*', '*CDA*']), { now: now() }); // the file has another name on an iPhone that is not in English; the CDA one is a second copy
      if (r.seen || r.workouts.length) return { kind: 'health', ...r };
      let csv = ''; for await (const l of zipLines(file, '*activities.csv')) { csv += `${l}\n`; if (csv.length > MAX_CSV) break; } // Strava's whole archive
      const s = csv && readStrava(parseCsv(csv), { now: now() });
      return s ? { kind: 'strava', ...s } : { problem: 'is not an Apple Health export or a Strava archive' };
    }
    if (/\.xml$/i.test(name)) { const r = await readHealthXml(createInterface({ input: createReadStream(file), crlfDelay: Infinity }), { now: now() }); return r.seen || r.workouts.length ? { kind: 'health', ...r } : { problem: 'is not an Apple Health export' }; }
    if (size > MAX_CSV) return { problem: 'is too big' };
    const text = await fs.readFile(file, 'utf8');
    if (/\.json$/i.test(name)) { const r = readHealthJson(text); return r ? { kind: 'health', daily: true, ...r } : { problem: 'has no health days in it' }; }
    const rows = parseCsv(text), s = readStrava(rows, { now: now() }); if (s) return { kind: 'strava', ...s };
    const p = readPayPal(rows, { now: now() }); return p ? { kind: 'paypal', ...p } : { problem: 'has columns I do not know (I read PayPal and Strava files in English)' };
  }
  async function run() {
    await fs.mkdir(dir, { recursive: true, mode: 0o700 }).catch(() => {});
    await fs.writeFile(path.join(dir, 'READ ME.txt'), README, { flag: 'wx' }).catch(() => {});
    const cache = readJson(cacheFile) ?? {}, next = {}, problems = [];
    for (const name of (await fs.readdir(dir).catch(() => [])).filter((n) => /\.(zip|xml|json|csv)$/i.test(n) && !n.startsWith('.')).sort().slice(0, 500)) {
      const file = path.join(dir, name);
      try {
        const st = await fs.stat(file), key = `2:${st.size}:${Math.round(st.mtimeMs)}`;
        next[name] = cache[name]?.key === key ? cache[name] : { key, at: st.mtimeMs, ...(await one(file, name, st.size)) };
      } catch (e) { next[name] = null; problems.push(`${name} could not be read`); log('import_error', { kind: e?.code ?? e?.name ?? 'Error' }); }
      if (next[name]?.problem) problems.push(`${name} ${next[name].problem}`);
      if (!next[name]) delete next[name];
    }
    if (JSON.stringify(Object.entries(next).map(([n, v]) => [n, v.key])) !== JSON.stringify(Object.entries(cache).map(([n, v]) => [n, v?.key]))) await writeJson(cacheFile, next);
    const v = Object.values(next), of = (k) => v.filter((x) => x.kind === k), days = {}, at = (xs) => (xs.length ? Math.max(...xs.map((x) => x.at)) : null);
    // Older files first, so a newer export or a daily file wins for the same day.
    for (const f of of('health').sort((a, b) => a.at - b.at)) for (const [d, o] of Object.entries(f.days)) days[d] = { ...days[d], ...o };
    // Strava's own words win over Apple Health's copy of the same workout; what only one of them has stays.
    const strava = of('strava'), ws = [...strava, ...of('health')].filter((f) => f.workouts?.length), list = mergeWorkouts(ws.map((f) => f.workouts));
    log('import_scan', { files: v.length, days: Object.keys(days).length, workouts: list.length, problems: problems.length });
    return { health: Object.keys(days).length ? { days, at: at(of('health')), past: v.some((f) => f.kind === 'health' && !f.daily) } : null, workouts: list.length ? { list, at: at(ws), source: [strava.some((f) => f.workouts?.length) && 'Strava', of('health').some((f) => f.workouts?.length) && 'Apple Health'].filter(Boolean).join(' and ') } : null,
      money: of('paypal').length ? { view: moneyView(of('paypal').flatMap((f) => f.list), { now: now() }), list: of('paypal').flatMap((f) => f.list), at: at(of('paypal')) } : null, problems };
  }
  return { dir, scan: () => (busy ??= run().finally(() => { busy = null; })) };
}
