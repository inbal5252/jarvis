// The dashboard's data (the Glass theme's screens). One tile = { state, at, source, value, note }:
//   state 'ok' | 'stale' (older than its source should be) | 'not_connected' | 'error' | 'loading'. A broken or missing source shows one honest
//   line on its own tile and never a zero that looks real. Everything is read-only, kept in memory, read only while the dashboard is open, and
//   never logged or put in a prompt: the voice answers below come from this cache without a model.
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { isRun, KIND, KINDS } from './healthkinds.mjs';
import { moneyView } from './importdata.mjs';
import { channelSay, quotaSay } from './sources.mjs';
import { dayKey } from './usage.mjs';

export const AREAS = ['home', 'life', 'money', 'goals', 'calls', 'people', 'connect', 'recall', 'brain', 'prepared', 'command', 'studio'];
// Screens that can be opened. Money is out (Inbal, 24 Dec and 1 Jan): its data still feeds goals and summaries, but no screen shows it.
export const SCREENS = AREAS.filter((a) => a !== 'money');
const MIN = 60_000;
const NEEDS = { home: ['calendar', 'music', 'imports'], content: ['mail', 'files', 'notes', 'channel'], life: ['imports'], money: ['imports', 'receipts'], goals: [] };
const FRESH = { calendar: 5 * MIN, mail: 10 * MIN, music: 20_000, files: 2 * MIN, notes: 30_000, imports: MIN, channel: 30 * MIN, receipts: 60 * MIN };
// Asked only when Spotify is already open, so looking never starts it.
const MUSIC = ['if application "Spotify" is not running then return "closed"', 'tell application "Spotify"', 'if player state is stopped then return "stopped"', 'set s to "paused"', 'if player state is playing then set s to "playing"', 'return s & "|" & (name of current track) & "|" & (artist of current track)', 'end tell'];
export const spotifyNow = (exec = execFile) => new Promise((res) => exec('osascript', MUSIC.flatMap((l) => ['-e', l]), { timeout: 5000 }, (e, out) => {
  if (e) return res(null);
  const [s, track, artist] = String(out).trim().split('|');
  res({ state: s, ...(track ? { track: track.slice(0, 80), artist: String(artist ?? '').slice(0, 60) } : {}) });
}));

const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const round = (v, d = 0) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);
const FIRST = ['steps', 'sleep', 'distance', 'rhr', 'hrv', 'energy', ...KINDS.map((k) => k.key)].filter((k, i, a) => a.indexOf(k) === i).map((k) => KIND[k]); // the order on the Life screen
/** Health days + workouts → the Life screen: a year of each measure, its newest value and its 30-day average. Only measures that exist are listed. */
export function lifeView({ health, workouts } = {}, now = Date.now()) {
  const at = (i) => dayKey(now - i * 864e5), out = { metrics: [], source: [], at: null };
  if (health) {
    for (const { key, title, unit, d, how, group } of FIRST) {
      const series = [...Array(365)].map((_, i) => round(health.days[at(364 - i)]?.[key] ?? null, d)), i = series.findLastIndex((v) => v != null); // the last value is today's
      if (i < 0) continue;
      out.metrics.push({ key, title, unit, d, how: how === 'last' || how === 'mean' ? 'level' : 'total', group, series, last: series[i], day: at(364 - i), avg30: round(avg(series.slice(-30).filter((v) => v != null)), d) });
    }
    if (out.metrics.length) { out.source.push('Apple Health'); out.at = health.at; out.past = health.past === true; }
  }
  if (workouts) {
    const from7 = at(6), from30 = at(29), l = workouts.list, w7 = l.filter((w) => w.day >= from7), w30 = l.filter((w) => w.day >= from30);
    const runs = l.filter(isRun), r30 = runs.filter((w) => w.day >= from30), km = (xs) => round(xs.reduce((a, w) => a + (w.km ?? 0), 0), 1), short = ({ day, type, min, km: k, kcal }) => ({ day, type, min, ...(k ? { km: k } : {}), ...(kcal ? { kcal } : {}) });
    out.workouts = { week: w7.length, minutes: w7.reduce((a, w) => a + w.min, 0), month: w30.length, gym: w30.filter((w) => /strength|weight|gym|crossfit|functional/i.test(w.type)).length, recent: l.slice(0, 40).map(short), total: l.length,
      runs: runs.length ? { month: r30.length, km: km(r30), year: runs.length, yearKm: km(runs), last: short(runs[0]) } : null, source: workouts.source, at: workouts.at };
    for (const x of workouts.source.split(' and ')) if (!out.source.includes(x)) out.source.push(x);
    out.at = Math.max(out.at ?? 0, workouts.at ?? 0);
  }
  return out.metrics.length || out.workouts ? out : null;
}

