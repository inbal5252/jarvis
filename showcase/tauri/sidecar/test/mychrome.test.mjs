// His own Chrome: the sites learned from its history, the extension, the switch from the hidden browser, and tabs of Jarvis's own. Pretend browsers only.
import assert from 'node:assert/strict'; import { test } from 'node:test'; import os from 'node:os'; import path from 'node:path'; import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'; import { DatabaseSync } from 'node:sqlite';
import { chromeTime, createChromeSites, historyPath, readSites, siteOf } from '../chromesites.mjs';
import { createMyChrome, EXTENSION_ARGS, EXTENSION_ID, lookingAt, reveal, tokenFrom } from '../mychrome.mjs';
import { createWebPages } from '../webpages.mjs'; import { createChromeOnly } from '../webengine.mjs';

const tmp = () => mkdtempSync(path.join(os.tmpdir(), 'jarvis-mychrome-'));
function fakeHistory(rows, home = tmp(), now = Date.now()) {
  const file = historyPath('Profile 1', home); mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file); db.exec('CREATE TABLE urls (id INTEGER PRIMARY KEY, url TEXT, title TEXT, visit_count INTEGER, last_visit_time INTEGER)');
  const add = db.prepare('INSERT INTO urls (url, title, visit_count, last_visit_time) VALUES (?, ?, ?, ?)');
  for (const [url, n, daysAgo = 1] of rows) add.run(url, 'private title', n, chromeTime(now - daysAgo * 864e5));
  db.close(); return { file, home };
}
const ROWS = [['https://www.amazon.com/cart?x=secret', 2], ['https://smile.amazon.com/', 1], ['https://mail.google.com/mail/u/0', 9], ['https://www.google.com/search?q=private', 30], ['https://m.ynet.co.il/a', 3], ['https://rare.example/', 2], ['https://old.example/', 50, 120], ['http://192.168.1.1/', 40], ['chrome://settings', 9], ['http://localhost:3000/', 9]];

test('a site is remembered by its own name; Google’s products stay apart', () => {
  assert.equal(siteOf('https://m.shop.co.il/x'), 'shop.co.il'); assert.equal(siteOf('https://a.b.example.com'), 'example.com'); assert.equal(siteOf('https://docs.google.com/d/1'), 'docs.google.com'); assert.equal(siteOf('https://www.google.com'), 'google.com'); assert.equal(siteOf('file:///etc/passwd'), ''); assert.equal(siteOf('http://10.0.0.1'), '');
});
test('the History file: 3 or more visits in 90 days, host names only, the copy deleted, and only a number logged', async () => {
  const { file, home } = fakeHistory(ROWS), t = tmp();
  assert.deepEqual(await readSites(file, { tmp: t }), ['amazon.com', 'google.com', 'mail.google.com', 'ynet.co.il']); assert.deepEqual(readdirSync(t), []);
  let mem = null, on = true; const logs = [];
  const sites = createChromeSites({ load: () => mem, save: async (v) => { mem = v; }, profile: () => 'Profile 1', on: () => on, log: (k, v) => logs.push([k, v]), home, tmp: t });
  await sites.refresh(); assert.equal(sites.has('www.amazon.com'), true); assert.equal(sites.has('smile.amazon.com'), true); assert.equal(sites.has('mail.google.com'), true); assert.equal(sites.has('photos.google.com'), false);
  assert.doesNotMatch(JSON.stringify(mem), /secret|private|https?:/); assert.deepEqual(logs, [['chrome_sites', { ok: true, count: 4 }]]); assert.doesNotMatch(JSON.stringify(logs), /amazon|google|ynet/);
  on = false; assert.equal(sites.has('amazon.com'), false); await sites.clear(); assert.deepEqual(mem.hosts, []); await sites.refresh(true); assert.deepEqual(mem.hosts, []);
});
test('the extension and its code; AppleScript gets the address as an argument, never as script', async () => {
  const home = tmp(), mine = createMyChrome({ profile: () => 'Default', token: async () => 'abcdefghij0123456789_-AB', home });
  assert.equal(await mine.config(), null); mkdirSync(path.join(home, 'Library/Application Support/Google/Chrome/Default/Extensions', EXTENSION_ID), { recursive: true });
  const c = await mine.config(); assert.deepEqual(c.args, EXTENSION_ARGS('Default')); assert.ok(c.env.PLAYWRIGHT_MCP_EXTENSION_TOKEN);
  assert.equal(tokenFrom('PLAYWRIGHT_MCP_EXTENSION_TOKEN=abcdefghij0123456789_-AB\n'), 'abcdefghij0123456789_-AB'); assert.equal(tokenFrom('hello there'), null);
  let got; await reveal('https://a.test/"; do shell script "x', async (lines, args) => { got = { lines, args }; return 'ok'; }); assert.equal(got.args.length, 1); assert.doesNotMatch(got.lines.join(' '), /a\.test/);
  assert.equal(await lookingAt(async () => null), null);
});

