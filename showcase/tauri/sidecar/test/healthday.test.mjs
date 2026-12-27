// The numbers of a past day by voice (healthday.mjs), Jarvis kept open (keeper.mjs), and the phone app's own copy of its pages (mobilepage.mjs).
import { test } from 'node:test'; import assert from 'node:assert/strict'; import vm from 'node:vm'; import fs from 'node:fs'; import { healthDayLine, parseHealthDay } from '../healthday.mjs'; import { createKeeper, plist, script } from '../keeper.mjs'; import { parseGroup } from '../sendword.mjs'; import { parseBusiness } from '../business.mjs'; import { PAGES } from '../mobilepage.mjs';
const NOW = new Date(2026, 11, 24, 8, 0).getTime(); // a Thursday
test('which measure and which day', () => {
  for (const [t, what, back] of [['How many steps did I do yesterday?', 'steps', 1], ['how did I sleep on Monday', 'sleep', 3], ['what was my resting heart rate two days ago', 'rhr', 2], ['how far did I walk yesterday, how many km', 'distance', 1], ['show me my health from yesterday', 'all', 1], ['what was my health data on 20 December', 'all', 4], ['how many calories did I burn on December 1st', 'energy', 23], ['how much did I run last Thursday', 'workouts', 7], ['did I train yesterday', 'workouts', 1], ['how many steps did I do the day before yesterday', 'steps', 2]]) assert.deepEqual(parseHealthDay(t, NOW), { what, back }, t);
  for (const t of ['how many steps did I do today', 'how did I sleep last night', 'what did I do yesterday', 'remind me to run on Monday', 'what is on my calendar on Monday', 'open yesterday’s file', 'send my steps to Guy', 'what is the weather on Monday']) assert.equal(parseHealthDay(t, NOW), null, t);
});
test('the answer is that day’s own number, or says there is none', () => {
  const series = [...Array(365)].map((_, i) => i), s2 = [...Array(365)].map((_, i) => (i === 363 ? null : 7.5)), life = { metrics: [{ key: 'steps', title: 'Steps', unit: '', d: 0, series, last: 364, day: '2026-12-24', avg30: 350 }, { key: 'sleep', title: 'Sleep', unit: 'h', d: 2, series: s2, last: 7.5, day: '2026-12-24', avg30: 7.5 }], workouts: { recent: [{ day: '2026-12-23', type: 'Running', km: 5.2, min: 30 }] } };
  assert.match(healthDayLine(life, { what: 'steps', back: 1 }, NOW), /^You walked 363 steps yesterday\./); assert.match(healthDayLine(life, { what: 'sleep', back: 1 }, NOW), /^I have no sleep for yesterday\. The newest is 7 hours 30 minutes/); assert.equal(healthDayLine(life, { what: 'all', back: 1 }, NOW), 'Yesterday: 363 steps, running, 5.2 km, 30 min.');
  assert.match(healthDayLine(life, { what: 'workouts', back: 2 }, NOW), /no workout of yours on Tuesday 22 December/); assert.match(healthDayLine(life, { what: 'rhr', back: 1 }, NOW), /sent me no resting heart rate/); assert.match(healthDayLine(null, { what: 'steps', back: 1 }, NOW), /no health data yet/);
});
test('a WhatsApp group is no contact: the words are understood; and a business task said the other way round', () => {
  for (const [t, group, text] of [["send a message to the family group on WhatsApp saying I'm late", 'family', "I'm late"], ['send a WhatsApp to the football group: who is coming tonight?', 'football', 'who is coming tonight'], ['tell the class group that I am sick', 'class', 'I am sick'], ['WhatsApp my family group chat saying good night', 'family', 'good night']]) assert.deepEqual(parseGroup(t), { group, text }, t);
  for (const t of ['send a message to Erez saying the group is late', 'text Guy', 'open the family group', 'what is in the group']) assert.equal(parseGroup(t), null, t);
  assert.equal(parseBusiness('add a task for my business: call the supplier', NOW)?.text, 'call the supplier'); assert.equal(parseBusiness('add an idea for our business: sell posters', NOW)?.kind, 'idea');
});
test('kept open only when he switches it on, and never after he quit it himself', async () => {
  const files = new Map(), ran = [], io = { mkdir: async () => {}, writeFile: async (f, t) => files.set(f, t), rm: async (f) => files.delete(f) }, k = createKeeper({ home: '/Users/x', mac: true, uid: 501, quit: '/tmp/q', io, there: (f) => files.has(f) || f === '/Users/x/Developer/Jarvis.app', run: async (a) => { ran.push(a[0]); return { ok: true, text: '' }; } });
  assert.ok(k.can()); assert.ok(!k.on()); assert.ok(await k.set(true)); assert.ok(k.on()); assert.deepEqual(ran, ['bootout', 'bootstrap']); assert.match([...files.values()][0], /RunAtLoad/); await k.closed(); assert.ok(files.has('/tmp/q')); await k.opened(); assert.ok(!files.has('/tmp/q')); await k.set(false); assert.ok(!k.on());
  const s = script("/Users/it's/Jarvis.app", '/tmp/q'); assert.ok(s.startsWith("[ -e '/tmp/q' ] && exit 0;")); assert.ok(s.includes(`'/Users/it'\\''s/Jarvis.app'`)); assert.ok(!/&&(?!amp;)/.test(plist('/a').replace(/&amp;&amp;/g, '')));
  assert.ok(!createKeeper({ home: '/Users/x', mac: true, there: () => false }).can(), 'not offered without the Jarvis app'); assert.ok(!createKeeper({ home: '/Users/x', mac: false, there: () => true }).can());
});
test('every script the phone and the panel load can be read: one bad line is a blank screen', () => {
  for (const [p, [type, text]] of Object.entries(PAGES)) if (type.startsWith('text/javascript')) assert.doesNotThrow(() => new vm.Script(text, { filename: p }), p);
  for (const d of ['panel', 'roamies']) for (const f of fs.readdirSync(new URL(`../../../${d}/`, import.meta.url)).filter((x) => x.endsWith('.js'))) assert.doesNotThrow(() => new vm.Script(fs.readFileSync(new URL(`../../../${d}/${f}`, import.meta.url), 'utf8'), { filename: f }), f);
});
test('with Jarvis closed the phone app opens from its own copy; what he asks is never kept', async () => {
  const on = {}, store = new Map(), cache = { match: async (k) => store.get(k)?.clone(), put: async (k, r) => { store.set(k, r); } }; let net = async () => new Response('new', { status: 200 });
  const self = { location: { origin: 'https://m' }, addEventListener: (n, f) => { on[n] = f; }, skipWaiting() {}, clients: { claim: async () => {} } }; vm.runInNewContext(PAGES['/sw.js'][1], { self, caches: { open: async () => cache }, fetch: (r) => net(r), URL, Promise, setTimeout: (f) => setTimeout(f, 30) });
  let w; on.install({ waitUntil: (p) => { w = p; } }); await w; assert.ok(store.has('/') && store.has('/app.js'));
  const ask = async (url, method = 'GET') => { let p = null; on.fetch({ request: { url, method }, respondWith: (x) => { p = x; } }); return p && (await p); };
  net = async () => new Response('', { status: 502 }); assert.equal(await (await ask('https://m/?talk')).text(), 'new', 'the empty 502 from Tailscale was the white screen'); net = async () => { throw new Error('offline'); }; assert.equal(await (await ask('https://m/app.js')).text(), 'new'); net = () => new Promise(() => {}); assert.equal(await (await ask('https://m/')).text(), 'new', 'a sleeping Mac says nothing');
  net = async () => new Response('newer', { status: 200 }); assert.equal(await (await ask('https://m/')).text(), 'newer', 'an update is used at once'); assert.equal(await ask('https://m/api/stats'), null); assert.equal(await ask('https://m/', 'POST'), null);
});
test('the day-by-day list has style names of its own: it once restyled the Home timeline and the rows of Work, Calls and Connect', async () => {
  const fs = await import('node:fs'), css = fs.readFileSync(new URL('../../../panel/dash.css', import.meta.url), 'utf8'), js = fs.readFileSync(new URL('../../../panel/dash.js', import.meta.url), 'utf8');
  assert.ok(!/\.d-list li\s*\{\s*display:\s*block/.test(css) && !/\.d-line\s*\{\s*all:\s*unset/.test(css)); assert.ok(js.includes("'d-dayrow'") && js.includes("'d-days'"));
  const page = fs.readFileSync(new URL('../mobilepage.mjs', import.meta.url), 'utf8'); assert.ok(!/background: var\(--glass\), /.test(page), 'a colour is no layer: the whole background is dropped, and the field has no box');
});
