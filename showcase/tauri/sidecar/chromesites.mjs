// The sites he really uses, learned from his Chrome history, so a job on one of them goes to his own signed-in Chrome.
// Only host names leave the History file, only as a list in his Data folder. Nothing is sent anywhere, and no host is ever logged.
import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DAY = 864e5, KEEP = 90 * DAY, MIN_VISITS = 3, EPOCH_1601 = 11_644_473_600_000;
export const historyPath = (profile, home = os.homedir()) => path.join(home, 'Library', 'Application Support', 'Google', 'Chrome', profile, 'History');
/** Chrome's clock: microseconds since 1601 (too big for a plain number, hence BigInt). */
export const chromeTime = (ms) => BigInt(Math.round(ms + EPOCH_1601)) * 1000n;

/** Companies whose subdomains are different products: mail.google.com is not Google search. */
const SPLIT = /^(?:google\.(?:com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})|yahoo\.com|live\.com|office\.com|microsoft\.com|apple\.com)$/;
const SECOND = /^(?:co|com|org|net|gov|ac|edu|muni|k12)$/;
/** → the name a site is remembered by, or '' for what is not a public website. */
export function siteOf(url) {
  let u; try { u = new URL(url); } catch { return ''; }
  if (!/^https?:$/.test(u.protocol)) return '';
  const host = u.hostname.toLowerCase().replace(/\.$/, '').replace(/^(?:www\d?|m|mobile)\./, '');
  if (!host.includes('.') || /^[\d.]+$/.test(host) || host.startsWith('[') || /\.(?:local|localhost|internal|lan|home|test)$/.test(host) || host.endsWith('.ts.net')) return '';
  const p = host.split('.'), n = p.length > 2 && p.at(-1).length === 2 && SECOND.test(p.at(-2)) ? 3 : 2, base = p.slice(-n).join('.');
  return SPLIT.test(base) ? host : base;
}
export const splitSite = (site) => SPLIT.test(site);

/** The History file → host names with 3 or more visits in the last 90 days. Chrome keeps it locked, so a copy is read and deleted at once. */
export async function readSites(file, { now = Date.now(), tmp = os.tmpdir() } = {}) {
  const dir = mkdtempSync(path.join(tmp, 'jarvis-sites-')), copy = path.join(dir, 'h.db');
  try {
    copyFileSync(file, copy); for (const x of ['-wal', '-journal']) if (existsSync(`${file}${x}`)) copyFileSync(`${file}${x}`, `${copy}${x}`);
    const { DatabaseSync } = await import('node:sqlite'), db = new DatabaseSync(copy), seen = new Map();
    try { for (const r of db.prepare('SELECT url, visit_count AS n FROM urls WHERE last_visit_time >= ?').iterate(chromeTime(now - KEEP))) { const s = siteOf(r.url); if (s) seen.set(s, (seen.get(s) ?? 0) + Math.max(1, Number(r.n) || 0)); } } finally { db.close(); }
    return [...seen].filter(([, n]) => n >= MIN_VISITS).map(([s]) => s).sort();
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** load/save: a small file of his own. on: the switch in Settings. */
export function createChromeSites({ load = () => null, save = async () => {}, profile = () => null, on = () => true, log = () => {}, now = Date.now, home, tmp } = {}) {
  let busy = null;
  const stored = () => (on() ? load() ?? {} : {});
  async function read() {
    const dir = profile(); if (!dir) return;
    const file = historyPath(dir, home); if (!existsSync(file)) return;
    try { const hosts = await readSites(file, { now: now(), tmp }); if (!on()) return; await save({ at: now(), profile: dir, hosts }); log('chrome_sites', { ok: true, count: hosts.length }); }
    catch { log('chrome_sites', { ok: false }); } // the error's words could name a path or an address
  }
  return {
    has(host) { const h = String(host ?? '').toLowerCase().replace(/^(?:www|m)\./, ''); return !!h && (stored().hosts ?? []).some((s) => h === s || (!splitSite(s) && h.endsWith(`.${s}`))); },
    /** Once a day, or when the profile he uses has changed. */
    async refresh(force = false) {
      if (!on()) return Promise.resolve(); const v = load() ?? {};
      if (!force && v.at && now() - v.at < DAY && v.profile === profile()) return Promise.resolve();
      return (busy ??= read().finally(() => { busy = null; }));
    },
    clear: () => save({ at: 0, hosts: [] }),
  };
}
