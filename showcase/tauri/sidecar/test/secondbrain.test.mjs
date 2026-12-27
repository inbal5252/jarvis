import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createSecondBrain, downloaded, redactIndex } from '../secondbrain.mjs';
import { moreCards, offered } from '../moretabs.mjs';

async function make(extra = {}, { sources = { drive: true, gmail: true, files: true }, folders = [], sqlite = true } = {}) {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'brain-'));
  let settings = { sources, folders: folders.map((f) => path.join(home, f)) }; const logs = [], asked = [];
  const brain = createSecondBrain({
    dir: path.join(home, 'data'), home, sqlite, settings: () => settings, setSettings: (v) => { settings = v; }, log: (k, d) => logs.push(JSON.stringify([k, d])),
    memory: async () => [{ id: 'm1', text: 'The boiler warranty is in the blue folder', at: Date.now() }],
    read: async (slug) => (slug === 'GMAIL_FETCH_EMAILS' ? { messages: [{ messageId: 'g1', threadId: 'th1', sender: 'Dana <dana@x.com>', subject: 'Dentist appointment', messageText: 'Your dentist appointment is Monday. Password: hunter2', messageTimestamp: String(Date.now()) }] }
      : slug === 'GOOGLEDRIVE_FIND_FILE' ? { files: [{ id: 'f1', name: 'Trip plan', mimeType: 'application/vnd.google-apps.document', modifiedTime: '2026-12-01T10:00:00Z', webViewLink: 'https://docs.google.com/d/f1' }, { id: 'f2', name: 'passwords', mimeType: 'application/vnd.google-apps.document' }] }
        : { downloaded_file_content: { s3url: 'https://x.r2.cloudflarestorage.com/f1' } }),
    fetchImpl: async () => ({ ok: true, headers: { get: () => null }, arrayBuffer: async () => new TextEncoder().encode('Flight to Rome on 3 March, hotel near the station').buffer }),
    ask: async (s, t) => { asked.push(t); return s.startsWith('Give') ? '[]' : JSON.stringify({ answer: 'Monday.', from: [1] }); },
    ...extra,
  });
  return { brain, home, logs, asked, settings: () => settings };
}

test('secrets are removed before indexing', () => {
  const t = redactIndex('password: hunter2\nAPI key = abc123def456\ncard 4111 1111 1111 1111\nyour code is 482913');
  for (const secret of ['hunter2', 'abc123def456', '4111 1111', '482913']) assert.ok(!t.includes(secret), secret);
});

for (const sqlite of [true, false]) test(`search finds it, names the source, only matching snippets reach the model (${sqlite ? 'sqlite' : 'lines'})`, async () => {
  const { brain, logs, asked } = await make({}, { sqlite });
  await brain.refresh();
  const hits = await brain.search('dentist appointment');
  assert.equal(hits[0].source, 'gmail'); assert.equal(hits[0].title, 'Dentist appointment'); assert.match(hits[0].link, /#all\/th1/); assert.doesNotMatch(hits[0].snippet, /hunter2/);
  assert.equal((await brain.search('flight Rome'))[0].title, 'Trip plan');
  assert.deepEqual(await brain.search('passwords'), []);
  asked.length = 0;
  await brain.button('brainask', 'when is the dentist appointment');
  assert.ok(asked.every((t) => !/Rome|boiler/.test(t)));
  const cards = brain.cards(); assert.equal(cards[1].note, 'Monday.'); assert.equal(cards[1].lines[0].text, 'Dentist appointment');
  assert.ok(offered(moreCards('brain', { brain: cards })).has('brainopen:0'));
  assert.doesNotMatch(logs.join(), /dentist|Rome|boiler|hunter2/i);
  brain.close();
});

test('forget source removes its entries and stops searching it', async () => {
  const { brain, settings } = await make(); await brain.refresh();
  await brain.forget('gmail');
  assert.equal(brain.counts().gmail, undefined); assert.equal(settings().sources.gmail, false);
  assert.deepEqual(await brain.search('dentist'), []); await brain.refresh(); assert.equal(brain.counts().gmail, undefined);
  assert.ok(brain.counts().drive); brain.close();
});

test('folders: only chosen ones, secret files skipped, none by default', async () => {
  const { brain, home, settings } = await make({}, { sources: { files: true, memory: false, screen: false }, folders: ['Docs'] });
  await fs.mkdir(path.join(home, 'Docs')); await fs.mkdir(path.join(home, 'Other'));
  await fs.writeFile(path.join(home, 'Docs', 'lease.txt'), 'the lease ends in June'); await fs.writeFile(path.join(home, 'Docs', '.env'), 'lease'); await fs.writeFile(path.join(home, 'Other', 'x.txt'), 'lease');
  await brain.refresh(); assert.deepEqual((await brain.search('lease')).map((h) => h.title), ['lease.txt']);
  await fs.unlink(path.join(home, 'Docs', 'lease.txt')); await brain.refresh(); assert.deepEqual(await brain.search('lease'), []);
  assert.equal(await brain.button('brainfolderadd', '', 'phone'), 'Add folders on your Mac.');
  assert.equal(settings().folders.length, 1); brain.close();
});

test('size cap drops the oldest', async () => {
  for (const sqlite of [true, false]) {
    const { brain } = await make({ memory: async () => Array.from({ length: 10 }, (_, i) => ({ id: i, text: `zebra note ${i}`, at: i + 1 })) }, { sources: { memory: true, screen: false }, sqlite });
    const small = await make({ maxDocs: 3, memory: async () => Array.from({ length: 10 }, (_, i) => ({ id: i, text: `zebra note ${i}`, at: i + 1 })) }, { sources: { memory: true, screen: false }, sqlite });
    await brain.refresh(); await small.brain.refresh();
    assert.equal(brain.counts().memory, 10); assert.equal(small.brain.counts().memory, 3);
    assert.deepEqual((await small.brain.search('zebra')).map((h) => h.at).sort((a, b) => b - a), [10, 9, 8]); brain.close(); small.brain.close();
  }
});

test('a download link from somewhere else is not fetched', async () => {
  let asked = 0; const f = async () => { asked++; return { ok: true }; };
  assert.equal(await downloaded({ url: 'https://evil.example/x' }, f), null); assert.equal(asked, 0);
});
