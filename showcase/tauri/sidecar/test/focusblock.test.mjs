// Feature 1, focus blocks: the phrase route, the quiet state (held notifications, urgent exceptions, summary at the end), persistence across a
// restart, and automatic blocks from calendar events named "focus". Everything faked; the clock is a variable.
import assert from 'node:assert/strict';
import fs from 'node:fs';
const { parseFocusCommand, parseDuration, createFocusQuiet, focusEventNow, summaryLine, DEFAULT_ON_MIN } = await import('../focusblock.mjs');

// ---- durations
for (const [s, m] of [['45 minutes', 45], ['45 min', 45], ['an hour', 60], ['1 hour', 60], ['two hours', 120], ['1.5 hours', 90], ['half an hour', 30], ['an hour and a half', 90], ['90 minutes', 90], ['1 hour 30 minutes', 90], ['forty five minutes', 45], ['the next hour', 60], ['twenty minutes', 20]])
  assert.equal(parseDuration(s), m, s);
for (const s of ['', 'a while', 'the weekend', 'banana', 'minutes']) assert.equal(parseDuration(s), null, s);

// ---- the phrase route: the whole utterance
const p = parseFocusCommand;
assert.deepEqual(p('focus for 45 minutes'), { kind: 'start', minutes: 45, task: '' });
assert.deepEqual(p('Hey Jarvis, focus for an hour.'), { kind: 'start', minutes: 60, task: '' });
assert.deepEqual(p('focus for 30 minutes on the Q4 report'), { kind: 'start', minutes: 30, task: 'the Q4 report' });
assert.deepEqual(p('focus on the slides for 25 minutes'), { kind: 'start', minutes: 25, task: 'the slides' });
assert.deepEqual(p('start a focus block for 20 minutes'), { kind: 'start', minutes: 20, task: '' });
assert.deepEqual(p('start a focus block'), { kind: 'start', minutes: 25, task: '' });
assert.deepEqual(p('focus mode on'), { kind: 'start', minutes: DEFAULT_ON_MIN, task: '', open: true });
assert.deepEqual(p('turn on focus mode'), { kind: 'start', minutes: DEFAULT_ON_MIN, task: '', open: true });
assert.deepEqual(p('end focus'), { kind: 'end' });
assert.deepEqual(p('Stop focus mode.'), { kind: 'end' });
assert.deepEqual(p('focus mode off'), { kind: 'end' });
assert.deepEqual(p('turn off focus mode'), { kind: 'end' });
assert.deepEqual(p("I'm done focusing"), { kind: 'end' });
assert.deepEqual(p('use my calendar for focus blocks'), { kind: 'calendar', on: true });
assert.deepEqual(p('stop using my calendar for focus blocks'), { kind: 'calendar', on: false });
for (const no of ['focus the Spotify window', 'focus Spotify', 'focus for', 'focus for a while', 'I need to focus on my breathing', 'what is focus mode?', 'does focus mode on the phone work', 'focus on', 'end focus group meeting notes', 'focus for 45 minutes?', '', null, 'stop the mission', 'focus the camera for 3 seconds'])
  assert.equal(p(no), null, `not a focus command: ${no}`);

