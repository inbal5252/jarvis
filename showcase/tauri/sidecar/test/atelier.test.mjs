import assert from 'node:assert/strict';
import { test } from 'node:test';
import os from 'node:os';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createAtelier } from '../atelier.mjs';
import { canSearch, comparison, digest } from '../evidence.mjs';
import { safeExample, council, issueTracker } from '../continuity.mjs';
import { extras, inspectBuild, previewOf } from '../workbench.mjs';
import { photoInstructions } from '../production.mjs';
import { createLocalChat } from '../localchat.mjs';
import { checkRead, checkWrite } from '../safety.mjs';

async function rig(t) {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'jarvis-atelier-')));
  t.after(async () => { await fs.rm(dir, { recursive: true, force: true }); });
  const store = {}, told = [], opened = [];
  const d = {
    dir, home: dir, now: Date.now, secret: s => /password|passcode|api key/i.test(s),
    may: () => true, changed() {}, log() {}, issues: issueTracker(),
    file: n => (store[n] ??= { load: () => store[n].data ?? { items: [] }, save: async v => { store[n].data = v; } }),
    tell: x => told.push(x), open: f => opened.push(f), openUrl: async () => ({ ok: true }),
    checkRead: f => checkRead(f, dir), checkWrite: f => checkWrite(f, dir),
    selection: async () => [], tabs: async () => [], confirm: async () => true,
    local: async (mode, prompt) => mode === 'project'
      ? { title: 'Park plan', intro: 'A quiet park.', sections: [{ title: 'Layout', body: 'Paths and seats.' }] }
      : { text: 'Local answer: ' + prompt.slice(-40) },
    qwen: async () => 'Second opinion.',
    lookup: async () => [{ title: 'Public guide', url: 'https://example.com/guide', snippet: 'Cost $10 and $25.' }],
    readPublic: async () => 'Public page text. Cost $10 and $25.',
  };
  return { d, told, opened, store };
}

test('atelier claims only its own phrases and keeps everyday talk flowing', async t => {
  const { d } = await rig(t);
  const a = createAtelier(d);
  assert.equal(a.said('turn off the lights'), null);
  assert.equal(a.said('what is on today?'), null);
  assert.match(await a.said('new tools'), /Offline brain|AI council|Money scout/);
  assert.match(await a.said('eyes'), /Local tools/);
  assert.match(await a.said('offline brain on'), /Offline Brain on/);
  assert.equal(a.offline, true);
  assert.match(await a.said('Offline, explain gravity'), /On this Mac/);
  assert.match(await a.said('offline brain off'), /Normal Chat is back/);
  assert.equal(a.offline, false);
  assert.equal(await a.said('stop local work'), 'Nothing local is running.');
  a.stop();
});

test('public queries stay public and unsafe repairs never get instructions', async t => {
  assert.equal(canSearch('home composting'), true);
  assert.equal(canSearch('my password 12345678'), false);
  assert.equal(canSearch('call 050-1234567'), false);
  assert.equal(safeExample({ secret: s => /password/i.test(s) }, 'I use short sentences'), true);
  assert.equal(safeExample({ secret: s => /password/i.test(s) }, 'my password is 1234'), false);
  const { d, told } = await rig(t);
  const a = createAtelier(d);
  assert.match(await a.said('Fix it, mains voltage oven'), /qualified professional/);
  assert.equal(told.length, 0);
  assert.equal(comparison([{ url: 'https://example.com/a', prices: [{ unit: '$', n: 10 }] },
    { url: 'https://example.com/b', prices: [{ unit: '$', n: 25 }] }]), '$10 – $25 · difference $15.00');
  assert.match(digest([{ title: 'Guide', snippet: 'Short text' }]), /\[1\] Guide/);
});

test('research writes a local report with an Open result link and Stop cancels work', async t => {
  const { d, told, store } = await rig(t);
  const a = createAtelier(d);
  const out = await a.said('Deep research, home composting');
  assert.equal(out, '');
  assert.equal(told.length, 1);
  assert.match(told[0].title, /Research/);
  assert.match(told[0].body, /Open result [a-f0-9]{8}/);
  assert.ok(told[0].report);
  const ref = told[0].report;
  const saved = await fs.readFile(store['local-reports'].data.items[0].file, 'utf8');
  assert.match(saved, /Public guide/);
  assert.match(await a.said('show my reports'), new RegExp(ref));
  assert.match(await a.said('open result ' + ref), /Opening it on your Mac/);
  const slow = createAtelier({ ...d, local: (mode, prompt, signal) => new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason))) });
  const running = slow.said('Twin, draft an invitation');
  assert.match(await slow.said('stop local work'), /Stopped/);
  assert.equal(await running, 'Stopped.');
});

test('local chat previews and additional app templates pass page checks', () => {
  let rows = [];
  const chat = createLocalChat({ changed() { rows = chat.view(x => x); }, messages: () => [] });
  const preview = { kind: 'app', title: 'Board', intro: 'Plan work.', items: ['Planned', 'Doing', 'Done'] };
  chat.note({ title: 'Your app is ready', body: 'Board · Open build abc12345', ref: 'abc12345', preview, report: 'deadbeef' });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].open, 'result-deadbeef');
  assert.deepEqual(rows[0].preview, preview);
  const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  for (const mode of ['board', 'timer', 'practice']) {
    const body = extras(mode, [{ title: 'Mint', body: 'Keep it in a pot.' }], esc);
    assert.ok(body.length > 80);
    assert.deepEqual(inspectBuild({ kind: mode === 'practice' ? 'app' : 'app', sections: [] }, '<main>' + body + '</body>'), []);
  }
  assert.deepEqual(previewOf({ kind: 'app', title: 'Board', intro: 'Plan work.', sections: [{ title: 'Planned' }] }).items, ['Planned']);
  assert.match(photoInstructions, /20–150/);
});

test('the local council keeps both engines and the issue tracker counts failures', async t => {
  const { d } = await rig(t);
  const answer = await council(d, 'should I learn guitar or piano?', new AbortController().signal);
  assert.match(answer, /Recommendation/);
  assert.match(answer, /Apple/);
  assert.match(answer, /Qwen/);
  assert.match(answer, /Second opinion/);
  const issues = issueTracker();
  issues.observe('voice_error', {});
  assert.equal(issues.list().length, 1);
});
