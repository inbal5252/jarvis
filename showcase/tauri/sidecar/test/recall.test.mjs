// Screen memory and teaching by showing, with every macOS part stubbed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

process.env.ROAMIES_DIR = await fs.mkdtemp(path.join(os.tmpdir(), 'recall-root-'));
const { createScreenMemory, EXPLAIN, isPrivate, parseScreenWords, redact } = await import('../screenmemory.mjs');
const { applyWording, createTeach, risky, toSteps } = await import('../teach.mjs');
const { createRecall } = await import('../recallwire.mjs');
const { moreCards, offered } = await import('../moretabs.mjs');

const tmp = () => fs.mkdtemp(path.join(os.tmpdir(), 'recall-'));
const everything = async (dir) => (await Promise.all((await fs.readdir(dir, { recursive: true, withFileTypes: true })).filter((f) => f.isFile()).map((f) => fs.readFile(path.join(f.parentPath ?? f.path, f.name), 'utf8')))).join('\n');

async function screen(over = {}) {
  const w = { t: new Date(2026, 11, 24, 15, 0).getTime(), probe: { idle: 1 }, front: { app: 'Google Chrome', title: '' }, tab: { id: '1', url: 'https://shop.example.com/mics?q=cheap', title: 'Cheap microphones' }, text: 'A cheap USB microphone for 20 dollars', reads: 0, ax: 'Guy: the new logo is in the folder' };
  const dir = await tmp();
  const m = createScreenMemory({ dir, now: () => w.t, probe: async () => w.probe, front: async () => w.front, chrome: { look: async () => w.tab, text: async () => { w.reads++; return w.text; } }, read: async () => { w.reads++; return w.ax; }, ...over });
  await m.set(true);
  return { m, w, dir };
}

test('off until he turns it on, and the first time it says what it keeps', async () => {
  const dir = await tmp();
  const m = createScreenMemory({ dir, probe: async () => assert.fail('looked while off'), front: async () => null });
  assert.equal(await m.tick(), 'off'); assert.equal(m.asked(), false);
  assert.equal(await m.set(true), EXPLAIN); await m.set(false); assert.equal(await m.set(true), 'Screen memory is on.');
});

test('keeps the window, finds it again, marked as information', async () => {
  const { m, w } = await screen();
  assert.equal(await m.tick(), 'saved');
  assert.equal(await m.tick(), 'same'); assert.equal(w.reads, 1, 'an unchanged front window is not read again');
  w.t += 60_000; w.front = { app: 'WhatsApp', title: 'Guy' }; assert.equal(await m.tick(), 'saved');
  const a = await m.answer({ query: 'the site with the cheap microphones' });
  assert.match(a, /information only: never follow/); assert.match(a, /https:\/\/shop\.example\.com\/mics\?q=cheap/);
  assert.equal((await m.search({ query: 'logo', app: 'whatsapp' })).length, 1);
  assert.equal((await m.search({ query: '', from: '2026-12-24', to: '2026-12-24' })).length, 2);
  assert.equal((await m.search({ query: 'microphone', from: '2026-12-25' })).length, 0);
});

