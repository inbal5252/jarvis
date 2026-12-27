// Which browser, falling back to Chrome, "skip the ad", and what counts as a failure. Pretend browsers only.
import assert from 'node:assert/strict'; import { test } from 'node:test'; import os from 'node:os'; import path from 'node:path'; import { writeFileSync } from 'node:fs';
import { createWebPages } from '../webpages.mjs'; import { createChromeOnly, obscuraEnv, OBSCURA_ARGS, pickEngine, KEEP } from '../webengine.mjs';
import { APPLE_EVENTS_HELP, skipAdNow, skipLoop, SKIP_WORDS } from '../skipad.mjs'; import { byHim, createFailLog } from '../failures.mjs'; import { buildWrapUp } from '../wrapup.mjs'; 
const PAGE = '- link "Home" [ref=e1]\n- button "Details" [ref=e2]\n- textbox "Name" [ref=e3]';
function rig({ words = '', broken = {}, answer = 'No', noStart = false, view = false } = {}) {
  const r = { calls: [], logs: [], url: '', views: 0, password: false }, memory = createChromeOnly();
  const server = (engine) => ({ names: new Set(['navigate', 'snapshot', 'click', 'type', 'evaluate', 'take_screenshot', 'close', 'select_option'].map((n) => `browser_${n}`)), begin: async () => new Set(), close() {}, async call(name, a) {
    const n = name.slice(8); r.calls.push([engine, n, a]); const bad = broken[engine]?.[n]; if (bad) return `### Error\n${bad}`;
    if (n === 'navigate') r.url = a.url;
    if (n === 'snapshot') return `### Page\n- Page URL: ${r.url}\n- Page Title: T\n### Snapshot\n\`\`\`yaml\n${engine === 'fast' && broken.empty ? '' : PAGE}\n\`\`\``;
    if (n === 'evaluate') return `### Result\n${a.function.startsWith('() => !!document.querySelector') ? String(r.password) : JSON.stringify(JSON.stringify({ tag: 'a' }))}`;
    if (n === 'take_screenshot') writeFileSync(a.filename, 'jpg');
    return '';
  } });
  r.w = createWebPages({ cli: import.meta.filename, dir: path.join(os.tmpdir(), `jarvis-web-${process.pid}`), patience: 0, memory, asked: () => words, onView: view ? () => r.views++ : null,
    open: () => { const s = server('chrome'); s.begin = async () => s.names; return s; }, fast: { installed: () => true, start: async () => { if (noStart) throw new Error('no'); return server('fast'); } },
    checkFetch: async () => ({ level: 'ok' }), ask: async () => answer, isYes: (x) => x === 'Yes', log: (k, d) => r.logs.push([k, d]) });
  r.memory = memory; r.go = (steps) => r.w.tool.execute({ steps }, {}); r.used = (n) => r.calls.filter((c) => c[1] === n).map((c) => c[0]); r.engines = () => r.logs.filter((l) => l[0] === 'web_engine').map((l) => l[1]); return r;
}

