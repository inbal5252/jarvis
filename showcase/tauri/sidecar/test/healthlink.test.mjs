// Apple Health from the iPhone (healthlink.mjs): the shortcut file, what it sends, and that its key opens nothing else.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { buildShortcut, createHealthLink, HEALTH_PATH, ORDER, parseHealthLink, readRows, readSamples } from '../healthlink.mjs';
import { KIND } from '../healthkinds.mjs';
import { createImports, readHealthJson } from '../importdata.mjs';
import { createMobile } from '../mobile.mjs';

// ---- the file is well formed, knows every measure and carries the key only in the header
const xml = buildShortcut({ url: 'https://mac.tail1.ts.net/', key: 'K&<1' });
for (const label of ['Steps', 'Sleep', 'Walking + Running Distance', 'Heart Rate Variability', 'Resting Heart Rate', 'Weight']) assert.ok(xml.includes(`<key>Value</key><string>${label}</string><key>WFSerializationType</key><string>WFStringSubstitutableState</string>`), label);
assert.ok(xml.includes(`<string>https://mac.tail1.ts.net${HEALTH_PATH}</string>`)); assert.ok(xml.includes('Bearer K&amp;&lt;1'));
assert.equal((xml.match(/<dict>/g) ?? []).length, (xml.match(/<\/dict>/g) ?? []).length); assert.equal((xml.match(/<array>/g) ?? []).length, (xml.match(/<\/array>/g) ?? []).length);
const ids = [...xml.matchAll(/<key>UUID<\/key><string>([^<]+)/g)].map((m) => m[1]), used = [...xml.matchAll(/<key>OutputUUID<\/key><string>([^<]+)/g)].map((m) => m[1]);
assert.equal(new Set(ids).size, ids.length); for (const u of used) assert.ok(ids.includes(u), 'every wire has an action behind it');

// ---- samples → days
const s = readSamples({ kind: 'steps', start: '2026-12-21 08:00:00\n2026-12-21 09:00:00\n2026-12-21 08:30:00\n2026-12-22 10:00:00', end: 'x\nx\nx\nx', value: '1,200 count\n300\n1400\n50', source: 'Phone\nPhone\nWatch\nPhone' });
assert.deepEqual(s.days, { '2026-12-21': 1500, '2026-12-22': 50 }, 'the fullest source, never the sum of both');
const z = readSamples({ kind: 'sleep', start: '2026-12-21 23:00:00\n2026-12-22 01:00:00\n2026-12-22 02:00:00\n2026-12-21 22:30:00', end: '2026-12-22 01:00:00\n2026-12-22 02:00:00\n2026-12-22 06:30:00\n2026-12-22 07:00:00', value: 'Core\nAwake\nDeep\nIn Bed', source: 'Watch\nWatch\nWatch\nPhone' });
assert.deepEqual(z.days, { '2026-12-22': 6.5 }, 'a night belongs to the morning; awake and in bed are not sleep');
assert.deepEqual(readSamples({ kind: 'hrv', start: '2026-12-22 01:00:00\n2026-12-22 03:00:00\n2026-12-22 04:00:00', value: '50 ms\n60 ms\n9999' }).days, { '2026-12-22': 55 });
// The same samples as lists instead of lines read the same.
assert.deepEqual(readSamples({ kind: 'hrv', start: ['2026-12-22 01:00:00', '2026-12-22 03:00:00', '2026-12-22 04:00:00'], value: ['50 ms', '60 ms', '9999'] }).days, { '2026-12-22': 55 });
assert.equal(readSamples({ kind: 'rhr', start: '22 Dec 2026 at 07:41', value: '58' }).days['2026-12-22'], 58, 'a plainly written date is read too');
assert.equal(readSamples({ kind: 'diary' }), null); assert.deepEqual(readSamples({ kind: 'steps' }).days, {});

