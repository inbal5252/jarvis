import test from 'node:test';
import assert from 'node:assert/strict';
import { START_RE, STOP_RE, stepsFrom, createWorkflowRecorder } from '../workflow.mjs';

test('phrases', () => {
  assert.equal(START_RE.exec('watch me and learn morning check')[1], 'morning check');
  assert.equal(START_RE.exec('Jarvis, start recording a workflow called "inbox zero".')[1], 'inbox zero');
  for (const s of ['stop recording', "that's it", 'done recording the workflow']) assert.match(s, STOP_RE, s);
  assert.doesNotMatch('stop the music', STOP_RE);
});
test('changes become steps, repeats folded', () => {
  const steps = stepsFrom([{ app: 'Safari', url: 'https://mail.google.com/mail/u/0/' }, { app: 'Safari', url: 'https://mail.google.com/mail/u/0/' }, { app: 'Notes', title: 'Daily' }]);
  assert.deepEqual(steps, ['open https://mail.google.com/mail/u/0/ in Safari', 'switch to Notes (the window “Daily”)']);
});
test('records, skips private windows and Jarvis, saves as a macro', async () => {
  const fronts = [{ app: 'Safari', url: 'https://a.com/' }, { app: '1Password', title: 'Vault' }, { app: 'Roamies' }, { app: 'Notes', title: 'Plan' }];
  let i = 0, saved;
  const r = createWorkflowRecorder({ front: async () => fronts[Math.min(i++, fronts.length - 1)], isPrivate: (f) => f.app === '1Password', save: async (n, s) => { saved = { n, s }; return 'Saved.'; }, everyMs: 5 });
  r.start('test');
  await new Promise((res) => setTimeout(res, 60));
  const out = await r.stop();
  assert.equal(saved.n, 'test');
  assert.deepEqual(saved.s, ['open https://a.com/ in Safari', 'switch to Notes (the window “Plan”)']);
  assert.match(out.say, /Saved/);
});
import { safeUrl } from '../workflow.mjs';
test('a kept address never holds a token', () => {
  assert.equal(safeUrl('https://a.com/reset?token=abc#x'), 'https://a.com/reset');
  assert.equal(safeUrl('https://www.youtube.com/watch?v=abc'), 'https://www.youtube.com/watch?v=abc');
});
test('the last window counts, and the time limit is said', async () => {
  const seq = [{ app: 'Safari', url: 'https://a.com/' }, { app: 'Notes', title: 'End' }]; let i = 0, saved; const notes = [];
  const r = createWorkflowRecorder({ front: async () => seq[Math.min(i++, 1)], save: async (n, s) => { saved = s; return 'Saved.'; }, note: (n) => notes.push(n), everyMs: 10_000, maxMs: 40 });
  r.start('test'); await new Promise((res) => setTimeout(res, 90));
  assert.equal(saved.length, 2); assert.match(notes[0], /10 minutes/);
});
