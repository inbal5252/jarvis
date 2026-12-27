// Apple Health without files: Jarvis makes a personal Shortcut, "Jarvis Health", for his iPhone. It reads his health days and posts them to this Mac over
// his own private Tailscale address (mobile.mjs). A Mac app can't read Health itself: Apple keeps it on the iPhone, so the iPhone has to send it.
//  - The first time it sends the whole past year of each measure (healthkinds.mjs), after that only the last days.
//  - An iPhone stops a shortcut at the first measure it has nothing for, and everything after it is lost (his own did, on 23 December, after sleep). So the
//    shortcut first asks this Mac what to send, in what order; what it stopped at is left out the next time, and tried again two months later.
//  - The Shortcuts app can't read workouts at all. Sindre Sorhus's free app Actions can; those steps only run after he said that he has it.
//  - The key inside the shortcut can only add health days here. It can't read, ask or approve anything. Only its hash is kept; making the
//    shortcut again replaces it.
//  - Only per-day totals and his workouts are kept (Import/health-iphone.json, which importdata.mjs reads). No values are logged.
// Seen working on his iPhone: steps and sleep. UNVERIFIED there: the other names, which follow two published shortcuts that work on an iPhone.
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { dayBook, guess, KIND, KINDS, knows, mergeWorkouts, sport, valueOf } from './healthkinds.mjs';
import { amounts } from './importdata.mjs';
import { dayKey } from './usage.mjs';

export const SHORTCUT = 'Jarvis Health', HEALTH_PATH = '/api/health', MAX_HEALTH = 3 * 1024 * 1024;
const ASKED = KINDS.filter((k) => k.label), LOOK = 3; // LOOK: 1 and 2 sent four measures of the last 7 days
const hash = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

// ---- the shortcut file (an XML property list)
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const plist = (v) => (v === true ? '<true/>' : v === false ? '<false/>' : typeof v === 'number' ? `<integer>${v}</integer>` : typeof v === 'string' ? `<string>${esc(v)}</string>`
  : Array.isArray(v) ? `<array>${v.map(plist).join('')}</array>` : `<dict>${Object.entries(v).map(([k, x]) => `<key>${esc(k)}</key>${plist(x)}`).join('')}</dict>`);
export const uuid = () => crypto.randomUUID().toUpperCase();
const text = (string) => ({ Value: { string }, WFSerializationType: 'WFTextTokenString' });
const from = (name, id, extra) => ({ Type: 'ActionOutput', OutputName: name, OutputUUID: id, ...extra });
export const filled = (name, id, extra) => ({ Value: { string: '\uFFFC', attachmentsByRange: { '{0, 1}': from(name, id, extra) } }, WFSerializationType: 'WFTextTokenString' });
export const fields = (o) => ({ Value: { WFDictionaryFieldValueItems: Object.entries(o).map(([k, v]) => ({ WFItemType: 0, WFKey: text(k), WFValue: typeof v === 'string' ? text(v) : v })) }, WFSerializationType: 'WFDictionaryFieldValue' });
export const action = (id, params) => ({ WFWorkflowActionIdentifier: `is.workflow.actions.${id}`, WFWorkflowActionParameters: params });
export const attach = (name, id) => ({ Value: from(name, id), WFSerializationType: 'WFTextTokenAttachment' });
/** The whole shortcut file around its steps (also used by hey.mjs). */
export const sealShortcut = (name, actions, color = 4282601983) => `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">${plist({
    WFWorkflowName: name, WFWorkflowActions: actions, WFWorkflowClientVersion: '2700.0.4', WFWorkflowMinimumClientVersion: 900, WFWorkflowMinimumClientVersionString: '900', WFWorkflowHasOutputFallback: false, WFWorkflowHasShortcutInputVariables: false,
    WFWorkflowIcon: { WFWorkflowIconGlyphNumber: 59446, WFWorkflowIconStartColor: color }, WFWorkflowImportQuestions: [], WFWorkflowInputContentItemClasses: [], WFWorkflowOutputContentItemClasses: [], WFWorkflowTypes: [] })}</plist>\n`;