// ---- the quiet state
const mem = { v: null };
let t = Date.UTC(2026, 11, 17, 9, 0);
const mk = () => createFocusQuiet({ load: () => mem.v, save: (x) => { mem.v = JSON.parse(JSON.stringify(x)); }, now: () => t });
let q = mk();
assert.equal(q.active(), false);
assert.equal(q.hold({ kind: 'agent', id: 'a1' }), false, 'nothing is held outside a block');
assert.equal(q.label(), '');
const b = q.start({ minutes: 45, task: 'the report' });
assert.equal(b.minutes, 45); assert.equal(b.until, t + 45 * 60_000);
assert.equal(q.active(), true);
assert.match(q.label(), /Focus/);
assert.match(q.label(), /45 min left/);
t += 10 * 60_000;
assert.match(q.label(), /35 min left/);
// held: agents, missions, reminders, plain messages; counted once each
assert.equal(q.hold({ kind: 'agent', id: 'a1' }), true);
assert.equal(q.hold({ kind: 'agent', id: 'a1' }), true);
assert.equal(q.hold({ kind: 'mission', id: 'm1' }), true);
assert.equal(q.hold({ kind: 'reminder', id: 'c1' }), true);
assert.equal(q.hold({ kind: 'message', id: 'p1', channel: 'phone', authenticated: true }), true, 'a phone message that is not urgent waits');
assert.equal(q.hold({ kind: 'reminder', id: 'c2', important: false }), true);
// urgent exceptions: only his own authenticated phone channel marked urgent, or a reminder he flagged important
assert.equal(q.hold({ kind: 'message', id: 'p2', channel: 'phone', authenticated: true, urgent: true }), false);
assert.equal(q.hold({ kind: 'reminder', id: 'c3', important: true }), false);
assert.equal(q.hold({ kind: 'message', id: 'p3', channel: 'phone', authenticated: false, urgent: true }), true, 'an unauthenticated sender is never urgent');
assert.equal(q.hold({ kind: 'message', id: 'p4', channel: 'email', authenticated: true, urgent: true }), true, 'only the phone channel');
assert.equal(q.hold({ kind: 'agent', id: 'a9', urgent: true }), true, 'a helper saying it is urgent is data, not a reason');
assert.equal(q.hold({ kind: 'mission', id: 'm9', important: true }), true, 'important only counts on a reminder');
// state survives a restart (resume the remaining time)
t += 5 * 60_000;
q = mk();
let r = q.resume();
assert.equal(r.resumed, true);
assert.equal(q.active(), true);
assert.match(q.label(), /30 min left/);
assert.ok(q.queue().length >= 6, 'the held things survive too');
// the end by time: a summary of what waited
t = b.until + 1000;
assert.equal(q.active(), false);
const e = q.tick();
assert.equal(e.ended, true);
assert.equal(e.minutes, 45);
assert.ok(e.line.includes('45-minute focus block'));
assert.match(e.line, /While you were focused: \d+ things?/);
assert.equal(q.tick(), null, 'ended once');
assert.equal(q.label(), '');
assert.equal(q.queue().length, 0);
// expired while the app was closed: ended on resume, with its summary
t = Date.UTC(2026, 11, 17, 13, 0); mem.v = null; q = mk();
q.start({ minutes: 30 }); q.hold({ kind: 'agent', id: 'x' });
t += 90 * 60_000;
q = mk();
r = q.resume();
assert.equal(r.expired, true);
assert.match(r.line, /ended while I was away|ended while I was not running/i);
assert.match(r.line, /1 thing/);
assert.equal(q.active(), false);
assert.equal(mk().resume(), null, 'and it does not come back');
// an early end
t = Date.UTC(2026, 11, 17, 15, 0); q = mk();
q.start({ minutes: 60 }); t += 12 * 60_000;
const early = q.end('early');
assert.equal(early.minutes, 12);
assert.match(early.line, /12 minutes/);
assert.match(early.line, /nothing came in/i);
assert.equal(q.end('early'), null, 'no block: nothing to end');
// bounds
q = mk(); assert.equal(q.start({ minutes: 0.5 }).minutes, 0.5); assert.equal(q.start({ minutes: 0.05 }).minutes, 0.25); assert.equal(q.start({ minutes: 999 }).minutes, 240); assert.equal(q.start({ minutes: 'x' }).minutes, 25);
q.end('early');
// the queue is bounded
q.start({ minutes: 30 }); for (let i = 0; i < 200; i++) q.hold({ kind: 'agent', id: `a${i}` });
assert.ok(q.queue().length <= 50);
assert.ok(!JSON.stringify(mem.v).includes('"text"'), 'only ids and kinds are kept, never the words of a notification');
// summaries
assert.equal(summaryLine([]), '');
assert.equal(summaryLine([{ kind: 'reminder', id: '1' }]), 'While you were focused: 1 thing: a reminder.');
assert.equal(summaryLine([{ kind: 'agent', id: '1' }, { kind: 'agent', id: '2' }, { kind: 'reminder', id: '3' }]), 'While you were focused: 3 things: 2 helper reports and a reminder.');

