import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAppleWrite, createAppleWrite } from '../applewrite.mjs';

test('only when the Apple app is named', () => {
  assert.deepEqual(parseAppleWrite('add milk to Apple Reminders'), { app: 'reminders', text: 'milk' });
  assert.deepEqual(parseAppleWrite('Jarvis, add to the Reminders app: call Dana tomorrow.'), { app: 'reminders', text: 'call Dana tomorrow' });
  assert.deepEqual(parseAppleWrite('new note in Apple Notes: gate code ideas'), { app: 'notes', text: 'gate code ideas' });
  assert.deepEqual(parseAppleWrite('save the wifi plan to my Apple Notes'), { app: 'notes', text: 'the wifi plan' });
  for (const s of ['remind me to buy milk', 'note this: buy milk', 'open Apple Notes', 'what is in Apple Reminders']) assert.equal(parseAppleWrite(s), null, s);
});
test('the text is an argument, never part of the script', async () => {
  let got;
  const w = createAppleWrite({ platform: 'darwin', execFile: (cmd, args, o, cb) => { got = args; cb(null, '', ''); } });
  const r = await w({ app: 'reminders', text: 'x" & do shell script "rm -rf ~' });
  assert.equal(r.ok, true);
  assert.equal(got.at(-1), 'x" & do shell script "rm -rf ~');
  assert.ok(!got.slice(0, -2).some((a) => a.includes('rm -rf')));
});
test('no permission gives the steps', async () => {
  const w = createAppleWrite({ platform: 'darwin', execFile: (c, a, o, cb) => cb(new Error('x'), '', 'Not authorized to send Apple events (-1743)') });
  assert.match((await w({ app: 'notes', text: 'hi' })).say, /Automation/);
});