const PLAIN = { Aggrandizements: [{ Type: 'WFDateFormatVariableAggrandizement', WFDateFormatStyle: 'Custom', WFDateFormat: 'yyyy-MM-dd HH:mm:ss', DateFormat: 'yyyy-MM-dd HH:mm:ss' }] };
const FIND_WORKOUT = { TeamIdentifier: 'YG56YK5RN5', BundleIdentifier: 'com.sindresorhus.Actions', Name: 'Actions', AppIntentIdentifier: 'WorkoutAppEntity', ActionRequiresAppInstallation: true };
const ROW = ['startDate', 'endDate', 'workoutType', 'sourceName', 'activeCalories', 'totalDistance'];
/** One tag per measure and stretch of time: "[steps:year]" the whole past, "[steps:new]" the last days. The shortcut does the parts whose tag the Mac answered with. */
const tag = (key, span) => `[${key}:${span}]`, DAYS = { year: 365, new: 10 };
export function buildShortcut({ url, key }) {
  const actions = [], send = (values) => { const id = uuid(); actions.push(action('downloadurl', { UUID: id, WFURL: text(`${url.replace(/\/$/, '')}${HEALTH_PATH}`), WFHTTPMethod: 'POST', ShowHeaders: true, WFHTTPBodyType: 'JSON', WFHTTPHeaders: fields({ Authorization: `Bearer ${key}` }), WFJSONValues: fields(values) })); return id; };
  const plan = uuid(); actions.push(action('gettext', { UUID: plan, WFTextActionText: filled('Contents of URL', send({ do: 'plan' })) }));
  const when = (t, steps) => { const group = uuid(); actions.push(action('conditional', { UUID: uuid(), GroupingIdentifier: group, WFControlFlowMode: 0, WFCondition: 99, WFConditionalActionString: t, WFInput: { Type: 'Variable', Variable: attach('Text', plan) } })); steps(); actions.push(action('conditional', { UUID: uuid(), GroupingIdentifier: group, WFControlFlowMode: 2 })); };
  const row = (Property, Operator, Values) => ({ Bounded: true, Operator, Property, Removable: false, Values });
  const samples = (k, span) => {
    const found = uuid();
    actions.push(action('filter.health.quantity', { UUID: found, WFContentItemFilter: { WFSerializationType: 'WFContentPredicateTableTemplate', Value: { WFActionParameterFilterPrefix: 1, WFContentPredicateBoundedDate: false, WFActionParameterFilterTemplates: [
      row('Type', 4, { Enumeration: { Value: k.label, WFSerializationType: 'WFStringSubstitutableState' } }), row('Start Date', 1001, { Number: String(DAYS[span]), Unit: 16 })] } },
      // One total a day where the iPhone can add it up; else the newest samples, few enough to be allowed through in one go.
      ...(k.grouped ? { WFHKSampleFilteringGroupBy: 'Day', WFHKSampleFilteringFillMissing: false } : { WFContentItemSortProperty: 'Start Date', WFContentItemSortOrder: 'Latest First', WFContentItemLimitEnabled: true, WFContentItemLimitNumber: 2000 }) }));
    const get = (prop) => { const id = uuid(); actions.push(action('properties.health.quantity', { UUID: id, WFContentItemPropertyName: prop, WFInput: { Value: from('Health Samples', found), WFSerializationType: 'WFTextTokenAttachment' } })); return filled(prop, id, prop.endsWith('Date') ? PLAIN : {}); };
    send({ kind: k.key, span, start: get('Start Date'), ...(k.how === 'sleep' ? { end: get('End Date'), source: get('Source') } : { unit: get('Unit'), ...(k.how === 'sum' && !k.grouped ? { source: get('Source') } : {}) }), value: get('Value') });
  };
  const workouts = (span) => {
    const found = uuid(), group = uuid(), line = uuid(), end = uuid(), all = uuid(), ranges = {};
    const string = ROW.map((name, i) => { ranges[`{${i * 2}, 1}`] = { Type: 'Variable', VariableName: 'Repeat Item', Aggrandizements: [{ Type: 'WFPropertyVariableAggrandizement', PropertyName: name, PropertyUserInfo: { WFLinkEntityContentPropertyUserInfoPropertyIdentifier: name } }, ...(name.endsWith('Date') ? PLAIN.Aggrandizements : [])] }; return '\uFFFC'; }).join('\t');
    actions.push({ WFWorkflowActionIdentifier: `${FIND_WORKOUT.BundleIdentifier}.${FIND_WORKOUT.AppIntentIdentifier}`, WFWorkflowActionParameters: { UUID: found, AppIntentDescriptor: FIND_WORKOUT, WFContentItemInputParameter: 'Library', WFContentItemFilter: { WFSerializationType: 'WFContentPredicateTableTemplate', Value: { WFActionParameterFilterPrefix: 1, WFActionParameterFilterTemplates: [], WFContentPredicateBoundedDate: false } }, WFContentItemLimitEnabled: true, WFContentItemLimitNumber: span === 'year' ? 400 : 20 } },
      action('repeat.each', { UUID: uuid(), GroupingIdentifier: group, WFControlFlowMode: 0, WFInput: attach('Workouts', found) }), action('gettext', { UUID: line, WFTextActionText: { Value: { string, attachmentsByRange: ranges }, WFSerializationType: 'WFTextTokenString' } }), action('repeat.each', { UUID: end, GroupingIdentifier: group, WFControlFlowMode: 2 }),
      action('text.combine', { UUID: all, WFTextSeparator: 'New Lines', text: attach('Repeat Results', end) }));
    send({ kind: 'workouts', span, rows: filled('Combined Text', all) });
  };
  const sure = 5; // the first five are what an iPhone has by itself; workouts come right after them, before what needs a watch
  const parts = [...ASKED.slice(0, sure).map((k) => [k.key, (span) => samples(k, span)]), ['workouts', workouts], ...ASKED.slice(sure).map((k) => [k.key, (span) => samples(k, span)])];
  for (const [name, run] of parts) for (const span of ['year', 'new']) when(tag(name, span), () => run(span));
  actions.push(action('notification', { UUID: uuid(), WFNotificationActionTitle: 'Jarvis', WFNotificationActionBody: filled('Contents of URL', send({ do: 'done' })), WFNotificationActionSound: false }));
  return sealShortcut(SHORTCUT, actions);
}
/** The order in which the shortcut does its parts. */
export const ORDER = [...ASKED.slice(0, 5).map((k) => k.key), 'workouts', ...ASKED.slice(5).map((k) => k.key)];