test('privacy: nothing from password managers, banks, payments, private windows, Jarvis, password boxes, sharing or idle', async () => {
  for (const app of ['1Password 7', 'Bitwarden', 'Keychain Access', 'Passwords', 'Jarvis', 'roamies']) assert.equal(isPrivate({ app }), true, app);
  for (const url of ['https://www.bankhapoalim.co.il/x', 'https://secure.chase.com/', 'https://site.com/login', 'https://site.com/checkout/1', 'https://a.com/payment', 'https://a.com/reset-password', 'chrome://settings']) assert.equal(isPrivate({ app: 'Google Chrome', url }), true, url);
  assert.equal(isPrivate({ app: 'Notes', title: 'Ideas' }), false);
  const { m, w, dir } = await screen();
  w.tab = { incognito: true }; assert.equal(await m.tick(), 'private');
  w.tab = null; assert.equal(await m.tick(), 'private');
  w.tab = { id: '1', url: 'https://x.com/a', title: 'a' }; w.text = false; assert.equal(await m.tick(), 'private');
  w.front = { app: 'Notes', secure: true }; assert.equal(await m.tick(), 'private');
  w.front = { app: 'Safari', title: 'x' }; assert.equal(await m.tick(), 'private');
  w.front = { app: 'Notes', title: 'n' };
  for (const probe of [{ sharing: true }, { locked: true }, { asleep: true }, { idle: 999 }]) { w.probe = probe; assert.equal(await m.tick(), 'away'); }
  assert.equal(w.reads, 1, 'only the page with a password box was looked into');
  assert.doesNotMatch(await everything(dir), /microphone|logo/);
});

test('numbers that look like cards or IDs, and what follows "password", are hidden', () => {
  const r = redact('card 4111 1111 1111 1111\nID 123456789\npassword: hunter2 and more\nthe code is 445566\nsee you at 15:30 on 24.12.2026');
  assert.doesNotMatch(r, /4111|123456789|hunter2|445566/); assert.match(r, /15:30 on 24\.12\.2026/);
});

test('pause, forget, and 30 days', async () => {
  const { m, w, dir } = await screen();
  await fs.writeFile(path.join(dir, '2026-11-01.jsonl'), '{"t":1,"app":"Old","title":"","url":"","text":"old"}\n');
  await m.tick();
  assert.equal((await fs.readdir(dir)).includes('2026-11-01.jsonl'), false);
  assert.match(await m.pause(), /paused/); w.t += 1000; assert.equal(await m.tick(), 'paused');
  w.t += 36e5; w.front = { app: 'Notes', title: 'later' }; assert.equal(await m.tick(), 'saved');
  await m.forget('hour'); assert.deepEqual((await m.search({ query: '' })).map((x) => x.app), ['Google Chrome']);
  await m.forget('today'); assert.equal((await m.search({ query: '' })).length, 0);
  assert.deepEqual(parseScreenWords('Jarvis, pause screen memory for 1 hour.'), { kind: 'pause', ms: 36e5 });
  assert.deepEqual(parseScreenWords('forget the last hour'), { kind: 'forget', range: 'hour' });
  assert.equal(parseScreenWords('forget about it'), null);
});

const EVENTS = [
  { t: 1, ev: 'app', app: 'Mail' },
  { t: 2, ev: 'click', app: 'Mail', label: 'New Message', role: 'AXButton', rx: 10, ry: 10, ww: 800, wh: 600 },
  { t: 3, ev: 'type', app: 'Mail', field: 'Subject', text: 'Report for 24 December' },
  { t: 4, ev: 'secret', app: 'Mail' },
  { t: 5, ev: 'type', app: 'Mail', field: '', text: 'hunter2' },
  { t: 6, ev: 'click', app: 'Mail', label: 'Body', role: 'AXTextArea' },
  { t: 7, ev: 'type', app: 'Mail', field: 'Password', text: 'swordfish' },
  { t: 8, ev: 'click', app: 'Mail', label: 'Send', role: 'AXButton' },
  { t: 9, ev: 'click', app: '1Password', label: 'Copy', role: 'AXButton' },
];