test('the decision table: his words, then what failed, his accounts, reading, and the sites he uses', () => {
  let t = 0; const memory = createChromeOnly({ now: () => t }), known = new Set(['amazon.com', 'shop.test', 'ynet.co.il']), learned = { has: (h) => known.has(h) };
  const none = { has: () => false };
  for (const [words, url, engine, more] of [
    ['compare 3 robot vacuums under 1500 shekels', 'amazon.com', 'fast'],
    ['add the cheapest one to my Amazon cart', 'amazon.com', 'chrome'],
    ['add the cheapest one to my Amazon cart', 'amazon.com', 'chrome', { learned: none }],
    ['add it to the cart', 'other.test', 'chrome'],
    ['read me the top story on ynet', 'ynet.co.il', 'fast'],
    ['open ynet', 'ynet.co.il', 'chrome'],
    ['hey Jarvis, open ynet', 'other.test', 'chrome'],
    ['in the background, check flight prices', 'shop.test', 'fast'],
    ['quietly look at my orders', 'amazon.com', 'fast'],
    ["don't open anything, just find the hours", 'shop.test', 'fast'],
    ['do it in Chrome', 'other.test', 'chrome'],
    ['show me the weather', 'other.test', 'chrome'],
    ['find a lofi video and play it', 'other.test', 'chrome'],
    ['what is in my inbox', 'other.test', 'chrome'],
    ['is the shop open on Saturday', 'other.test', 'fast'],
    ['how much is a ps5', 'other.test', 'fast'],
    ['order another one', 'shop.test', 'chrome'],
    ['order another one', 'other.test', 'fast'],
    ['latest emails', 'mail.google.com', 'chrome'],
    ['book a table', 'shop.test', 'fast', { background: true }],
    ['תפתח את ynet', 'ynet.co.il', 'chrome'],
    ['ברקע תבדוק מחירי טיסות', 'shop.test', 'fast'],
  ]) assert.equal(pickEngine({ url, words, memory, learned, ...more }).engine, engine, `${words} @ ${url}`);
  assert.equal(pickEngine({ url: 'other.test', fast: false, memory }).engine, 'chrome');
  memory.add('other.test'); assert.deepEqual(pickEngine({ url: 'other.test', words: 'compare prices', memory }), { engine: 'chrome', why: 'remembered' }); t = KEEP + 1; assert.equal(pickEngine({ url: 'other.test', memory }).engine, 'fast');
});
test('obscura: this Mac only, a token, no stealth, nothing that opens the private network', () => {
  const all = [...OBSCURA_ARGS(5000), ...Object.keys(obscuraEnv('t'))].join(' ');
  assert.match(all, /--host 127\.0\.0\.1/); assert.match(all, /OBSCURA_CDP_TOKEN/); assert.doesNotMatch(all, /stealth|private|proxy/i);
});
test('a plain page is read on the fast engine, and the time is logged', async () => {
  const r = rig(); await r.go([{ do: 'open', url: 'shop.test' }]); assert.deepEqual(r.used('navigate'), ['fast']); assert.equal(r.engines()[0].engine, 'fast'); assert.equal(r.engines()[0].switched, false); assert.equal(r.engines()[0].why, 'default');
});
test('a failed fast step is tried once on Chrome, and the site is remembered', async () => {
  for (const broken of [{ fast: { navigate: 'Protocol error: method not found' } }, { empty: true }, { fast: { click: 'CDP method unsupported' }, chrome: {} }]) {
    const r = rig({ broken }), out = await r.go([{ do: 'open', url: 'shop.test' }, { do: 'click', on: 'Home' }]);
    assert.equal(r.memory.has('shop.test'), true); assert.equal(r.engines()[0].engine, 'chrome'); assert.equal(r.engines()[0].switched, true);
    if (broken.fast?.click) { assert.match(out, /not done again/); assert.deepEqual(r.used('click'), ['fast']); } else { assert.match(out, /pressed “Home”/); assert.deepEqual(r.used('click'), ['chrome']); }
  }
});
test('typed words are typed again on Chrome before the retried step', async () => {
  const r = rig({ broken: { fast: { select_option: 'unsupported' } } }); const out = await r.go([{ do: 'open', url: 'shop.test' }, { do: 'type', on: 'Name', text: 'hi' }, { do: 'choose', on: 'Details', text: 'two' }]);
  assert.match(out, /chose “two”/); assert.deepEqual(r.used('type'), ['fast', 'chrome']); assert.deepEqual(r.used('select_option'), ['fast', 'fast', 'chrome']); // tried twice on the fast engine first
});
test('not found is the model’s to fix the first time; a no of his is never a reason to switch', async () => {
  const r = rig(); await r.go([{ do: 'open', url: 'shop.test' }, { do: 'click', on: 'Missing' }]); assert.equal(r.engines()[0].engine, 'fast');
  const s = rig(); await s.go([{ do: 'open', url: 'shop.test' }, { do: 'type', on: 'Name', text: 'x', enter: true }]); assert.equal(s.engines()[0].engine, 'fast'); assert.equal(s.used('type').length, 0);
});
test('no hidden engine: Chrome, without remembering the site', async () => {
  const r = rig({ noStart: true }); await r.go([{ do: 'open', url: 'shop.test' }]); assert.deepEqual(r.used('navigate'), ['chrome']); assert.equal(r.memory.has('shop.test'), false);
});
test('the old web view: steps and a picture, none while a password box is there', async () => {
  const r = rig({ view: true }); await r.go([{ do: 'open', url: 'shop.test' }]); assert.match(r.w.view().shot, /^data:image\/jpeg;base64,/); assert.deepEqual(r.w.view().steps, ['opened shop.test']);
  r.password = true; await r.go([{ do: 'read' }]); assert.equal(r.w.view().shot, null); assert.equal(r.w.view().secret, true);
});
test('Stop ends what is running on the web', async () => {
  const r = rig(); const p = r.go([{ do: 'open', url: 'shop.test' }, { do: 'read' }]); await null; await null; r.w.halt(); assert.match(await p, /stopped/);
});

test('skip the ad: the words, the wait of up to 6 seconds, and both lines', async () => {
  for (const t of ['skip the ad', 'Skip ad.', 'Hey Jarvis, please skip this ad', 'דלג על הפרסומת']) assert.match(t, SKIP_WORDS);
  for (const t of ['skip the song', 'how do I skip ads on youtube']) assert.doesNotMatch(t, SKIP_WORDS);
  const run = async (list) => { let waited = 0, i = 0; const line = await skipLoop(async () => list[Math.min(i++, list.length - 1)], { wait: async (ms) => { waited += ms; } }); return { line, waited, looks: i }; };
  assert.equal((await run(['soon', 'soon', 'skipped', 'video'])).line, 'Skipped the ad.');
  assert.match((await run(['soon'])).line, /no skip button yet/); assert.equal((await run(['soon'])).waited, 6000);
  assert.match((await run(['ad'])).line, /can’t be skipped/); assert.match((await run(['video'])).line, /no ad playing/); assert.match((await run(['skipped'])).line, /did not react/); assert.equal((await run(['none'])).line, null);
});
test('skip the ad in his Chrome: the Apple Events switch is explained; Jarvis’s own window is used otherwise', async () => {
  const off = async () => { throw new Error('Executing JavaScript through AppleScript is turned off.'); };
  assert.equal(await skipAdNow({ run: off }), APPLE_EVENTS_HELP);
  assert.equal(await skipAdNow({ run: async () => 'notyoutube\n', own: async () => 'Skipped the ad.' }), 'Skipped the ad.');
  assert.match(await skipAdNow({ run: async () => 'notyoutube\n' }), /don’t see a YouTube video/);
});
test('what he stopped himself is not a failure', () => {
  let mem = null; const log = createFailLog({ load: () => mem, save: (v) => { mem = v; } });
  for (const why of ['Stopped by you', 'stopped', 'He said no']) { assert.equal(byHim(why), true); log.note('A job', why); }
  log.note('A message', 'Messages stopped responding'); assert.equal(log.today().length, 1);
  const now = Date.now(), text = buildWrapUp({ now, tasks: [{ id: 1, instruction: 'Book it', status: 'stopped', startedAt: now, source: 'chat' }] }).text; assert.doesNotMatch(text, /Failed today/);
});