// ---- making it: signed by macOS, opened, only the hash kept
const dir = mkdtempSync(path.join(os.tmpdir(), 'hl-')), cfg = { mobileOn: true, mobileHost: 'mac.tail1.ts.net' }, ran = [];
const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } }, writeJson = async (f, v) => writeFileSync(f, JSON.stringify(v));
let url = null, made = '', failFirst = 1;
const link = createHealthLink({ dir, getConfig: () => cfg, setConfig: (p) => Object.assign(cfg, p), readJson, writeJson, address: () => url, run: async (cmd, args) => { ran.push([cmd, ...args].join(' ')); if (args[0] === 'sign') { if (failFirst-- > 0) return { ok: false }; made = readFileSync(args[args.indexOf('--input') + 1], 'utf8'); writeFileSync(args.at(-1), 'signed'); } return { ok: true }; } });
assert.equal((await link.make()).ok, false); url = 'https://mac.tail1.ts.net/';
assert.equal((await link.make()).ok, true); assert.ok(ran.at(-1).startsWith('/usr/bin/open ')); assert.ok(ran.some((x) => x.includes('plutil')));
const key = /Bearer ([\w-]+)/.exec(made)[1]; assert.ok(!JSON.stringify(cfg).includes(key)); assert.ok(link.allowed(`Bearer ${key}`)); assert.ok(!link.allowed('Bearer wrongwrongwrongwrongwrong')); assert.ok(!link.allowed(undefined));

// ---- over the phone app's server: its key adds health days and nothing else
const mob = createMobile({ getConfig: () => cfg, setConfig: (p) => Object.assign(cfg, p), channel: () => ({ poll: async () => ({ idle: true }) }), pages: {}, port: 0, health: link, tailscale: { host: async () => ({ state: 'ok', name: 'mac.tail1.ts.net' }), serve: async () => ({ ok: true, https: 443 }), stop: async () => {} } });
await mob.listen();
const req = (p, { method = 'POST', headers = {}, body } = {}) => new Promise((res) => { const r = http.request({ host: '127.0.0.1', port: mob.port, path: p, method, headers: { host: 'mac.tail1.ts.net', 'x-forwarded-for': '100.1.1.1', 'tailscale-user-login': 'me@x', ...headers } }, (m) => { let t = ''; m.on('data', (d) => { t += d; }); m.on('end', () => res({ code: m.statusCode, text: t })); }); if (body) r.write(JSON.stringify(body)); r.end(); });
const auth = { authorization: `Bearer ${key}` }, today = new Date(), iso = (h) => `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')} ${h}:00:00`;
const good = await req(HEALTH_PATH, { headers: auth, body: { kind: 'steps', start: iso('08'), end: iso('08'), value: '4321', source: 'iPhone' } });
assert.equal(good.code, 200); assert.equal(good.text, 'Your health days are on your Mac.');
assert.equal((await req(HEALTH_PATH, { headers: auth, body: { kind: 'rhr', start: iso('07'), end: iso('07'), value: '57', source: 'Watch' } })).code, 200);
assert.equal((await req(HEALTH_PATH, { body: { kind: 'steps' } })).code, 401); assert.equal((await req(HEALTH_PATH, { headers: { ...auth, 'tailscale-user-login': '' }, body: {} })).code, 403, 'a public request is refused');
assert.equal((await req('/api/today', { method: 'GET', headers: { ...auth, 'x-jarvis': '1' } })).code, 401, 'the health key reads nothing');
assert.equal((await req(HEALTH_PATH, { headers: auth, body: { kind: 'diary' } })).code, 400);
const r = await createImports({ dir, cacheFile: path.join(dir, 'cache'), readJson, writeJson }).scan(), day = Object.values(r.health.days)[0];
assert.equal(day.steps, 4321, JSON.stringify(r.health.days)); assert.equal(day.rhr, 57); assert.equal(r.problems.length, 0, 'the signed shortcut in the same folder is not mistaken for data');
await mob.stop(); await link.forget(); assert.ok(!existsSync(link.shortcut)); assert.ok(!link.allowed(`Bearer ${key}`)); rmSync(dir, { recursive: true, force: true });