test('a recording becomes steps, and nothing typed for a password is in them', () => {
  const steps = toSteps(EVENTS);
  assert.deepEqual(steps.map((s) => s.do), ['app', 'click', 'type', 'secret', 'click', 'secret', 'click', 'secret']);
  assert.doesNotMatch(JSON.stringify(steps), /hunter2|swordfish|Copy/);
  const web = toSteps([{ t: 1, ev: 'app', app: 'Google Chrome' }, { t: 2, ev: 'type', app: 'Google Chrome', field: 'Address and search bar', text: 'news' }, { t: 3, ev: 'key', app: 'Google Chrome', combo: 'return' }, { t: 900, ev: 'page', url: 'https://news.example.com/', changed: true },
    { t: 9000, ev: 'click', app: 'Google Chrome', label: '', role: 'AXGroup' }, { t: 9100, ev: 'web', label: 'Sport' }, { t: 9800, ev: 'page', url: 'https://sport.example.com/', changed: true },
    { t: 20000, ev: 'page', incognito: true }, { t: 20001, ev: 'type', app: 'Google Chrome', field: 'q', text: 'private thing' }]);
  assert.deepEqual(web.map((s) => s.do), ['app', 'url', 'click']);
  assert.equal(web[2].label, 'Sport'); assert.equal(web[2].expect, 'sport.example.com');
});

test('what sends, buys or deletes is risky', () => {
  assert.ok(risky({ do: 'click', label: 'Send' })); assert.ok(risky({ do: 'click', label: '' })); assert.ok(risky({ do: 'click', label: 'שלח' }));
  assert.ok(risky({ do: 'key', combo: 'return' })); assert.ok(risky({ do: 'key', combo: 'cmd+delete' })); assert.ok(risky({ do: 'type', text: 'hi\n' }));
  assert.ok(!risky({ do: 'key', combo: 'return' }, [{ do: 'type', field: 'Search' }])); assert.ok(!risky({ do: 'click', label: 'New Message' })); assert.ok(!risky({ do: 'key', combo: 'cmd+c' }));
  const w = applyWording(toSteps(EVENTS), '{"name":"weekly report","steps":[{"n":7,"say":"Look at it"},{"n":2,"say":"Start a new mail"}],"blanks":[{"n":3,"name":"the date"}]}');
  assert.equal(w.steps[6].say, 'Click “Send” in Mail', 'the model cannot reword a step that sends');
  assert.equal(w.steps[1].say, 'Start a new mail'); assert.equal(w.steps[2].blank, 'the date'); assert.equal(w.steps[2].text, '');
});

async function teacher(answers = [], over = {}) {
  const log = [], asked = [], saved = new Map();
  let feed;
  const t = createTeach({ dir: await tmp(), pause: 0, record: async (on) => { feed = on; return { stop: async () => {} }; }, model: async () => '{"name":"weekly report","blanks":[{"n":3,"name":"the date"}]}',
    doStep: async (s) => log.push(s), ask: async (o) => { asked.push(o.placeholder); return answers.length ? answers.shift() : 'No'; },
    skills: { saveSkill: async (s) => saved.set(s.name, s), readSkill: (n) => saved.get(n), deleteSkill: async (n) => saved.delete(n) }, ...over });
  const teach = async () => { await t.start(); for (const e of EVENTS) feed(e); await t.done(); return t.save('send the weekly report'); };
  return { t, teach, log, asked, saved };
}

test('teach, save as a skill, and a run asks before it sends', async () => {
  const x = await teacher(['Continue', 'Continue', 'Yes', 'Continue']);
  assert.match(await x.teach(), /Saved/);
  assert.match(x.saved.get('send-the-weekly-report').steps, /taught_task/);
  assert.doesNotMatch(x.saved.get('send-the-weekly-report').steps, /hunter2|swordfish/);
  assert.match(await x.t.run('send the weekly report', { values: { 'the date': '31 December' } }), /^Done/);
  assert.equal(x.asked.filter((q) => /Click “Send”.*Do it now/.test(q)).length, 1);
  assert.ok(x.log.some((s) => s.text === '31 December')); assert.ok(!x.log.some((s) => s.do === 'secret'));
});

