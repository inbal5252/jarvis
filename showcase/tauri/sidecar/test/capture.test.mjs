// Feature 1, quick capture: the phrase route (whole utterance, no model), saving through knowledge.mjs with a timestamp and the front app,
// finding, listing and deleting notes, secrets refused or redacted, one-time yes only for deleting more than one. Everything faked.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'roamies-capture-test-'));
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
const { parseNoteCommand, createCapture } = await import('../capture.mjs');
const { createKnowledge } = await import('../knowledge.mjs');

// ---- the phrase route
const p = parseNoteCommand;
assert.deepEqual(p('note this: buy oat milk'), { kind: 'save', text: 'buy oat milk' });
assert.deepEqual(p('Note: Call the plumber on Monday.'), { kind: 'save', text: 'Call the plumber on Monday.' });
assert.deepEqual(p('Hey Jarvis, note this down: the API is flaky'), { kind: 'save', text: 'the API is flaky' });
assert.deepEqual(p('quick note: the gate code is in the blue folder'), { kind: 'save', text: 'the gate code is in the blue folder' });
assert.deepEqual(p('Quick note, Dana prefers mornings'), { kind: 'save', text: 'Dana prefers mornings' });
assert.deepEqual(p('jot down: the build broke on Friday'), { kind: 'save', text: 'the build broke on Friday' });
assert.deepEqual(p('make a note: call the plumber'), { kind: 'save', text: 'call the plumber' });
assert.deepEqual(p('note that: the build broke'), { kind: 'save', text: 'the build broke' });
// must NOT be captured: they are requests (or facts and reminders for the memory tools), not a note command
for (const no of ['remember that the gate code is in the blue folder', 'remember that I need to call Dana tomorrow at 5', 'remember that my wife is called Dana', 'make a note that Dana prefers mornings', 'note that the build broke on Friday',
  'note this file is broken can you fix it', "Note that I'm using Gmail so draft a reply to Dana", 'note this down for me please', 'jot down the numbers and send them to Sam', 'quick note about the budget would be nice', 'note: ', 'jot down:'])
  assert.equal(p(no), null, `not captured: ${no}`);
for (const no of ['note', 'note this', 'remember that', 'remember to call mom', 'do you remember that song?', 'notebook sales are up', 'note taking apps are good', 'take a note', 'I want to note that this is long', '', null, undefined, 'remember that?', 'remember that'])
  assert.equal(p(no), null, `not a capture: ${no}`);
assert.deepEqual(p('what did I note about the plumber?'), { kind: 'find', query: 'the plumber' });
assert.deepEqual(p('What did I note down about kayaks'), { kind: 'find', query: 'kayaks' });
assert.deepEqual(p('find my notes about budget'), { kind: 'find', query: 'budget' });
assert.deepEqual(p('list my notes'), { kind: 'list' });
assert.deepEqual(p('show me my notes'), { kind: 'list' });
assert.deepEqual(p('delete that note'), { kind: 'delete' });
assert.deepEqual(p('Delete the last note.'), { kind: 'delete' });
assert.deepEqual(p('delete all my notes'), { kind: 'deleteAll' });
assert.deepEqual(p('clear my notes'), { kind: 'deleteAll' });
assert.equal(p('delete the file notes.txt'), null);
assert.equal(p('what is a note in music?'), null);
assert.equal(p('x'.repeat(2500).replace(/^/, 'note: ')), null, 'a note over the cap is not captured silently cut');

// ---- saving, finding, listing, deleting
let t = Date.UTC(2026, 11, 17, 9, 30);
const knowledge = createKnowledge({ dir: path.join(TMP, 'k'), embed: null, home: TMP, now: () => t });
await knowledge.remember({ text: 'Loves kayak trips', source: 'fact' }); // not a note: never listed as one
const logs = [];
let front = 'Xcode';
const cap = createCapture({ knowledge, userName: 'Inbal', front: async () => front, project: () => 'everyday', now: () => t, log: (k, v) => logs.push([k, v]) });

let r = await cap.handle('note this: buy oat milk');
assert.equal(r.handled, true);
assert.match(r.say, /^Noted/);
assert.ok(r.say.length < 60, 'a short confirmation');
let notes = await knowledge.list({ source: 'note' });
assert.equal(notes.length, 1);
assert.equal(notes[0].text, 'buy oat milk');
assert.equal(notes[0].at, t, 'timestamped');
assert.ok(notes[0].tags.includes('app:Xcode'), 'the front app is context');
assert.ok(!JSON.stringify(notes[0]).includes('title'), 'no window titles, no screen content');
assert.ok(logs.every(([, v]) => !JSON.stringify(v).includes('oat')), 'user text is never logged');