// ---- units, and workouts from the Actions app
assert.equal(readSamples({ kind: 'distance', start: '2026-12-22 00:00:00', value: '3.1', unit: 'mi' }).days['2026-12-22'], 4.99);
assert.equal(readSamples({ kind: 'energy', start: '2026-12-22 00:00:00', value: '1,004 kJ' }).days['2026-12-22'], 239.96, 'the unit may be in the value');
// His own iPhone, 23 December: 366 days of walking distance came and none could be read. Metres without a unit, a unit in another language, miles.
{ const start = '2026-12-20 00:00:00\n2026-12-21 00:00:00\n2026-12-22 00:00:00', d = (value, unit) => readSamples({ kind: 'distance', start, value, unit }); assert.deepEqual(d('5234.1\n812\n7000').days, { '2026-12-20': 5.23, '2026-12-21': 0.81, '2026-12-22': 7 }); assert.deepEqual(d('5.2\n0.8\n7', 'ק״מ\nק״מ\nק״מ').days, { '2026-12-20': 5.2, '2026-12-21': 0.8, '2026-12-22': 7 }); assert.equal(d('5.2 km\n0.8 km\n7 km').read, 3); assert.equal(d('5234\n812\n7000', 'm').days['2026-12-22'], 7); assert.deepEqual(readSamples({ kind: 'distance', start: 'x\ny', value: '1\n2', unit: 'km' }).odd, { unit: 'km', date: false, number: true }); }
assert.equal(readSamples({ kind: 'weight', start: '2026-12-22 08:00:00\n2026-12-22 07:00:00', value: '80.5\n81', unit: 'kg\nkg' }).days['2026-12-22'], 80.5, 'the newest reading of the day');
assert.deepEqual(readRows('2026-12-22 07:00:00\t2026-12-22 07:30:00\tRunning\tWatch\t312 kcal\t5,2 km\n2026-12-21 18:00:00\t2026-12-21 19:00:00\tTraditional Strength Training\tWatch\t\t\nrubbish').map(({ start, ...w }) => w),
  [{ day: '2026-12-22', type: 'Running', min: 30, km: 5.2, kcal: 312 }, { day: '2026-12-21', type: 'Traditional strength training', min: 60 }]);
assert.equal(readRows('2026-12-22 07:00:00\t2026-12-22 07:30:00\tRunning\tWatch\t312\t5200')[0].km, 5.2, 'metres without a unit');