const PAGE = '- link "Home" [ref=e1]\n- button "Add to cart" [ref=e2]\n- searchbox "Search" [ref=e3]';
const WALLS = { login: '- textbox "Email" [ref=e1]\n- textbox "Password" [ref=e2]\n- button "Continue" [ref=e3]', human: '- heading "Verify you are human" [ref=e1]\n- checkbox "Verify" [ref=e2]', empty: '' };
function rig({ words = '', wall = null, redirect = null, learned = [], extension = true, answers = true, looking = '', idleMs } = {}) {
  const r = { calls: [], logs: [], url: 'about:blank', revealed: [], closed: 0, opened: [], looking }, memory = createChromeOnly();
  const server = (engine) => ({ names: new Set(['navigate', 'snapshot', 'click', 'type', 'evaluate', 'tabs', 'close'].map((n) => `browser_${n}`)), close() { r.closed++; }, async call(name, a) {
    const n = name.slice(8); r.calls.push([engine, n, a]);
    if (n === 'navigate') r.url = engine === 'fast' && redirect ? redirect : a.url;
    if (n === 'tabs') return a.action === 'list' ? (answers ? `### Result\n- 0: (current) [T](${r.url})` : '### Error\nExtension did not connect') : '';
    if (n === 'snapshot') return `### Page\n- Page URL: ${r.url}\n- Page Title: T\n### Snapshot\n\`\`\`yaml\n${engine === 'fast' && wall ? WALLS[wall] : PAGE}\n\`\`\``;
    if (n === 'evaluate') return `### Result\n${a.function.startsWith('() =>') ? 'false' : JSON.stringify(JSON.stringify({ tag: 'button' }))}`;
    return '';
  } });
  r.w = createWebPages({ cli: import.meta.filename, dir: os.tmpdir(), patience: 0, memory, asked: () => words, learned: { has: (h) => learned.includes(h) }, idleMs,
    mine: { config: async () => (extension ? { args: EXTENSION_ARGS('Default'), env: { PLAYWRIGHT_MCP_EXTENSION_TOKEN: 't' } } : null), note() {} },
    lookingAt: async () => r.looking, reveal: async (u) => r.revealed.push(u),
    open: ({ args }) => { const engine = args.includes('--extension') ? 'his' : 'window'; r.opened.push(engine); const s = server(engine); s.begin = async () => s.names; return s; },
    fast: { installed: () => true, start: async () => server('fast') }, checkFetch: async () => ({ level: 'ok' }), ask: async () => 'No', isYes: (x) => x === 'Yes', log: (k, d) => r.logs.push([k, d]) });
  r.memory = memory; r.go = (steps, extra) => r.w.tool.execute({ steps }, extra ?? {}); r.used = (n) => r.calls.filter((c) => c[1] === n).map((c) => c[0]); r.engine = () => r.logs.filter((l) => l[0] === 'web_engine').at(-1)[1]; return r;
}
const OPEN = [{ do: 'open', url: 'shop.test' }];

