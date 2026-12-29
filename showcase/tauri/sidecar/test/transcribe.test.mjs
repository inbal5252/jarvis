import test from 'node:test';
import assert from 'node:assert/strict';
import { START_RE, STOP_RE, createDictationTyper, createTranscribe } from '../transcribe.mjs';

test('start and stop phrases', () => {
  for (const s of ['start transcribing', 'Jarvis, start dictation mode.', 'transcribe mode on', 'please enter transcription mode']) assert.match(s, START_RE, s);
  for (const s of ['stop transcribing', 'Stop dictation.', 'transcribe mode off', 'Jarvis stop typing']) assert.match(s, STOP_RE, s);
  for (const s of ['start transcribing the meeting notes tomorrow', 'what is transcribe mode']) { assert.doesNotMatch(s, START_RE, s); assert.doesNotMatch(s, STOP_RE, s); }
});
test('off: nothing is used; on: pieces are pasted with a space; stop phrase ends it', async () => {
  const pasted = [], notes = [];
  const t = createTranscribe({ paste: async (x) => { pasted.push(x); return true; }, note: (n) => notes.push(n) });
  assert.equal(await t.handle('hello'), false);
  t.set(true);
  assert.equal(await t.handle('Dear Sam,'), true);
  assert.equal(await t.handle('see you soon'), true);
  assert.deepEqual(pasted, ['Dear Sam, ', 'see you soon ']);
  assert.equal(await t.handle('stop transcribing'), true);
  assert.equal(t.on(), false);
  assert.equal(pasted.length, 2);
});
test('private windows and card numbers are never typed', async () => {
  const pasted = [];
  const t = createTranscribe({ paste: async (x) => { pasted.push(x); return true; }, isPrivate: async () => true });
  t.set(true);
  await t.handle('my note');
  const u = createTranscribe({ paste: async (x) => { pasted.push(x); return true; } });
  u.set(true);
  await u.handle('4111 1111 1111 1111');
  assert.equal(pasted.length, 0);
  t.set(false); u.set(false);
});
test('the time limit really switches it off, and says so', async () => {
  const notes = [], changes = [];
  const t = createTranscribe({ paste: async () => true, note: (n) => notes.push(n), onChange: (on) => changes.push(on), maxMs: 15 });
  t.set(true);
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(t.on(), false); assert.deepEqual(changes, [true, false]); assert.match(notes.at(-1), /turned itself off/);
});
test('pieces are pasted one at a time, in order; an unknown window is refused', async () => {
  const out = []; let busy = 0;
  const t = createTranscribe({ paste: async (x) => { assert.equal(busy++, 0); await new Promise((r) => setTimeout(r, x.startsWith('one') ? 20 : 1)); busy--; out.push(x); return true; } });
  t.set(true);
  await Promise.all([t.handle('one'), t.handle('two'), t.handle('three')]);
  assert.deepEqual(out, ['one ', 'two ', 'three ']); t.set(false);
  const u = createTranscribe({ paste: async (x) => { out.push(x); return true; }, isPrivate: async () => { throw new Error('no helper'); } });
  u.set(true); await u.handle('four'); assert.equal(out.length, 3); u.set(false);
});

test('typed wherever the cursor is; pasted if that fails; the real reason, and his words on the clipboard, if both do', async () => {
  let clip = 'old', keyFail = '', typeFail = ''; const typed = [], logs = [];
  const clipboard = { info: async () => 'text', read: async () => clip, write: async (t) => { clip = t; return true; } };
  const go = createDictationTyper({ type: async (t) => { if (typeFail) throw new Error(typeFail); typed.push(t); }, clipboard, pasteKey: async () => { if (!keyFail) typed.push(clip); return keyFail; }, log: (k, d) => logs.push([k, d]), settleMs: 1 });
  assert.equal(await go('hello\nthere '), true); assert.deepEqual(typed, ['hello there ']); assert.equal(clip, 'old');
  typeFail = 'Unknown command'; assert.equal(await go('two '), true); assert.equal(typed[1], 'two '); assert.equal(clip, 'old', 'his clipboard is put back');
  keyFail = 'osascript is not allowed to send keystrokes'; const r = await go('three '); assert.match(r.say, /Command V.*Accessibility/); assert.doesNotMatch(r.say, /text box/); assert.equal(clip, 'three '); assert.match(logs[0][1].pasted, /not allowed/);
  typeFail = 'password-field'; clip = 'x'; assert.match((await go('four ')).say, /password/); assert.equal(clip, 'x');
  const notes = [], t = createTranscribe({ paste: async () => ({ say: 'Why.' }), note: (n) => notes.push(n) }); t.set(true); await t.handle('hi'); assert.equal(notes.at(-1), 'Why.'); t.set(false);
});
test('dictation keys: one take is typed with the same checks, whether or not transcribe mode is on', async () => {
  const pasted = [], notes = [];
  let secret = false;
  const t = createTranscribe({ paste: async (x) => { pasted.push(x); return true; }, note: (n) => notes.push(n), isPrivate: async () => secret });
  assert.equal(await t.once('see you at six'), true);
  assert.equal(t.on(), false, 'it does not turn the mode on');
  assert.equal(await t.once('stop transcribing'), true, 'the stop phrase is just words here');
  assert.deepEqual(pasted, ['see you at six ', 'stop transcribing ']);
  await t.once('my card is 4111 1111 1111 1111');
  secret = true;
  await t.once('hello');
  assert.equal(pasted.length, 2, 'no card number, and nothing into a window that holds passwords');
  assert.equal(notes.length, 2);
  assert.equal(await t.once('   '), true);
  assert.equal(pasted.length, 2);
});
