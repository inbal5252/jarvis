// What went wrong today, for the evening wrap-up: failed sends and jobs that gave up. A few short lines kept in his own data.
const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
/** He stopped it, or said no: his choice, not a failure. */
export const byHim = (why) => /\bstopped by (?:you|him|her|them)\b|^\s*(?:stopped|aborted|cancell?ed)\b|\b(?:you|he|she) (?:stopped|cancell?ed)\b|said no\b|did not say yes/i.test(String(why ?? ''));
export function createFailLog({ load, save, now = Date.now }) {
  const all = () => { const v = load(); return Array.isArray(v?.list) ? v.list : []; };
  return {
    note(what, why = '') { if (byHim(why)) return; void save({ list: [...all(), { at: now(), what: clip(what, 80), why: clip(why, 120) }].slice(-30) }); },
    today() { const d = new Date(now()); d.setHours(0, 0, 0, 0); return all().filter((f) => f.at >= d.getTime() && !byHim(f.why)); },
  };
}