export function createDashboard({ events, mail, music = spotifyNow, notes = async () => [], channel = async () => ({ state: 'none' }), receipts = null, imports, filesDir = null, filesOn = () => false, changed = () => {}, now = Date.now } = {}) {
  const tiles = new Map(), busy = new Set();
  const put = (k, t) => { tiles.set(k, { at: now(), ...t }); changed(); };
  const read = {
    async calendar() {
      const t = now(), r = await events(t, t + 3 * 864e5);
      if (r.state === 'none') return { state: 'not_connected' };
      if (r.state !== 'ok') return { state: 'error', note: 'Your calendar did not answer just now.' };
      return { state: 'ok', source: 'Google Calendar', value: r.events.filter((e) => e.end > t).sort((a, b) => a.start - b.start).slice(0, 3).map(({ title, start, end }) => ({ title: String(title).slice(0, 80), start, end })) };
    },
    async mail() {
      const r = await mail();
      if (r.state === 'none') return { state: 'not_connected' };
      if (r.state !== 'ok') return { state: 'error', note: 'Gmail did not answer just now.' };
      const who = {}; for (const m of r.messages) { const n = m.from.replace(/<[^>]*>/g, '').replace(/"/g, '').trim() || m.from; who[n] = (who[n] ?? 0) + 1; }
      return { state: 'ok', source: 'Gmail', value: { unread: r.messages.length, more: r.messages.length >= 25, senders: Object.entries(who).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name, n]) => ({ name: name.slice(0, 40), n })), latest: r.messages.slice(0, 3).map((m) => ({ from: (m.from.replace(/<[^>]*>/g, '').replace(/"/g, '').trim() || m.from).slice(0, 40), subject: m.subject.slice(0, 90) })) } };
    },
    async music() { const m = await music(); return m ? { state: 'ok', source: 'Spotify', value: m } : { state: 'not_connected' }; },
    async files() {
      if (!filesDir || !filesOn()) return { state: 'not_connected' };
      const names = (await fs.readdir(filesDir)).filter((n) => !n.startsWith('.')).slice(0, 2000);
      const all = (await Promise.all(names.map((n) => fs.stat(path.join(filesDir, n)).then((s) => ({ name: n, at: s.mtimeMs, dir: s.isDirectory() })).catch(() => null)))).filter(Boolean);
      return { state: 'ok', source: 'Downloads', value: all.sort((a, b) => b.at - a.at).slice(0, 3) };
    },
    async notes() { return { state: 'ok', source: 'Notes you told me', value: (await notes()).slice(0, 3).map((n) => ({ text: String(n.text).slice(0, 120), at: n.at })) }; },
    async channel() {
      const r = await channel();
      return r.state === 'ok' ? { state: 'ok', source: r.value.account ? `YouTube, ${r.value.account}` : 'YouTube', value: r.value } : r.state === 'none' ? { state: 'not_connected' } : r.state === 'quota' ? { state: 'error', note: quotaSay(now()) } : { state: 'error', note: 'YouTube did not answer just now.' };
    },
    // His PayPal receipts in Gmail (sources.mjs), only once he turned that on: null = off.
    async receipts() {
      const r = receipts ? await receipts() : null;
      return !r ? { state: 'not_connected' } : r.state === 'ok' ? { state: 'ok', value: r.list, mails: r.mails ?? 0 } : { state: r.state === 'none' ? 'not_connected' : 'error', note: 'Gmail did not answer just now.' };
    },
    async imports() {
      const r = await imports.scan();
      return { state: 'ok', life: lifeView(r, now()), money: r.money?.view ? { ...r.money.view, at: r.money.at } : null, list: r.money?.list ?? [], problems: r.problems.slice(0, 3) };
    },
  };
  const load = (k, force = false) => {
    const t = tiles.get(k);
    // "Not connected" and failures are asked again soon: a connection that came up a second later must not wait half an hour to show.
    const fresh = t?.state === 'not_connected' ? Math.min(FRESH[k], MIN) : t?.state === 'error' ? Math.min(FRESH[k], 5 * MIN) : FRESH[k];
    if (busy.has(k) || (!force && t && now() - t.at < fresh)) return null;
    busy.add(k);
    return read[k]().catch(() => ({ state: 'error', note: k === 'files' ? 'macOS did not let me read Downloads.' : 'That could not be read just now.' })).then((v) => {
      busy.delete(k);
      // A source that worked before and failed now keeps its last answer, marked old.
      const old = tiles.get(k);
      put(k, v.state === 'error' && old?.value ? { ...old, state: 'stale', at: old.at, note: v.note } : v);
    });
  };
  // The CSV is the full record; the receipts only add what came after its last day.
  function moneyNow() {
    const t = tiles.get('imports'), r = tiles.get('receipts'), csv = t?.money ?? null;
    if (!r?.value?.length) return csv ? { value: csv, at: csv.at, source: 'PayPal file' } : null;
    const more = r.value.filter((x) => !csv || x.day > csv.upTo), v = moneyView([...(csv ? t.list : []), ...more], { now: now() });
    return v && { value: { ...v, at: r.at, receipts: more.length > 0 }, at: r.at, source: csv ? 'PayPal file and your receipts in Gmail' : 'PayPal receipts in your Gmail' };
  }
  const tile = (k) => { const t = tiles.get(k); return t ? (t.state === 'ok' && k !== 'imports' && now() - t.at > FRESH[k] * 4 ? { ...t, state: 'stale' } : t) : { state: 'loading' }; };
  return {
    /** Starts whatever this screen needs and is out of date. Call while the dashboard is on screen. */
    want: (area, { force = false } = {}) => Promise.all((NEEDS[area] ?? []).map((k) => load(k, force)).filter(Boolean)),
    view(area) {
      if (area === 'home') return { calendar: tile('calendar'), music: tile('music'), vitals: tiles.get('imports')?.life ?? null };
      if (area === 'content') return { mail: tile('mail'), files: tile('files'), notes: tile('notes'), channel: tile('channel') };
      if (area === 'life' || area === 'money') {
        const t = tile('imports'), v = area === 'life' ? t.life && { value: t.life, at: t.life.at, source: t.life.source.join(' and ') } : moneyNow();
        const one = t.state === 'loading' && !v ? t : v ? { state: 'ok', ...v } : { state: t.state === 'error' ? 'error' : 'not_connected', note: t.note };
        return { [area]: one, problems: t.problems ?? [], ...(area === 'money' ? { receipts: receipts ? tile('receipts').state : null, receiptMails: tile('receipts').mails ?? 0 } : {}) };
      }
      return {};
    },
    async imported() { await Promise.all([load('imports'), receipts ? load('receipts') : null]); while (busy.has('imports') || busy.has('receipts')) await new Promise((r) => setTimeout(r, 50)); const t = tiles.get('imports'); return { life: t?.life ?? null, money: moneyNow()?.value ?? t?.money ?? null }; },
    /** The channel's own numbers, read now if they are old. */
    async channelNow() { await load('channel'); while (busy.has('channel')) await new Promise((r) => setTimeout(r, 50)); const t = tiles.get('channel'); return t?.state === 'error' && !t.value && t.note ? t.note : channelSay(t?.state === 'not_connected' ? { state: 'none' } : t); },
  };
}

// ---- by voice
const L = '^\\s*(?:(?:hey\\s+)?jarvis[,.]?\\s+)?(?:please\\s+)?(?:can you\\s+)?', E = '\\s*(?:please)?\\s*[.?!]?\\s*$';
const OPEN = new RegExp(`${L}(?:show|open|bring up|go to|pull up)(?:\\s+me)?\\s+(?:my\\s+|the\\s+)?(?:(home|life|money|goals?|calls|people|brain|command|studio|connect(?:ions?)?)\\s+(?:screen|page|dashboard|tab)|(dashboard)|(goals|habits))${E}`, 'i');
const CLOSE = new RegExp(`${L}(?:close|hide|dismiss)\\s+(?:my\\s+|the\\s+)?dashboard${E}`, 'i');
const SIZE = new RegExp(`${L}(?:(?:make|show|open)\\s+(?:me\\s+)?(?:my\\s+|the\\s+)?)?dashboard\\s+(?:in\\s+|as\\s+(?:a\\s+)?)?(full(?:\\s*-?\\s*(?:screen|size|window))?|big|panel|small)(?:\\s+mode)?${E}`, 'i');
const ASK = [
  ['sleep', new RegExp(`${L}how\\s+(?:well\\s+|much\\s+|long\\s+)?did\\s+i\\s+sleep(?:\\s+last\\s+night|\\s+this\\s+week)?${E}|${L}how\\s+(?:was|is)\\s+my\\s+sleep(?:\\s+last\\s+night|\\s+this\\s+week)?${E}`, 'i')],
  ['steps', new RegExp(`${L}how\\s+many\\s+steps\\s+(?:did|have)\\s+i\\s+(?:do|did|done|walk(?:ed)?|take|taken|get)?(?:\\s+(?:today|yesterday|this week))?${E}`, 'i')],
  ['rhr', new RegExp(`${L}what(?:'s| is)\\s+my\\s+resting\\s+heart\\s+rate${E}`, 'i')],
  ['hrv', new RegExp(`${L}what(?:'s| is)\\s+my\\s+(?:hrv|heart\\s+rate\\s+variability)${E}`, 'i')],
  ['workouts', new RegExp(`${L}how\\s+(?:many\\s+(?:workouts|times)|often)\\s+did\\s+i\\s+(?:do|work\\s*out|train|go\\s+to\\s+the\\s+gym)(?:\\s+this\\s+(?:week|month))?${E}`, 'i')],
  ['runs', new RegExp(`${L}how\\s+(?:much|far|often|many\\s+(?:times|km|kilomet(?:er|re)s|runs))\\s+(?:did|have)\\s+i\\s+(?:run|ran|do|done)(?:\\s+(?:this|last)\\s+(?:week|month))?${E}|${L}how\\s+(?:is|are|was)\\s+my\\s+run(?:s|ning)${E}`, 'i')],
  ['distance', new RegExp(`${L}how\\s+(?:far|many\\s+(?:km|kilomet(?:er|re)s))\\s+(?:did|have)\\s+i\\s+walk(?:ed)?(?:\\s+(?:today|yesterday))?${E}`, 'i')],
  ['spent', new RegExp(`${L}how\\s+much\\s+(?:money\\s+)?did\\s+i\\s+spend(?:\\s+(?:on|with|in|through)\\s+paypal)?(?:\\s+this\\s+month)?(?:\\s+(?:on|with|in|through)\\s+paypal)?${E}`, 'i')],
];
/** { kind: 'open', area } | { kind: 'close' } | { kind: 'size', full } | { kind: 'ask', what } | null, for a whole utterance. */
// Hand mode (panel/hand.js). Only whole sentences: "give me a hand" and "hands free" are something else.
const HANDS = new RegExp(`${L}(?:(turn off|switch off|stop|leave|exit|close|end|quit)|turn on|switch on|start|open|enter|use|show|activate|go to|go into|begin)\\s+(?:the\\s+|my\\s+)?(?:hand|gesture|hands)\\s*-?\\s*(?:mode|controls?|tracking)${E}|${L}(?:hand|gesture)\\s*-?\\s*(?:mode|controls?)(?:\\s+(on|off))?${E}|${L}(?:let me|i want to)\\s+(?:control|use)\\s+(?:you|this|jarvis)\\s+with\\s+my\\s+hands?${E}`, 'i');
const HANDS_MAC = new RegExp(`${L}(?:(?:let me |i want to )?(?:control|use|move|run)\\s+(?:my\\s+|the\\s+|this\\s+)?(?:mac|computer|laptop|mouse|cursor)\\s+(?:by|with|using)\\s+(?:my\\s+)?hands?|(?:(?:turn on|switch on|start|open)\\s+)?hand\\s+(?:mode|controls?)\\s+(?:on|for)\\s+(?:my\\s+|the\\s+)?(?:whole\\s+)?(?:mac|computer)|(?:(?:turn on|start)\\s+)?hand\\s+mouse)${E}`, 'i');
export function parseDashboard(said) {
  const s = String(said ?? '');
  let m;
  if (HANDS_MAC.test(s)) return { kind: 'hands', on: true, mac: true };
  if ((m = HANDS.exec(s))) return { kind: 'hands', on: !m[1] && !/^off$/i.test(m[2] ?? '') };
  if ((m = SIZE.exec(s))) return { kind: 'size', full: /^(?:full|big)/i.test(m[1]) };
  if (CLOSE.test(s)) return { kind: 'close' };
  if ((m = OPEN.exec(s))) return { kind: 'open', area: m[2] ? null : m[3] ? 'goals' : m[1].toLowerCase().replace(/^goal$/, 'goals').replace(/^connections?$/, 'connect') };
  for (const [what, re] of ASK) if (re.test(s)) return { kind: 'ask', what };
  return null;
}
const hm = (h) => { const m = Math.round(h * 60); return `${Math.floor(m / 60)} hours ${m % 60} minutes`; };
const dayWords = (day, now) => (day === dayKey(now) ? 'today' : day === dayKey(now - 864e5) ? 'yesterday' : `on ${new Date(`${day}T12:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}`);
export const money = (v, cur) => { try { return new Intl.NumberFormat('en-US', { style: 'currency', currency: cur, maximumFractionDigits: v % 1 ? 2 : 0 }).format(v); } catch { return `${v} ${cur}`; } };
/** The spoken answer from what was imported, always with how old it is. */
export function answerFrom({ life, money: m }, what, now = Date.now()) {
  if (what === 'spent') {
    if (!m) return 'I have no PayPal payments yet. On the Money screen, press the button that reads your PayPal receipts in Gmail, or add the CSV file from paypal.com.';
    const x = m.months.find((k) => k.month === m.month), name = new Date(`${m.month}-15T12:00`).toLocaleDateString('en-GB', { month: 'long' });
    return `In ${name} you paid ${money(x?.out ?? 0, m.currency)} through PayPal and received ${money(x?.in ?? 0, m.currency)}. That is PayPal only, up to ${dayWords(m.upTo, now)}.`;
  }
  const none = 'I have no health data yet. Say "connect Apple Health", or press the button on the Life screen.';
  if (what === 'workouts') return life?.workouts ? `${life.workouts.week} workout${life.workouts.week === 1 ? '' : 's'} in the last seven days, ${life.workouts.minutes} minutes, and ${life.workouts.month} in the last thirty. That is from ${life.workouts.source}, as of ${dayWords(dayKey(life.workouts.at), now)}.` : none;
  if (what === 'runs') { const r = life?.workouts?.runs; return r ? `You ran ${r.month === 1 ? 'once' : `${r.month} times`} in the last thirty days${r.km ? `, ${r.km} kilometres in all` : ''}. Your last run was ${dayWords(r.last.day, now)}: ${r.last.km ? `${r.last.km} kilometres in ` : ''}${r.last.min} minutes.` : life ? 'I have no runs of yours. On the Life screen, add your workouts.' : none; }
  const x = life?.metrics.find((k) => k.key === what);
  if (!x) return life ? `Your iPhone has sent me no ${KIND[what]?.title.toLowerCase() ?? what}.` : none;
  const v = what === 'sleep' ? `You slept ${hm(x.last)}` : what === 'steps' ? `You walked ${x.last.toLocaleString('en-US')} steps` : what === 'distance' ? `You walked and ran ${x.last} kilometres` : what === 'rhr' ? `Your resting heart rate was ${x.last}` : `Your heart rate variability was ${x.last} milliseconds`;
  const a = what === 'sleep' ? hm(x.avg30) : x.avg30?.toLocaleString('en-US');
  return `${v} ${dayWords(x.day, now)}, the newest day I have.${x.avg30 != null && x.avg30 !== x.last ? ` Your thirty-day average is ${a}.` : ''}`;
}