t += 60_000; front = '';
r = await cap.handle('quick note: Dana prefers mornings');
assert.match(r.say, /^Noted/);
notes = await knowledge.list({ source: 'note' });
assert.equal(notes.length, 2);
assert.equal(notes[0].text, 'Dana prefers mornings', 'newest first');
assert.ok(!notes[0].tags.some((x) => x.startsWith('app:')), 'no app known: no app tag');

// a workspace project is context too
const inProj = createCapture({ knowledge, userName: 'Inbal', front: async () => 'Figma', project: () => 'nudigo', now: () => t });
t += 1000;
await inProj.handle('note: ship the onboarding copy');
assert.ok((await knowledge.list({ source: 'note' }))[0].tags.includes('project:nudigo'));
await knowledge.forget((await knowledge.list({ source: 'note' }))[0].id);

// finding: only notes, never facts or files
r = await cap.handle('what did I note about oat milk?');
assert.match(r.say, /buy oat milk/);
r = await cap.handle('what did I note about kayak');
assert.match(r.say, /nothing|no notes/i, 'a fact is not a note');
r = await cap.handle('list my notes');
assert.match(r.say, /2 notes/);
assert.match(r.say, /Dana prefers mornings/);

// delete that note: the single one just found or saved
await cap.handle('note this: temporary thing');
r = await cap.handle('delete that note');
assert.match(r.say, /deleted/i);
assert.equal((await knowledge.list({ source: 'note' })).length, 2);
r = await cap.handle('delete that note');
assert.match(r.say, /which note/i, 'nothing in mind: asks instead of guessing');
assert.equal((await knowledge.list({ source: 'note' })).length, 2);
// after a list of several, "that note" is ambiguous
await cap.handle('list my notes');
r = await cap.handle('delete that note');
assert.match(r.say, /which note/i);

// delete all: one-time yes
assert.equal(cap.matches('yes'), false, 'a plain yes is not ours when nothing is pending');
assert.deepEqual(await cap.handle('yes'), { handled: false });
r = await cap.handle('delete all my notes');
assert.match(r.say, /2 notes/);
assert.match(r.say, /yes/i);
assert.equal((await knowledge.list({ source: 'note' })).length, 2, 'nothing deleted before the yes');
assert.equal(cap.matches('yes'), true);
r = await cap.handle('hello there');
assert.equal(r.handled, false, 'anything else drops the pending delete');
assert.equal((await knowledge.list({ source: 'note' })).length, 2);
assert.deepEqual(await cap.handle('yes'), { handled: false }, 'and the yes no longer counts');
await cap.handle('delete all my notes');
r = await cap.handle('yes');
assert.match(r.say, /deleted 2 notes/i);
assert.equal((await knowledge.list({ source: 'note' })).length, 0);
assert.equal((await knowledge.search('kayak', { mode: 'keyword' })).length, 1, 'facts untouched');
// a yes that comes too late
await cap.handle('note: one'); await cap.handle('note: two');
await cap.handle('delete all my notes');
t += 120_000;
assert.equal(cap.matches('yes'), false, 'the pending delete expires');
assert.equal((await cap.handle('yes')).handled, false);
assert.equal((await knowledge.list({ source: 'note' })).length, 2);
// "no" cancels
await cap.handle('delete all my notes');
r = await cap.handle('no');
assert.equal(r.handled, true);
assert.match(r.say, /keep/i);
assert.equal((await knowledge.list({ source: 'note' })).length, 2);
// a single note is deleted without a yes ("delete all" with one note is not "more than one")
await cap.handle('delete that note'); // clears nothing: list was ambiguous
await knowledge.forget((await knowledge.list({ source: 'note' }))[0].id);
r = await cap.handle('delete all my notes');
assert.match(r.say, /deleted 1 note\b/i);
assert.equal(cap.matches('yes'), false);