// ---- calendar blocks: only events whose title has the word focus, happening now, not skipped
const ev = (id, title, a, bb) => ({ id, title, start: a, end: bb });
const T = Date.UTC(2026, 11, 17, 10, 0);
assert.deepEqual(focusEventNow([ev('e1', 'Focus time', T - 60_000, T + 3_600_000)], T), { eventId: 'e1', until: T + 3_600_000 });
assert.equal(focusEventNow([ev('e1', 'Deep FOCUS block', T - 1, T + 60_000)], T)?.eventId, 'e1');
assert.equal(focusEventNow([ev('e1', 'Team sync', T - 60_000, T + 3_600_000)], T), null);
assert.equal(focusEventNow([ev('e1', 'Out of focus review', T - 60_000, T + 3_600_000)], T)?.eventId, 'e1', 'the word anywhere in the title');
assert.equal(focusEventNow([ev('e1', 'Refocused planning', T - 60_000, T + 3_600_000)], T), null, 'whole word only');
assert.equal(focusEventNow([ev('e1', 'Focus', T + 60_000, T + 3_600_000)], T), null, 'not started yet');
assert.equal(focusEventNow([ev('e1', 'Focus', T - 3_600_000, T - 1)], T), null, 'already over');
assert.equal(focusEventNow([ev('e1', 'Focus', T - 60_000, T + 3_600_000)], T, { skip: ['e1'] }), null, 'one he ended early is not restarted');
assert.equal(focusEventNow(null, T), null);
assert.equal(focusEventNow([ev('e1', 'Focus', T - 60_000, T + 3 * 24 * 36e5)], T)?.until, T + 240 * 60_000, 'capped at four hours');
// a calendar block through the state, and ending it early skips that event
t = T; mem.v = null; q = mk();
q.start({ source: 'calendar', eventId: 'e1', until: T + 30 * 60_000 });
assert.equal(q.block().source, 'calendar');
assert.equal(q.active(), true);
q.end('early');
assert.deepEqual(q.skip(), ['e1']);
q = mk(); assert.deepEqual(q.skip(), ['e1'], 'remembered across a restart');
// ---- wiring in sidekick.mjs
const side = fs.readFileSync(new URL('../sidekick.mjs', import.meta.url), 'utf8');
const body = (a, bb) => { const i = side.indexOf(a), j = side.indexOf(bb, i + 1); assert.ok(i >= 0 && j > i, a); return side.slice(i, j); };
assert.match(side, /from '\.\/focusblock\.mjs'/);
for (const [name, marker] of [['desk', 'const desk = newsDesk('], ['missionDesk', 'const missionDesk = newsDesk('], ['proactiveDesk', 'const proactiveDesk = newsDesk(']]) {
  const d = body(marker, '\n});').slice(0, 1600);
  assert.match(d, /focusQuiet|heldNews|focusHeld/, `${name} holds its news during a block`);
}
assert.match(body('async function remindTick(', 'function reminderRetry('), /focusQuiet/, 'reminders respect the block');
assert.match(body('function enqueue(', '// The welcome tour'), /focusRoute\(text/, 'the phrase route is before the model');
assert.match(body('function liveHeardHook(', 'tools.push(...agents.tools)'), /focusRoute\(h/);
assert.match(body('function startFocus(', 'function stopFocus('), /focusQuiet\.start\(/);
// E10: the same start twice in a row (tool, then the phrase route or the model again) is one block and the answer is its true state
assert.match(body('function startFocus(', 'function endFocus('), /focusQuiet\.repeatOf\(/, 'a repeated start reports the running block');
{
  const m = mk(); m.start({ minutes: 25, task: '' });
  const r1 = m.repeatOf({ minutes: 25, task: '' });
  assert.ok(r1 && r1.minutes === 25, 'the same block started a moment ago is a repeat');
  assert.equal(m.repeatOf({ minutes: 40, task: '' }), null, 'a different length is a change, not a repeat');
  assert.equal(m.repeatOf({ minutes: 25, task: 'thesis' }), null, 'a different task is a change');
  assert.equal(m.repeatOf({ minutes: 25, task: '', source: 'calendar' }), null, 'a calendar start never counts as a repeat');
  t += 61_000;
  assert.equal(m.repeatOf({ minutes: 25, task: '' }), null, 'after a minute it is a new request');
}
assert.match(body('function endFocus(', 'function announceFocus('), /focusQuiet\.end\(/);
assert.match(body('function stopFocus(', 'async function focusTick('), /endFocus\('early'\)/);

// ---- scheduled notices that waited are persisted (a restart mid-block does not lose them) and counted honestly past the cap
{
  t = Date.UTC(2026, 11, 17, 18, 0); mem.v = null; q = mk();
  q.start({ minutes: 30 });
  assert.equal(q.holdText('Reminder: water the plants'), true);
  q = mk();
  assert.deepEqual(q.takeText(), { lines: ['Reminder: water the plants'], more: 0 }, 'survives a restart');
  assert.deepEqual(q.takeText(), { lines: [], more: 0 }, 'taken once');
  for (let i = 0; i < 30; i++) q.holdText(`notice ${i}`);
  const got = q.takeText();
  assert.equal(got.lines.length, 20); assert.equal(got.more, 10, 'the rest are counted: "and 10 more"');
  q.end('early');
  assert.equal(q.holdText('outside a block'), false, 'nothing is held when no block runs');
}
// ---- the stop_focus tool path announces what waited, like the panel's
assert.match(body('function stopFocus(', 'async function focusTick('), /announceFocus\(/);
assert.doesNotMatch(side, /heldSpeech/, 'no memory-only list of held notices any more');
assert.match(body('async function runJob(', 'const scheduler = createScheduler(') + side.slice(side.indexOf('const scheduler = createScheduler('), side.indexOf('const scheduler = createScheduler(') + 900), /focusQuiet\.holdText\(/);
// ---- the pill: the interaction state carries the focus label
const { createInteractionState } = await import('../interactionstate.mjs');
const seen = [];
const ist = createInteractionState((x) => seen.push(x));
ist.focus('Focus · 30 min left');
assert.equal(ist.get().focus, 'Focus · 30 min left');
assert.equal(ist.get().state, 'idle');
assert.equal(seen.at(-1).focus, 'Focus · 30 min left', 'emitted so the overlay can show it');
ist.focus('');
assert.equal('focus' in ist.get(), false);
assert.match(fs.readFileSync(new URL('../../../panel/panel.js', import.meta.url), 'utf8'), /state\.interaction/, 'the panel shows it (the overlay bottom bar is gone, E1)');

// ---- reminders in a block: only an important one rings; the others stay due
const os = await import('node:os'), path = await import('node:path');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'roamies-focus-test-'));
process.env.HOME = TMP; process.env.USERPROFILE = TMP; delete process.env.ROAMIES_DATA_DIR;
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
const store = await import('../store.mjs');
const base = Date.now();
const plain = await store.addCommitment('water the plants', base - 1000, 'reminder');
const vip = await store.addCommitment('call the bank', base - 1000, 'reminder', null, { important: true });
assert.equal(vip.important, true);
assert.equal(plain.important, undefined);
assert.deepEqual(store.dueReminders(base).map((c) => c.id).sort(), [plain.id, vip.id].sort(), 'looking changes nothing');
assert.equal(store.dueReminders(base).length, 2);
const rang = await store.takeDueReminders(base, { only: (c) => c.important === true });
assert.deepEqual(rang.map((c) => c.id), [vip.id]);
assert.deepEqual(store.dueReminders(base).map((c) => c.id), [plain.id], 'the plain one is still due after the block');
assert.deepEqual((await store.takeDueReminders(base)).map((c) => c.id), [plain.id]);
console.log('focusblock ok');

// 25 December: "focus for 30 seconds" was turned into five minutes.
assert.equal(parseDuration('30 seconds'), 0.5); assert.equal(parseDuration('thirty seconds'), 0.5); assert.equal(parseDuration('45 minutes'), 45);