// ---- what the iPhone sends
const lines = (s) => { if (Array.isArray(s)) return s.map((x) => String(x ?? '').trim()); const t = String(s ?? '').replace(/\r/g, ''); return t.trim() ? t.replace(/\n+$/, '').split('\n').map((x) => x.trim()) : []; };
function when(s) {
  const m = /^(\d{4})-(\d\d)-(\d\d)[T ](\d\d):(\d\d)(?::(\d\d))?/.exec(s);
  return m ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0)).getTime() : Date.parse(String(s).replace(/\u202f/g, ' ').replace(/,? at /, ' '));
}
const NOT_SLEEP = /in ?bed|awake|במיטה|ער(?:ה|ים)?$/i, num = (s) => { const m = /-?\d[\d.,]*/.exec(s); if (!m) return NaN; const t = m[0]; return Number(/,\d{3}(?:\D|$)/.test(t) ? t.replace(/,/g, '') : t.replace(',', '.')); };
/** One measure as the shortcut sends it (lists, one line per sample) → { days, read, sent }: day totals, the fullest single source of each day. */
export function readSamples({ kind, start, end, value, unit, source } = {}) {
  const k = KIND[kind]; if (!k) return null; // the Jarvis Health app sends kinds the Shortcuts app has no name for (cycling, swimming…)
  const s = lines(start), e = lines(end), v = lines(value), u = lines(unit), src = lines(source), book = dayBook(); let read = 0;
  const unitOf = (i) => (u.length === s.length ? u[i] : u[0]) || String(v[i] ?? '').replace(/^[^\p{L}%]*/u, ''), odd = k.how !== 'sleep' && s.length > 0 && !knows(k, unitOf(0)), f = odd ? guess(k, v.map(num)) : 1;
  for (let i = 0; i < Math.min(s.length, 100_000); i++) {
    const a = when(s[i]), b = when(e[i] ?? s[i]); if (!Number.isFinite(a)) continue;
    const who = src.length === s.length ? src[i] : '';
    if (k.how === 'sleep') { if (!Number.isFinite(b) || b <= a || b - a > 864e5 || NOT_SLEEP.test(v[i] ?? '')) continue; book.add(k, dayKey(b), (b - a) / 36e5, who); } else { const n = odd && !knows(k, unitOf(i)) ? valueOf(k, num(v[i] ?? '') * f, '') : valueOf(k, num(v[i] ?? ''), unitOf(i)); if (!Number.isFinite(n) || (k.how !== 'sum' && !(n > 0))) continue; book.add(k, dayKey(a), n, who, a); }
    read++;
  }
  const days = {}; for (const [d, o] of Object.entries(book.days())) days[d] = o[k.key];
  return { days, read, sent: s.length, ...(read < s.length / 2 && k.how !== 'sleep' ? { odd: { unit: String(unitOf(0)).slice(0, 12), date: /^\d{4}-\d\d-\d\d /.test(s[0] ?? ''), number: Number.isFinite(num(v[0] ?? '')) } } : {}) };
}
// "5,2 km", "312 kcal" or a plain number. A workout can't cover more than 2 km or burn more than 50 kcal a minute: what is over that was written in the smaller unit.
const part = (t, w, units, most) => { const m = /(\d[\d.,]*)\s*([^\W\d_]*)/.exec(String(t ?? '')); if (!m) return null; let n = num(m[1]) * (units[m[2].toLowerCase()] ?? 1); if (n > most * (w.min + 1)) n /= 1000; return n > 0 && n <= most * (w.min + 1) ? n : null; };
/** Workouts from the Actions app: start, end, kind, source, energy and distance on one line, with tabs between. */
export function readRows(rows) {
  const out = [];
  for (const line of lines(rows).slice(0, 2000)) {
    const c = line.split('\t'), a = when(c[0] ?? ''), b = when(c[1] ?? ''); if (!Number.isFinite(a) || !(b > a) || b - a > 864e5) continue;
    const w = { day: dayKey(a), start: a, type: sport(c[2]), min: Math.max(1, Math.round((b - a) / 6e4)) };
    out.push(amounts(w, part(c[5], w, { km: 1, m: 0.001, mi: 1.609344, mile: 1.609344, miles: 1.609344 }, 2), 'km', part(c[4], w, { kcal: 1, cal: 1, kj: 1 / 4.184 }, 50), 'kcal'));
  }
  return out;
}