// ---- the shortcut itself, run step by step like an iPhone: a search that finds nothing ends it there
{
  const parse = (x) => { const tok = x.match(/<[^>]+>|[^<]+/g); let i = 0; const un = (q) => q.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    const val = () => { while (!tok[i].startsWith('<')) i++; const g = tok[i++]; if (g === '<true/>') return true; if (g === '<false/>') return false;
      if (g === '<string>' || g === '<integer>' || g === '<key>') { let q = ''; while (!tok[i].startsWith('</')) q += tok[i++]; i++; return g === '<integer>' ? Number(q) : un(q); }
      if (g === '<array>') { const o = []; for (;;) { while (!tok[i].startsWith('<')) i++; if (tok[i] === '</array>') { i++; return o; } o.push(val()); } }
      if (g === '<dict>') { const o = {}; for (;;) { while (!tok[i].startsWith('<')) i++; if (tok[i] === '</dict>') { i++; return o; } const k = val(); o[k] = val(); } } throw new Error(g); };
    while (tok[i] !== '<dict>') i++; return val(); };
  const d2 = mkdtempSync(path.join(os.tmpdir(), 'hl-')), c2 = {}; let clock = new Date(2026, 11, 23, 20).getTime(), file2 = '', told = [], own = null;
  const l2 = createHealthLink({ dir: d2, now: () => clock, getConfig: () => c2, setConfig: (p) => Object.assign(c2, p), readJson, writeJson, address: () => 'https://m/', has: () => own, tell: (x) => told.push(x), run: async (cmd, args) => { if (args[0] === 'sign') { file2 = readFileSync(args[args.indexOf('--input') + 1], 'utf8'); writeFileSync(args.at(-1), 'x'); } return { ok: true }; } });
  await l2.make(); const flow = parse(file2.slice(file2.indexOf('<plist'))).WFWorkflowActions;
  const stamp = (t) => { const q = new Date(t), p = (n) => String(n).padStart(2, '0'); return `${q.getFullYear()}-${p(q.getMonth() + 1)}-${p(q.getDate())} ${p(q.getHours())}:${p(q.getMinutes())}:${p(q.getSeconds())}`; };
  async function phone(owns, workouts = []) {
    const out = new Map(), vars = {}, shown = []; let item = null;
    const one = (r) => { if (r.Type === 'Variable' && r.VariableName === 'Repeat Item') { const v = item[r.Aggrandizements[0].PropertyName]; return v == null ? '' : r.Aggrandizements[1] ? stamp(v) : String(v); } const v = out.get(r.OutputUUID); return Array.isArray(v) ? v.join('\n') : String(v ?? ''); };
    const txt = (o) => { const v = o.Value; let q = v.string; for (const [k, r] of Object.entries(v.attachmentsByRange ?? {}).sort((a, b) => parseInt(b[0].slice(1)) - parseInt(a[0].slice(1)))) { const at = parseInt(k.slice(1)); assert.equal(q[at], '\uFFFC', 'every hole is where its range says'); q = q.slice(0, at) + one(r) + q.slice(at + 1); } return q; };
    for (let i = 0; i < flow.length; i++) {
      const id = flow[i].WFWorkflowActionIdentifier.replace('is.workflow.actions.', ''), a = flow[i].WFWorkflowActionParameters;
      if (id === 'downloadurl') { const f = Object.fromEntries(a.WFJSONValues.Value.WFDictionaryFieldValueItems.map((x) => [txt(x.WFKey), txt(x.WFValue)])); out.set(a.UUID, (await l2.receive(f)).say); }
      else if (id === 'gettext') out.set(a.UUID, txt(a.WFTextActionText));
      else if (id === 'conditional') { if (a.WFControlFlowMode === 0 && !one(a.WFInput.Variable.Value).includes(a.WFConditionalActionString)) { while (!(flow[++i].WFWorkflowActionParameters.GroupingIdentifier === a.GroupingIdentifier)); } }
      else if (id === 'filter.health.quantity') { const [t, when] = a.WFContentItemFilter.Value.WFActionParameterFilterTemplates, k = Object.values(KIND).find((x) => x.label === t.Values.Enumeration.Value), days = Math.min(Number(when.Values.Number), owns[k.key] ?? 0); if (!days) return { shown, at: k.key }; out.set(a.UUID, [...Array(days)].map((_, n) => ({ k, n }))); }
      else if (id === 'properties.health.quantity') { out.set(a.UUID, out.get(a.WFInput.Value.OutputUUID).map(({ k, n }) => { const t = clock - n * 864e5; return { 'Start Date': stamp(k.how === 'sleep' ? t - 20 * 36e5 : t - 36e5), 'End Date': stamp(t - 12 * 36e5), Value: k.how === 'sleep' ? 'Core' : k.key === 'oxygen' ? '97' : '60', Unit: k.key === 'distance' ? 'm' : '', Source: 'iPhone' }[a.WFContentItemPropertyName]; })); }
      else if (id.endsWith('WorkoutAppEntity')) { if (!workouts.length) return { shown, at: 'workouts' }; out.set(a.UUID, workouts); }
      else if (id === 'repeat.each') { if (a.WFControlFlowMode === 0) { const rows = []; for (item of out.get(a.WFInput.Value.OutputUUID)) rows.push(txt(flow[i + 1].WFWorkflowActionParameters.WFTextActionText)); i += 1; out.set(flow[i + 1].WFWorkflowActionParameters.UUID, rows); } }
      else if (id === 'text.combine') out.set(a.UUID, out.get(a.text.Value.OutputUUID).join('\n'));
      else if (id === 'notification') shown.push(txt(a.WFNotificationActionBody)); else throw new Error(`unknown step ${id}`);
    }
    void vars; return { shown, at: null };
  }
  // An iPhone without a watch: steps, distance, floors and sleep only. It stops at active energy, then at the first watch measure, then at the weight, then it goes through.
  const plain = { steps: 400, distance: 400, flights: 300, sleep: 90 }; const stops = [];
  for (let n = 0; n < 8; n++) { const r2 = await phone(plain); stops.push(r2.at); if (!r2.at) { assert.match(r2.shown[0], /steps, walking and running, floors climbed and sleep/); break; } clock += 5 * 60_000; assert.equal(l2.view().stuck, r2.at); }
  assert.deepEqual(stops, ['energy', 'rhr', 'weight', null], 'each run gets further; one missing watch measure leaves out all of them');
  let imp = await createImports({ dir: d2, cacheFile: path.join(d2, 'cache'), readJson, writeJson, now: () => clock }).scan(), days = Object.keys(imp.health.days).sort();
  assert.ok(days.length >= 364, `the whole past year is there: ${days.length}`); assert.equal(imp.health.days[days.at(-3)].distance, 0.06, 'metres became km'); assert.equal(imp.health.days[days.at(-3)].sleep, 8);
  // The next day: only the last days again, and the year stays.
  clock += 864e5; assert.ok(l2.plan().includes('[steps:new]')); assert.equal((await phone(plain)).at, null); imp = await createImports({ dir: d2, cacheFile: path.join(d2, 'cache'), readJson, writeJson, now: () => clock }).scan(); assert.ok(Object.keys(imp.health.days).length >= 365);
  // A locked iPhone reads nothing at all: that says nothing about the measures.
  assert.equal((await phone({})).at, 'steps'); clock += 36e5; assert.equal(l2.view().stuck, null); assert.ok(l2.plan().includes('[steps:new]'));
  // One that came before gets a second chance before it is left out.
  clock += 36e5; const less = { ...plain, sleep: 0 }; await phone(less); clock += 36e5; assert.ok(l2.plan().includes('[sleep:new]')); clock += 36e5; await phone(less); clock += 36e5; assert.ok(!l2.plan().includes('sleep')); clock += 61 * 864e5; assert.ok(l2.plan().includes('[sleep:new]'), 'tried again two months later'); c2.healthNone = { energy: clock + 9e9, rhr: clock + 9e9, hrv: clock + 9e9, walkhr: clock + 9e9, vo2: clock + 9e9, oxygen: clock + 9e9, resp: clock + 9e9, hr: clock + 9e9, exercise: clock + 9e9, weight: clock + 9e9 };
  // Workouts only once he has the Actions app.
  assert.ok(!l2.plan().includes('workouts')); l2.actions(true); assert.ok(l2.plan().includes('[workouts:year]'));
  const run = { startDate: clock - 2 * 36e5, endDate: clock - 1.5 * 36e5, workoutType: 'Running', sourceName: 'Nike', activeCalories: '300 kcal', totalDistance: '5.1 km' }, r3 = await phone(plain, [run]);
  assert.notEqual(r3.at, 'workouts'); imp = await createImports({ dir: d2, cacheFile: path.join(d2, 'cache'), readJson, writeJson, now: () => clock }).scan(); assert.equal(imp.workouts.list[0].km, 5.1); assert.equal(imp.workouts.list[0].type, 'Running');
  // His own export says what he has: a watch measure it does not hold is not asked for.
  own = ['steps', 'sleep', 'rhr']; c2.healthNone = {}; const p2 = l2.plan(); assert.ok(p2.includes('[rhr:') && !p2.includes('[hrv:')); assert.deepEqual(ORDER.slice(0, 6), ['steps', 'distance', 'flights', 'energy', 'sleep', 'workouts']);
  rmSync(d2, { recursive: true, force: true });
}

// ---- the Health Auto Export app's file, and the words
assert.deepEqual(readHealthJson(JSON.stringify({ data: { metrics: [{ name: 'step_count', data: [{ date: '2026-12-21 08:00:00 +0200', qty: 10 }, { date: '2026-12-21 09:00:00 +0200', qty: 5 }] }, { name: 'resting_heart_rate', data: [{ date: '2026-12-21 00:00:00 +0200', qty: 60 }] }, { name: 'other' }] } })).days, { '2026-12-21': { steps: 15, rhr: 60 } });
for (const t of ['Connect Apple Health', 'jarvis, connect my apple health.', 'sync my health data', 'set up Apple Health please']) assert.ok(parseHealthLink(t), t);
for (const t of ['how is my health', 'connect gmail', 'connect my health insurance']) assert.ok(!parseHealthLink(t), t);
console.log('healthlink ok');