// ---- secrets: never stored
for (const secret of ['note this: my password is hunter2hunter2', 'note: card 4111 1111 1111 1111', 'quick note: my api key is AIzaSyA1234567890abcdefghijklmnop']) {
  r = await cap.handle(secret);
  assert.equal(r.handled, true);
  assert.match(r.say, /did not|didn't|not save/i, secret);
  assert.ok(!/hunter2|4111|AIza/.test(r.say), 'the secret is not echoed back');
  assert.ok(r.record && !/hunter2|4111|AIza/.test(r.record), 'what goes into the chat history holds no secret');
}
assert.equal((await knowledge.list({ source: 'note' })).length, 0, 'nothing secret was stored');
// a token inside a longer note: redacted, the rest is kept
r = await cap.handle('note: staging uses ghp_abcdefghijklmnopqrstuvwxyz0123456789 for deploys');
const kept = (await knowledge.list({ source: 'note' }))[0];
if (kept) { assert.ok(!kept.text.includes('ghp_abc'), 'redacted'); assert.match(r.say, /left .* out|redact/i); }
else assert.match(r.say, /did not|didn't|not save/i);

// ---- the same words within a minute are one note (a Live model's own save, or the route twice)
{
  const k2 = createKnowledge({ dir: path.join(TMP, 'k2'), embed: null, home: TMP, now: () => t });
  const c2 = createCapture({ knowledge: k2, userName: 'Inbal', now: () => t });
  await c2.handle('note: Buy  Oat milk!');
  r = await c2.handle('note: buy oat milk');
  assert.match(r.say, /^Noted/);
  assert.equal((await k2.list({ source: 'note' })).length, 1, 'normalised text within 60 s is one note');
  await k2.remember({ text: 'Call the bank', source: 'fact' }); // a model's own save of the same words (a fact)
  await c2.handle('note: call the bank');
  assert.equal((await k2.list({ source: 'note' })).length, 1, 'a fact saved by the model a moment ago counts');
  t += 61_000;
  await c2.handle('note: buy oat milk');
  assert.equal((await k2.list({ source: 'note' })).length, 2, 'a minute later it is a new note');
}
// remember_fact does not write what the route just saved
{
  const { recentDuplicate } = await import('../capture.mjs');
  const k3 = createKnowledge({ dir: path.join(TMP, 'k3'), embed: null, home: TMP, now: () => t });
  await k3.remember({ text: 'Dana prefers mornings', source: 'note' });
  assert.equal(await recentDuplicate(k3, 'dana PREFERS mornings.', t + 1000), true);
  assert.equal(await recentDuplicate(k3, 'something else', t + 1000), false);
  assert.equal(await recentDuplicate(k3, 'Dana prefers mornings', t + 90_000), false);
}
// ---- failures are said, not hidden
const full = createCapture({ knowledge: { remember: async () => ({ ok: false, reason: 'My memory is full (5000 items).' }), list: async () => [], search: async () => [], forget: async () => false }, userName: 'Inbal', front: async () => null });
r = await full.handle('note: anything');
assert.match(r.say, /memory is full/);
assert.ok(!/^Noted/.test(r.say), 'never claims a save that did not happen');
const broken = createCapture({ knowledge: { remember: async () => { throw new Error('disk'); }, list: async () => [], search: async () => [], forget: async () => false }, userName: 'Inbal', front: async () => { throw new Error('no front'); } });
r = await broken.handle('note: anything');
assert.match(r.say, /could not|couldn't/i);
// no knowledge at all
r = await createCapture({ knowledge: null, userName: 'Inbal' }).handle('note: x');
assert.match(r.say, /could not|couldn't|not available/i);
// a front lookup that hangs does not hold up the note
const slow = createCapture({ knowledge, userName: 'Inbal', front: () => new Promise(() => {}), frontMs: 30 });
const t0 = Date.now(); r = await slow.handle('note: slow front'); assert.ok(Date.now() - t0 < 1500); assert.match(r.say, /^Noted/);

// ---- the wiring in sidekick.mjs: one funnel (enqueue) for voice, bar and chat, and Live's heard-hook; never a model turn for a handled phrase
const side = fs.readFileSync(new URL('../sidekick.mjs', import.meta.url), 'utf8');
const body = (a, b) => { const i = side.indexOf(a), j = side.indexOf(b, i + 1); assert.ok(i >= 0 && j > i, a); return side.slice(i, j); };
assert.match(side, /import \{[^}]*createCapture[^}]*\} from '.\/capture.mjs'/);
assert.match(body('function enqueue(', '// The welcome tour'), /captureRoute\(text[^\n]*return running/, 'enqueue routes the phrase before the model');
assert.match(body('function liveHeardHook(', 'tools.push(...agents.tools)'), /captureRoute\(h/, "Live's transcript is routed too");
const route = body('function captureRoute(', '// Focus blocks (focusblock.mjs)');
assert.doesNotMatch(route, /enqueue\(/, 'a note never becomes a model turn');
assert.doesNotMatch(route, /logLine\([^)]*(text|\.say)\b/, 'user text is never logged');
console.log('capture ok');