const FIELD = { sleep: 'sleep_hours', rhr: 'resting_hr' }; // the names the file has had from the start
const AGAIN = 60 * 864e5, QUIET = 3 * 60_000, KEEP = 400;
/** createHealthLink({ dir, getConfig, setConfig, readJson, writeJson, address, has, tell, run, now, log, changed }): settings healthKey (a hash), healthAt, healthMadeAt, healthLook,
 *  healthPast (the measures whose year is here), healthNone ({ measure: do not ask before }), healthRun ({ at, asked, got } of the last run), healthActions (he has the Actions app).
 *  has(): the measures his own export holds, or null without one. tell(text): one line for him. */
export function createHealthLink({ dir, secrets = null, getConfig, setConfig, readJson, writeJson, address, run = (cmd, args) => new Promise((res) => execFile(cmd, args, { timeout: 60_000 }, (e, out, err) => res({ ok: !e, all: `${out ?? ''}${err ?? ''}` }))), now = Date.now, log = () => {}, changed = () => {}, has = () => null, tell = () => {} }) {
  const file = path.join(dir, 'health-iphone.json'), out = path.join(dir, `${SHORTCUT}.shortcut`), cfg = () => getConfig() ?? {}, saved = async () => String((await Promise.resolve(secrets?.get('health-key')).catch(() => '')) ?? '');
  let queue = Promise.resolve(), quiet = null;
  const words = (keys) => { const l = keys.map((k) => (KIND[k]?.title ?? 'Workouts').toLowerCase()); return l.length ? l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0] : 'nothing new'; };
  // The first measure of the last run that never came: there the iPhone stopped. Nothing at all came: a locked iPhone or no connection, which says nothing about a measure.
  const stuckAt = () => { const r = cfg().healthRun; if (!r || r.over || !(r.seen ?? []).length || now() - r.at < QUIET) return null; return r.asked.find((k) => !r.seen.includes(k)) ?? null; };
  /** Leaves out what the last run stopped at; with a first measure that needs a watch, all of those. What did come before gets a second chance. */
  function stopped() {
    const r = cfg().healthRun, k = r && !r.over && (r.seen ?? []).length ? r.asked.find((x) => !r.seen.includes(x)) : null; if (!k) return;
    const past = cfg().healthPast ?? [], until = now() + AGAIN, twice = cfg().healthOnce === k; if (past.includes(k) && !twice) return setConfig({ healthOnce: k });
    const out = KIND[k]?.watch && !past.some((x) => KIND[x]?.watch) ? ORDER.filter((x) => KIND[x]?.watch) : [k];
    setConfig({ healthOnce: null, healthNone: { ...cfg().healthNone, ...Object.fromEntries(out.map((x) => [x, until])) } }); log('health_link', { event: 'left_out', kinds: out });
  }
  // The iPhone can't say that it stopped, so the Mac does, once nothing more has come for three minutes.
  function wait() { clearTimeout(quiet); quiet = setTimeout(() => { const k = stuckAt(); changed(); if (k) { log('health_link', { event: 'stopped', kind: k }); if (!(cfg().healthPast ?? []).includes(k) && !(cfg().healthNone ?? {})[k]) tell(k === 'workouts' ? 'Your iPhone could not read your workouts. Open the app Actions once, then run Jarvis Health again.' : `Your iPhone has no ${(KIND[k]?.title ?? k).toLowerCase()} for me, and stopped there. Run Jarvis Health once more: I skip that one now.`); } }, QUIET + 1000); quiet.unref?.(); }
  return {
    file, shortcut: out,
    /** The link that sets up the Jarvis Health iPhone app, or null before the phone app and the key exist. It holds the key: never shown as words, never logged. */
    async appLink() { const url = address(), key = await saved(); return url && key && cfg().healthKey ? `jarvishealth://setup?url=${encodeURIComponent(url.replace(/\/$/, ''))}&key=${encodeURIComponent(key)}` : null; },
    /** Writes, signs and opens the shortcut. → { ok, say } */
    async make({ open = true } = {}) {
      const url = address(); if (!url) return { ok: false, say: 'The Jarvis phone app comes first: your iPhone sends its health days over the same private connection.' };
      // The same key every time: a copy of the shortcut that is already on the iPhone keeps working when he makes it again. A new one only after "turn off".
      const key = /^[A-Za-z0-9_-]{20,80}$/.test(await saved()) ? await saved() : crypto.randomBytes(24).toString('base64url'), tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'jarvis-health-')), raw = path.join(tmp, `${SHORTCUT}.shortcut`);
      try {
        await fs.mkdir(dir, { recursive: true }); await fs.writeFile(raw, buildShortcut({ url, key }), { mode: 0o600 });
        const sign = (mode) => run('/usr/bin/shortcuts', ['sign', '--mode', mode, '--input', raw, '--output', out]);
        let r = await sign('people-who-know-me');
        if (!r.ok) { await run('/usr/bin/plutil', ['-convert', 'binary1', raw]); r = await sign('people-who-know-me'); if (!r.ok) r = await sign('anyone'); }
        if (!r.ok) { log('health_link', { event: 'sign_failed' }); return { ok: false, say: 'macOS did not sign the shortcut. Check that you are signed in to iCloud on this Mac and online, then try again.' }; }
        await secrets?.set('health-key', key); setConfig({ healthKey: hash(key), healthMadeAt: now(), healthAt: null, healthLook: LOOK, healthPast: [], healthNone: {}, healthRun: null }); log('health_link', { event: 'made' }); changed();
        if (open) await run('/usr/bin/open', [out]);
        return { ok: true, say: 'Your shortcut is open on this Mac. Press Add Shortcut, then run it once on your iPhone.' };
      } finally { await fs.rm(tmp, { recursive: true, force: true }).catch(() => {}); }
    },
    allowed(header) { const k = /^Bearer ([A-Za-z0-9_-]{20,80})$/.exec(String(header ?? ''))?.[1], h = cfg().healthKey; return !!k && !!h && crypto.timingSafeEqual(Buffer.from(hash(k)), Buffer.from(String(h).padEnd(64).slice(0, 64))); },
    /** What the shortcut should send now, as tags. What the last run stopped at is left out for two months. */
    plan() {
      stopped(); const t = now(), none = cfg().healthNone ?? {}, own = has();
      // Sent once but not readable then (walking distance, 23 December): nothing of it is here, so its year is asked for again.
      const kept = readJson(file), rows = Array.isArray(kept) ? kept : kept?.days ?? [], past = (cfg().healthPast ?? []).filter((k) => !KIND[k] || KIND[k].how === 'sleep' || KIND[k].watch || rows.some((d) => d[FIELD[k] ?? k] != null)); if (past.length !== (cfg().healthPast ?? []).length) setConfig({ healthPast: past });
      const kinds = ORDER.filter((k) => (k === 'workouts' ? cfg().healthActions === true : !own || !KIND[k].watch || own.includes(k)) && !(none[k] > t));
      setConfig({ healthRun: { at: t, asked: kinds, got: [], over: false } }); log('health_link', { event: 'plan', kinds: kinds.length, past: kinds.filter((k) => !past.includes(k)).length }); wait();
      return kinds.map((k) => tag(k, past.includes(k) ? 'new' : 'year')).join(' ');
    },
    /** One POST from the shortcut → { ok, say }: say is what the iPhone shows, or its next instructions. */
    receive(body) {
      if (body?.do === 'plan') return Promise.resolve({ ok: true, say: this.plan() });
      if (body?.do === 'done') { const run = cfg().healthRun; clearTimeout(quiet); if (run) setConfig({ healthRun: { ...run, over: true } }); log('health_link', { event: 'done', got: run?.got.length ?? 0 }); changed(); return Promise.resolve({ ok: true, say: `Your health data is on your Mac: ${words(run?.got ?? [])}.` }); }
      const kind = body?.kind, workouts = kind === 'workouts' ? readRows(body.rows) : null, r = workouts ? { days: {}, read: workouts.length, sent: lines(body.rows).length } : readSamples(body);
      if (!r) return Promise.resolve({ ok: false, say: 'That is not from the Jarvis Health shortcut.' });
      const n = Object.keys(r.days).length + (workouts?.length ?? 0), label = (KIND[kind]?.title ?? 'Workouts').toLowerCase();
      const job = queue.then(async () => {
        if (n) {
          const had = readJson(file), was = Array.isArray(had) ? { days: had, workouts: [] } : { days: had?.days ?? [], workouts: had?.workouts ?? [] }, days = new Map(was.days.map((d) => [d.date, d])), name = FIELD[kind] ?? kind, fresh = dayKey(now() - 864e5), adds = ['sum', 'sleep'].includes(KIND[kind]?.how);
          // The oldest day of each stretch is only half in it: a total never gets smaller, except today's and yesterday's.
          for (const [date, v] of Object.entries(r.days)) { const o = days.get(date) ?? {}; days.set(date, { ...o, date, [name]: adds && date < fresh ? Math.max(v, o[name] ?? 0) : v }); }
          const oldest = dayKey(now() - KEEP * 864e5);
          await fs.mkdir(dir, { recursive: true }); await writeJson(file, { days: [...days.values()].filter((d) => d.date >= oldest).sort((a, b) => (a.date < b.date ? -1 : 1)), workouts: mergeWorkouts([workouts ?? [], was.workouts]).filter((w) => w.day >= oldest) });
        }
        const run = cfg().healthRun, past = cfg().healthPast ?? [];
        setConfig({ healthAt: now(), ...(run && !run.got.includes(kind) ? { healthRun: { ...run, at: now(), got: [...run.got, ...(n ? [kind] : [])], seen: [...new Set([...(run.seen ?? []), kind])] } } : {}), ...(body.span === 'year' && !past.includes(kind) && (n || !r.sent) ? { healthPast: [...past, kind] } : {}) }); if (run && !run.over) wait();
        log('health_link', { event: 'received', kind, span: body.span ?? null, sent: r.sent, read: r.read, days: n, ...(r.odd ?? {}) }); changed();
        return { ok: true, say: n ? 'Your health days are on your Mac.' : r.sent ? `I could not read the ${label} your iPhone sent. The other measures are saved.` : `Your health days are on your Mac. There was no ${label}.` };
      });
      queue = job.catch(() => {});
      return job;
    },
    /** He installed the Actions app, or took it off again. */
    actions(on) { const none = { ...cfg().healthNone }; delete none.workouts; setConfig({ healthActions: on === true, healthNone: none }); changed(); },
    view: () => ({ made: cfg().healthMadeAt ?? null, at: cfg().healthAt ?? null, old: !!cfg().healthMadeAt && (cfg().healthLook ?? 1) < LOOK, actions: cfg().healthActions === true, stuck: stuckAt() }),
    async forget() { await secrets?.set('health-key', ''); clearTimeout(quiet); setConfig({ healthKey: null, healthMadeAt: null, healthAt: null, healthPast: [], healthNone: {}, healthRun: null }); await fs.rm(out, { force: true }).catch(() => {}); changed(); },
  };
}

// ---- by voice
const SAID = /^(?:connect|link|set up|setup|sync)(?: (?:my|the))? (?:apple |iphone )?health(?: (?:app|data))?(?: (?:to jarvis|with jarvis|automatically))?$/;
export const parseHealthLink = (said) => SAID.test(String(said ?? '').trim().toLowerCase().replace(/[.!?,]+$/g, '').replace(/^(?:hey |ok )?jarvis[, ]+/, '').replace(/^(?:please|can you|could you) /, '').replace(/ please$/, ''));
