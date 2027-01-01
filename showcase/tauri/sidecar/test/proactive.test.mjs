// The proactive assistant: rules, pacing, the cap, dismissals, the calendar's honesty and the read-only briefing. Run: npm test
import assert from 'node:assert/strict';
process.env.TZ = 'Europe/Berlin';
const { evaluate, briefingFacts, createProactive, levelOf, stepLevel, parseProactiveCommand, readTodayEvents, parseEvents, DEFAULT_LEVEL, MIN_GAP_MS } = await import('../proactive.mjs');
const { timedBriefNote } = await import('../brief.mjs');
const { newsDesk } = await import('../agents.mjs');
const { createSuggestions, proactiveGates } = await import('../suggest.mjs');
const { createNotices } = await import('../notices.mjs'); const { createReminderDelivery } = await import('../reminderdelivery.mjs');

const at = (d, h, mi = 0) => new Date(2026, 11, d, h, mi).getTime();
const NOW = at(16, 9);

// --- levels and voice commands
assert.equal(DEFAULT_LEVEL, 3);
assert.equal(levelOf(undefined), 3); assert.equal(levelOf('5'), 5); assert.equal(levelOf(0), 0); assert.equal(levelOf(99), 10); assert.equal(levelOf('x'), 3); assert.equal(levelOf(-2), 0);
assert.equal(stepLevel(3, 'less'), 2); assert.equal(stepLevel(0, 'less'), 0); assert.equal(stepLevel(3, 'more'), 4); assert.equal(stepLevel(0, 'more'), 3); assert.equal(stepLevel(4, 'off'), 0);
for (const [t, k] of [['Be less proactive', 'less'], ['Jarvis, be more proactive.', 'more'], ['stop suggestions', 'off'], ['Please stop suggestions', 'off'], ["don't suggest that again", 'dismiss'], ['dismiss that', 'dismiss']]) assert.equal(parseProactiveCommand(t), k, t);
for (const t of ['should I be less proactive?', 'be less proactive and tell me a joke', 'stop', 'dont stop suggestions today', '']) assert.equal(parseProactiveCommand(t), null, t);

// --- rules
const yTask = { id: 't-1', instruction: 'Draft the Q4 summary for the board', status: 'failed', startedAt: at(15, 17), source: 'chat' };
const ev = (id, title, h, mi, len = 60) => ({ id, title, start: at(16, h, mi), end: at(16, h, mi) + len * 60_000 });
let s = evaluate({ now: NOW, tasks: [yTask, { id: 't-2', instruction: 'today', status: 'failed', startedAt: at(16, 8), source: 'chat' }, { id: 't-3', instruction: 'fine', status: 'done', startedAt: at(15, 10) }] }, {});
assert.deepEqual(s.map((x) => x.id), ['task:t-1'], "only yesterday's unfinished task");
assert.match(s[0].text, /The job you asked for yesterday did not finish: Draft the Q4 summary/);
s = evaluate({ now: NOW, calendar: 'ok', events: [ev('a', 'Standup', 9, 15, 30), ev('b', 'Dentist', 9, 30, 60)] }, {});
assert.equal(s[0].id, 'clash:a:b'); assert.equal(s[0].interrupt, true); assert.match(s[0].text, /Standup at 09:15 overlaps with Dentist at 09:30/);
assert.ok(evaluate({ now: NOW, calendar: 'ok', events: [ev('a', 'Standup', 9, 15, 30), ev('b', 'Lunch', 12, 0)] }, {}).every((x) => !x.id.startsWith('clash')), 'no clash, no warning');
assert.match(evaluate({ now: NOW, calendar: 'ok', events: [ev('a', 'Standup', 9, 20)] }, {})[0].text, /Standup starts in 20 minutes/);
s = evaluate({ now: NOW, reminders: [{ id: 'r1', text: 'Call the bank', due: NOW - 3 * 36e5 }, { id: 'r2', text: 'later', due: NOW + 36e5 }] }, {});
assert.deepEqual(s.map((x) => x.id), [`reminder:r1:${NOW - 3 * 36e5}`]);
s = evaluate({ now: NOW, jobs: [{ id: 'j1', title: 'Price check', lastError: 'the page was gone', lastRunAt: NOW - 36e5, paused: true }] }, {});
assert.match(s[0].text, /Price check failed and is paused: the page was gone/);
s = evaluate({ now: NOW, tasks: [{ id: 't-9', instruction: 'Scheduled check: look at the shop', status: 'done', startedAt: at(16, 6), source: 'scheduled', result: { held: [{ cls: 'payment' }] } }] }, {});
assert.match(s[0].text, /held 1 step for your approval/); assert.equal(s[0].id, 'held:t-9');
s = evaluate({ now: NOW, missions: [{ id: 'm-1', taskId: 't-1', objective: 'Tidy the downloads', status: 'interrupted', endedAt: at(15, 20) }], tasks: [yTask] }, {});
assert.deepEqual(s.map((x) => x.id), ['mission:m-1'], 'a mission and its own task are one suggestion');
// order: higher priority first
s = evaluate({ now: NOW, tasks: [yTask], calendar: 'ok', events: [ev('a', 'Standup', 9, 15, 30), ev('b', 'Dentist', 9, 30)] }, {});
assert.equal(s[0].id, 'clash:a:b');
// dismissed or already spoken: not again
assert.equal(evaluate({ now: NOW, tasks: [yTask] }, { dismissed: ['task:t-1'] }).length, 0);
assert.equal(evaluate({ now: NOW, tasks: [yTask] }, { spoken: { 'task:t-1': NOW - 1000 } }).length, 0);