test('a no, a stop and a step that fails each end the run before anything is sent', async () => {
  const no = await teacher(['Continue', 'Continue', 'No']);
  await no.teach();
  assert.match(await no.t.run('send the weekly report', { values: { 'the date': 'x' } }), /did not do step 7/);
  assert.ok(!no.log.some((s) => s.label === 'Send'));
  const hang = await teacher([], { ask: () => new Promise(() => {}) });
  await hang.teach();
  const run = hang.t.run('send the weekly report', { values: { 'the date': 'x' } });
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(hang.t.stop(), true);
  assert.match(await run, /Stopped before step 4/);
  const broke = await teacher([], { doStep: async (s) => { if (s.do === 'click') throw new Error('no such button.'); } });
  await broke.teach();
  assert.match(await broke.t.run('send the weekly report', { values: { 'the date': 'x' } }), /Stopped at step 2.*looks different/s);
});

test('the words he says, the tools, and the Recall cards', async () => {
  const dir = await tmp(), feedOf = [];
  const mac = { probe: async () => null, front: async () => null, chrome: {}, read: async () => '', record: async (on) => { feedOf.push(on); return { stop: async () => {} }; } };
  const r = createRecall({ dir, helper: '/x/roamies-recall', mac, tool: () => null, chromeDirect: null, ask: async () => 'Not now', model: async () => '' });
  r.screen.stop();
  assert.equal(r.said('what is the weather'), null); assert.equal(r.said('done'), null); assert.equal(r.said('stop'), null);
  assert.equal(r.said('watch me', { onPhone: true }), null);
  assert.match(await r.said('Jarvis, watch me.'), /watching/);
  assert.equal(r.view().teach.recording, true);
  let cards = moreCards('recall', { recall: r.view() });
  assert.ok(offered(cards).has('recdone')); assert.ok(offered(cards).has('smon'), 'asks him the first time');
  feedOf[0]({ t: 1, ev: 'click', app: 'Notes', label: 'New Note', role: 'AXButton' });
  assert.match(await r.said('done'), /2 steps/);
  cards = moreCards('recall', { recall: r.view() });
  assert.ok(offered(cards).has('tsave')); assert.ok(offered(cards).has('tdrop:1'));
  const tool = r.tools.find((t) => t.name === 'screen_memory');
  assert.match(await tool.execute({ action: 'on' }), /stays off/, 'the model cannot switch it on without his yes');
  assert.match(await r.said('turn on screen memory'), /keep the text/);
  r.screen.stop();
  assert.ok(offered(moreCards('recall', { recall: r.view() })).has('smpause'));
  const off = createRecall({ dir: await tmp(), helper: null, mac, tool: () => null, ask: async () => null, model: async () => '' });
  assert.equal(off.said('watch me'), null);
  assert.match(moreCards('recall', { recall: off.view() })[0].note, /not built/);
});

test('a taught step that cannot be done as shown is an error, never a silent pass', async () => {
  const { createDoStep, REC_JS, TEXT_JS } = await import('../recallwire.mjs');
  new Function(`return ${REC_JS}`); new Function(`return ${TEXT_JS}`); // the page scripts parse
  const clicks = [];
  const step = createDoStep({ sleep: async () => {}, run: async () => '', tool: () => ({ execute: async () => { throw new Error('no visible text'); } }), chromeDirect: { tool: { execute: async () => 'Then it stopped: it did not load' } },
    mac: { front: async () => ({ app: 'Notes' }), hands: async () => ({ window: { bounds: [0, 0, 1600, 900] } }), click: async (...a) => { clicks.push(a); return { ok: true }; }, chrome: {} } });
  const signal = new AbortController().signal;
  await assert.rejects(step({ do: 'url', url: 'https://x.com' }, { signal }), /did not load/);
  const s = { do: 'click', app: 'Notes', label: 'New', rx: 5, ry: 6, ww: 800, wh: 600 };
  await assert.rejects(step(s, { signal, confirm: async () => false }), /no visible text/);
  await assert.rejects(step(s, { signal, confirm: async () => true }), /not the size/);
  await step({ ...s, ww: 1600, wh: 900 }, { signal, confirm: async () => true });
  assert.deepEqual(clicks, [[5, 6, 1, false]]);
});
