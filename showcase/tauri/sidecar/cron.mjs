// A 5-field cron expression ("minute hour day-of-month month day-of-week") in the machine's local time zone.
// The model passes the expression; nothing here reads free text. Day-of-week 0 or 7 is Sunday. As in classic cron, when
// BOTH day-of-month and day-of-week are restricted a day matches if EITHER does. A local time that does not exist (the
// hour skipped when clocks go forward) is simply not an occurrence that day; one that happens twice (clocks go back)
// is one occurrence, the first.

const FIELDS = [
  { name: 'minute', min: 0, max: 59 }, { name: 'hour', min: 0, max: 23 }, { name: 'day of month', min: 1, max: 31 },
  { name: 'month', min: 1, max: 12 }, { name: 'day of week', min: 0, max: 7 },
];
const bad = (why) => new Error(`Couldn't read that cron expression (${why}). Use 5 fields: minute hour day-of-month month day-of-week, like "0 9 * * 1-5".`);

function parseField(text, { name, min, max }) {
  const out = new Set();
  for (const part of text.split(',')) {
    const m = /^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/.exec(part);
    if (!m) throw bad(`"${part}" in ${name}`);
    const step = m[2] === undefined ? 1 : parseInt(m[2], 10);
    if (step < 1) throw bad(`step in ${name}`);
    let lo = min, hi = max;
    if (m[1] !== '*') {
      const [a, b] = m[1].split('-').map((n) => parseInt(n, 10));
      lo = a; hi = b ?? (m[2] === undefined ? a : max);
    }
    if (!(lo >= min && hi <= max && lo <= hi)) throw bad(`${name} out of range`);
    for (let v = lo; v <= hi; v += step) out.add(name === 'day of week' && v === 7 ? 0 : v);
  }
  return out;
}

export function parseCron(expr) {
  if (typeof expr !== 'string') throw bad('not text');
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) throw bad(`${parts.filter(Boolean).length} fields`);
  const [minutes, hours, dom, months, dow] = parts.map((p, i) => parseField(p, FIELDS[i]));
  return { minutes, hours, dom, months, dow, domAny: parts[2] === '*', dowAny: parts[4] === '*' };
}

const dayOk = (c, d) => {
  const a = c.dom.has(d.getDate()), b = c.dow.has(d.getDay());
  return c.domAny || c.dowAny ? (c.domAny ? true : a) && (c.dowAny ? true : b) : a || b;
};

/** The first matching minute strictly after `after` (ms), or null if none within about 8 years. */
export function nextCron(expr, after) {
  const c = typeof expr === 'string' ? parseCron(expr) : expr;
  let t = Math.floor(after / 60_000) * 60_000 + 60_000;
  for (let i = 0; i < 200_000; i++) {
    const d = new Date(t);
    if (!c.months.has(d.getMonth() + 1)) { t = new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime(); continue; }
    if (!dayOk(c, d)) { t = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime(); continue; }
    if (!c.hours.has(d.getHours())) { t += (60 - d.getMinutes()) * 60_000; continue; }
    if (!c.minutes.has(d.getMinutes())) { t += 60_000; continue; }
    const was = new Date(t - 3_600_000); // the same wall-clock time an hour ago: clocks went back, this is the repeat
    if (was.getDate() === d.getDate() && was.getHours() === d.getHours() && was.getMinutes() === d.getMinutes()) { t += 60_000; continue; }
    return t;
  }
  return null;
}

/** The smallest gap between the next 12 runs after `from` (ms); Infinity when there is fewer than two. */
export function minCronGapMs(expr, from) {
  const c = parseCron(expr);
  let prev = nextCron(c, from), gap = Infinity;
  for (let i = 0; i < 12 && prev != null; i++) {
    const n = nextCron(c, prev);
    if (n == null) break;
    gap = Math.min(gap, n - prev); prev = n;
  }
  return gap;
}