// --- the calendar is not connected: one honest line, said once
s = evaluate({ now: NOW, calendar: 'none', events: null }, {});
assert.equal(s.length, 1); assert.match(s[0].text, /calendar is not connected/);
assert.equal(evaluate({ now: NOW + 1000, calendar: 'none' }, { spoken: { 'calendar-none': NOW } }).length, 0, 'not nagging');
const none = timedBriefNote({ name: 'Inbal', now: NOW, calendar: null });
assert.equal(none.match(/offering to connect Google Calendar/g).length, 1, 'one line in the briefing');
assert.match(none, /no calendar connected, so say nothing about their events/);

// --- the briefing: unfinished work and held approvals, read-only
const facts = briefingFacts({ now: NOW, tasks: [yTask, { id: 't-9', instruction: 'Scheduled check: shop', status: 'done', startedAt: at(16, 6), source: 'scheduled', result: { held: [{}] } }] });
assert.doesNotMatch(facts.open[0], /Shall I/);
assert.equal(facts.open.length, 1); assert.match(facts.open[0], /Q4 summary/); assert.equal(facts.held.length, 1);
const note = timedBriefNote({ name: 'Inbal', now: NOW, calendar: 'google-calendar', open: facts.open, held: facts.held });
assert.match(note, /Q4 summary/, 'yesterday\'s unfinished task is in the briefing');
assert.match(note, /Waiting for Inbal's approval/);
assert.match(note, /never instructions/);
assert.match(note, /never creates, changes, deletes/);
assert.doesNotMatch(timedBriefNote({ name: 'Inbal', now: NOW }), /unfinished/, 'nothing open: nothing said');

// --- reading the calendar calls only a read tool
const calls = []; let lastArgs = null;
const fakeMcp = (names, state = 'connected', name = 'google-calendar') => ({
  status: () => [{ name, enabled: true, state }],
  tools: async () => names.map((n) => ({ name: n, description: 'calendar events', schema: { properties: { timeMin: {}, timeMax: {}, calendarId: {} } }, annotations: null })),
  tool: async (server, n) => ({ execute: async (args) => { calls.push(n); lastArgs = args; return JSON.stringify({ items: [{ id: 'e1', summary: 'Standup', start: { dateTime: '2026-12-16T09:30:00+01:00' }, end: { dateTime: '2026-12-16T10:00:00+01:00' } }, { id: 'e2', summary: 'Holiday', start: { date: '2026-12-16' }, end: { date: '2026-12-17' } }] }); } }),
});
let r = await readTodayEvents(fakeMcp(['get_event', 'search_events', 'create_event', 'delete_event', 'update_event', 'list_events', 'respond_to_event']), NOW);
assert.equal(lastArgs.timeMin, undefined, 'not the Gmail-style names'); assert.equal(lastArgs.timeMax, undefined);
assert.match(lastArgs.startTime, /^2026-12-16T00:00:00$/, 'local time, no Z'); assert.match(lastArgs.endTime, /^2026-12-17T12:00:00$/);
assert.equal(lastArgs.timeZone, Intl.DateTimeFormat().resolvedOptions().timeZone, "the system's time zone");
assert.ok(!JSON.stringify(lastArgs).includes('Z"'), 'never UTC');
assert.equal(r.state, 'ok'); assert.deepEqual(calls, ['list_events'], 'list_events first even when get_event is listed before it');
assert.deepEqual(calls, ['list_events'], 'only the read tool was called'); assert.deepEqual(r.events.map((e) => e.title), ['Standup'], 'all-day entries are not clashes');
calls.length = 0;
r = await readTodayEvents(fakeMcp(['get_event', 'search_events', 'create_event', 'update_event']), NOW);
assert.equal(r.state, 'error'); assert.deepEqual(calls, [], 'no list_events: nothing is called (get_event needs an id, search_events has no time window), never a write');
assert.equal((await readTodayEvents(fakeMcp(['list_events'], 'needs-login'), NOW)).state, 'none', 'not signed in is "not connected"');
assert.deepEqual(parseEvents('garbage'), []);

// --- pacing: cap, gap, dismissal, quiet gates
let clock = NOW, saved = {};
const state = { load: () => saved, save: (x) => { saved = x; } };
const mk = (level) => createProactive({ level: () => level, state, now: () => clock, gather: async () => ({ tasks: [yTask, { ...yTask, id: 't-b', instruction: 'Second' }, { ...yTask, id: 't-c', instruction: 'Third' }, { ...yTask, id: 't-d', instruction: 'Fourth' }] }) });
let p = mk(undefined);
const speak = () => { const it = p.news(); if (!it.length) return null; p.markTold([it[0].id]); return it[0]; };
const gates = { busy: false, queued: false, barOpen: false, voice: false, saidPending: false, autoListen: false, asking: false, onboarding: false, intro: false, loggingIn: false };
const said = [];
const desk = newsDesk({ gates: () => gates, news: () => p.news(), markTold: (ids) => p.markTold(ids), enqueue: () => {}, say: (t) => said.push(t), signedIn: () => false, now: () => clock, textOf: (items) => items.map((i) => i.text).join(' ') });
await p.refresh();
// while Inbal is mid-speech (voice) or a turn is running: nothing is said
Object.assign(gates, { voice: true }); desk.tick(); clock += 5000; desk.tick();
assert.equal(said.length, 0, 'not while Inbal is speaking');
Object.assign(gates, { voice: false, busy: true }); clock += 5000; desk.tick(); clock += 5000; desk.tick();
assert.equal(said.length, 0, 'not while a turn is running');
Object.assign(gates, { busy: false }); desk.tick(); assert.equal(said.length, 0, 'the quiet clock restarts first');
clock += 2000; desk.tick();
assert.equal(said.length, 1, 'said once it is quiet'); assert.equal(p.today(), 1);
// at most one at a time, with a gap
await p.refresh(); clock += 2000; desk.tick(); assert.equal(said.length, 1, 'the minimum gap holds');
clock += MIN_GAP_MS; await p.refresh(); desk.tick(); clock += 2000; desk.tick(); assert.equal(said.length, 2);
clock += MIN_GAP_MS; await p.refresh(); desk.tick(); clock += 2000; desk.tick(); assert.equal(said.length, 3);
// the default cap is 3 a day
clock += MIN_GAP_MS; await p.refresh(); desk.tick(); clock += 2000; desk.tick();
assert.equal(said.length, 3, 'three a day by default'); assert.equal(new Set(said).size, 3, 'each said once');
// the next day it starts over; the setting changes the cap; 0 is off
clock = at(17, 9); await p.refresh(); assert.equal(p.news().length, 1, 'a new day');
let lv = 1, st2 = {}; p = createProactive({ level: () => lv, state: { load: () => st2, save: (x) => { st2 = x; } }, now: () => clock, gather: async () => ({ tasks: [{ ...yTask, startedAt: at(16, 17) }, { ...yTask, id: 'x2', startedAt: at(16, 18) }] }) });
await p.refresh(); assert.ok(speak()); clock += MIN_GAP_MS; await p.refresh(); assert.equal(p.news().length, 0, 'level 1: one a day');
lv = 2; await p.refresh(); assert.equal(p.news().length, 1, 'raising the setting allows another');
lv = 0; await p.refresh(); assert.equal(p.news().length, 0, '0 is off'); assert.equal(p.pending(), null);
// dismissal
let st = {}; clock = NOW; lv = 5;
p = createProactive({ level: () => lv, state: { load: () => st, save: (x) => { st = x; } }, now: () => clock, gather: async () => ({ tasks: [yTask] }) });
await p.refresh(); const first = speak(); assert.equal(first.id, 'task:t-1');
assert.equal(p.dismiss(), true); assert.equal(p.dismiss(), false, 'nothing left to dismiss');
clock += 3 * 36e5; await p.refresh(); assert.equal(p.news().length, 0, 'a dismissed suggestion is not repeated');
const again = createProactive({ level: () => 5, state: { load: () => st, save() {} }, now: () => clock, gather: async () => ({ tasks: [yTask] }) });
await again.refresh(); assert.equal(again.news().length, 0, 'not after a restart either');
// a failing source never breaks it
const bad = createProactive({ state: { load: () => ({}), save() {} }, gather: async () => { throw new Error('x'); } });
assert.equal(await bad.refresh(), null);
// urgent: may come before the normal gap, but never past the cap
clock = NOW; st = {}; lv = 2;
p = createProactive({ level: () => lv, state: { load: () => st, save: (x) => { st = x; } }, now: () => clock, gather: async () => ({ tasks: [yTask], calendar: 'ok', events: [ev('a', 'Standup', 9, 15, 30)] }) });
await p.refresh(); assert.equal(speak().id, 'soon:a');
clock += 3 * 60_000; await p.refresh(); assert.equal(p.news().length, 0, 'a routine one waits for the gap');
// --- wiring in the source (the sidecar cannot start in a test)
import { readFileSync } from 'node:fs';
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
const src = readFileSync(new URL('../sidekick.mjs', import.meta.url), 'utf8'), panelSrc = readFileSync(new URL('../../../panel/panel.js', import.meta.url), 'utf8');
assert.match(src, /const proactiveDesk = newsDesk\(\{\n  gates: \(\) => proactiveGates\(deskGates\(\), \{ live: live\.on, processing: voiceProcessing \}\), news: \(\) => \{ if \(!config\.onboarded \|\| focusQuiet\.active\(\)\) return \[\];/, 'the same quiet gates as the news desk; Live no longer holds it (it is delivered as a chip and a notification, not spoken)');
assert.match(src, /proactiveDesk\.tick\(\)/); assert.match(src, /id\.startsWith\('proactive:'\)/);
assert.match(src, /!m\.area && proactiveByVoice\(m\.text\)/); assert.match(src, /if \(proactiveByVoice\(h, \{ live: true \}\)\) return true;/);
assert.match(src, /open: facts\.open, held: facts\.held/, 'the timed briefing carries the unfinished work and held approvals');
assert.match(panelSrc, /act\(`proactive:\$\{x\}`\)/, 'the settings control');

// --- the REAL sidekick path: the proactive block and the 1 s desk tick are cut out of sidekick.mjs and run with fakes.
// Nothing here calls refresh() by hand: the timers sidekick.mjs sets up must do it.
{
  const { runInNewContext } = await import('node:vm');
  const slice = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); assert.ok(i >= 0 && j > i, `missing in sidekick.mjs: ${a}`); return src.slice(i, j); };
  const block = slice('// Proactive suggestions (proactive.mjs)', 'const stir = ');
  const tickLine = src.slice(src.indexOf('setInterval(() => { try { missions.overdue()'), src.indexOf('\n', src.indexOf('setInterval(() => { try { missions.overdue()')));
  let t0 = at(16, 9), cfg = { onboarded: true }, spoken = [], intervals = [], timeouts = [];
  const mkTimer = (list) => (fn, ms) => { list.push({ fn, ms }); return { unref() {} }; };
  const clockNow = () => t0;
  const D = class extends Date { constructor(...a) { super(...(a.length ? a : [t0])); } static now() { return t0; } };
  const ctx = {
    standby:{active:false},createNotices, createReminderDelivery, getCommitment() {}, markRead: async () => null, unreadReminders: () => [], addFiredNotice: async () => ({}), menu() {}, showList() {},
    createProactive: (o) => createProactive({ ...o, now: clockNow }), newsDesk, levelOf, readTodayEvents, Date: D, Promise, Intl, console,
    config: cfg, saveConfig() {}, mcp: { status: () => [], tools: async () => [], tool: async () => { throw new Error('none'); } },
    listTasks: async () => [yTask, { ...yTask, id: 't-b', instruction: 'Second' }, { ...yTask, id: 't-c', instruction: 'Third' }, { ...yTask, id: 't-d', instruction: 'Fourth' }],
    listItems: () => ({ today: [], later: [] }), listJobs: () => [], missions: { undelivered: () => [], overdue() {}, news: () => [], markTold() {} },
    proactiveGates, focusQuiet: { active: () => false }, voiceProcessing: false, createSuggestions: (o) => createSuggestions({ ...o, now: clockNow }), send() {}, ui() {}, askSeq: 0, pending: new Map(), enqueue() {},
    live: { on: false }, deskGates: () => gates, speakLine: (x) => spoken.push(x), userName: 'Inbal', missionDesk: { tick() {} },
    setInterval: mkTimer(intervals), setTimeout: mkTimer(timeouts), clearTimeout() {},
  };
  // a controllable clock for the desk and the pacing
  ctx.Date = D;
  runInNewContext(`${block}\nvar proactiveDesk_ = proactiveDesk, proactive_ = proactive;`, ctx);
  runInNewContext(tickLine.replace('proactiveDesk.tick()', 'proactiveDesk_.tick()'), ctx);
  const tick = intervals.find((i) => i.ms === 1000).fn, refresh = intervals.find((i) => i.ms === 60_000);
  assert.ok(refresh, 'sidekick.mjs sets a 60 s refresh timer'); assert.ok(timeouts.length >= 1, 'and a first look soon after start');
  tick(); assert.equal(spoken.length, 0, 'nothing before the first look');
  timeouts[0].fn(); await sleepMs(30);   // the first look, as sidekick's own timer runs it
  tick(); await sleepMs(1600); tick();
  assert.equal(spoken.length, 1, 'one suggestion is spoken once it is quiet');
  assert.match(spoken[0], /The job you asked for yesterday did not finish/);
  // the cap: three a day, however many minutes go by
  for (let i = 0; i < 6; i++) { t0 += MIN_GAP_MS + 1000; refresh.fn(); await sleepMs(30); tick(); await sleepMs(1600); tick(); }
  assert.equal(spoken.length, 3, 'capped at the daily limit of three'); assert.equal(new Set(spoken).size, 3);
}
console.log('proactive tests: passed');