test('a sign-in wall, a human check or an empty page: the same step in his Chrome, and the site is remembered', async () => {
  for (const [wall, why] of [['login', 'login'], ['human', 'human'], ['empty', 'empty']]) {
    const r = rig({ wall }), out = await r.go(OPEN); assert.deepEqual(r.used('navigate'), ['fast', 'his'], wall); assert.equal(r.memory.has('shop.test'), true); assert.equal(r.engine().why, why); assert.equal(r.engine().switched, true); assert.match(out, /opened shop\.test/);
    assert.equal(r.used('click').length, 0, 'no try at a check on the fast engine');
  }
  const r = rig({ redirect: 'https://accounts.shop.test/x' }); await r.go(OPEN); assert.equal(r.engine().why, 'login'); assert.deepEqual(r.used('navigate'), ['fast', 'his']);
});
test('on a site he uses, a press on something of his account goes to his Chrome first, with what was typed', async () => {
  const r = rig({ words: 'find the cheapest one', learned: ['shop.test'] }), out = await r.go([...OPEN, { do: 'type', on: 'e3', text: 'vacuum' }, { do: 'click', on: 'e2' }]);
  assert.deepEqual(r.used('type'), ['fast', 'his']); assert.deepEqual(r.used('click'), ['his']); assert.match(out, /pressed “Add to cart”/); assert.equal(r.engine().why, 'beyond-reading');
});
test('a background job stays hidden and takes its own words', async () => {
  const r = rig({ words: 'open something', learned: ['shop.test'] }); await r.go(OPEN, { words: 'compare vacuums', background: true }); assert.deepEqual(r.used('navigate'), ['fast']);
});
test('his Chrome: a tab of Jarvis’s own, shown only when he asked to see it', async () => {
  const r = rig({ words: 'open shop' }); await r.go(OPEN); assert.deepEqual(r.opened, ['his']); assert.deepEqual(r.revealed, ['https://shop.test']);
  const q = rig({ words: 'order it again', learned: ['shop.test'] }); await q.go(OPEN); assert.equal(q.revealed.length, 0);
});
test('he is on Jarvis’s tab and asks for something else in passing: a new tab', async () => {
  const r = rig({ words: 'order it again', learned: ['shop.test'] }); await r.go(OPEN); r.looking = 'https://shop.test'; await r.go(OPEN);
  assert.ok(r.calls.some((c) => c[1] === 'tabs' && c[2].action === 'new'));
});
test('no extension, or it does not answer: the steps are said once, and the separate window does the job', async () => {
  for (const o of [{ extension: false }, { answers: false }]) {
    const r = rig({ words: 'open shop', ...o }), out = await r.go(OPEN); assert.equal(r.opened.at(-1), 'window'); assert.match(out, /Add to Chrome/); assert.match(out, /opened shop/);
    assert.doesNotMatch(await r.go(OPEN), /Add to Chrome/);
  }
});
test('after 10 idle minutes Jarvis’s tabs close, but not while he is looking', async () => {
  const wait = () => new Promise((ok) => setTimeout(ok, 120)), r = rig({ words: 'open shop', idleMs: 30 }); r.looking = 'https://shop.test'; await r.go(OPEN); await wait();
  assert.equal(r.closed, 0); r.looking = ''; await wait(); assert.equal(r.closed, 1); assert.ok(r.calls.some((c) => c[1] === 'tabs' && c[2].action === 'close'));
});
test('no host is ever logged', async () => {
  for (const o of [{ wall: 'login' }, { words: 'open shop' }, {}]) { const r = rig(o); await r.go([...OPEN, { do: 'click', on: 'Nothing https://shop.test/x' }]); assert.doesNotMatch(JSON.stringify(r.logs), /shop\.test/); }
});
