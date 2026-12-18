import test from 'node:test';
import assert from 'node:assert/strict';
import { createNotify } from '../integrations.mjs';
import { createNotices } from '../notices.mjs';

test('notify uses the app notification first and does not touch osascript', async () => {
  const sent = []; const notices = createNotices({ send: (m) => sent.push(m) });
  let ran = 0;
  const n = createNotify({ platform: 'darwin', exec: async () => { ran++; return { code: 0 }; }, native: ({ title, body }) => notices.post({ kind: 'note', ref: 'note', title, body }) });
  const r = await n({ title: 'Hi', text: 'There' });
  assert.equal(ran, 0); assert.equal(sent.length, 1); assert.equal(sent[0].type, 'notify_native'); assert.match(r, /Jarvis notification/);
  assert.equal(notices.resolve(sent[0].id).kind, 'note'); // a click resolves to a kind nothing acts on
});
test('when the app notification is unavailable the fallback runs and says it is a fallback that cannot be clicked', async () => {
  const notices = createNotices({ send: () => {} }); notices.result({ id: 'x', ok: false, reason: 'denied' });
  let ran = 0;
  const n = createNotify({ platform: 'darwin', exec: async () => { ran++; return { code: 0 }; }, native: (a) => notices.post({ kind: 'note', ref: 'note', title: a.title, body: a.body }) });
  const r = await n({ title: 'Hi', text: 'There' });
  assert.equal(ran, 1); assert.match(r, /fallback/); assert.match(r, /Script Editor/); assert.match(r, /can't be clicked/); assert.match(r, /read it aloud/);
});
