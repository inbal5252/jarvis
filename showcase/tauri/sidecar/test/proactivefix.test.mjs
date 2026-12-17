// Fix C: proactive relevance (age, duplicates, one per source per day, no memory facts), a task per suggestion, delivery that works during Live
// (a notification and a chip, not speech), click-to-run once, expiry and dismissal. Everything faked.
import assert from 'node:assert/strict';
import fs from 'node:fs';
process.env.TZ = 'Europe/Berlin';
const { evaluate, createProactive } = await import('../proactive.mjs');
const { createSuggestions } = await import('../suggest.mjs');
const at = (d, h, mi = 0) => new Date(2026, 11, d, h, mi).getTime();
const NOW = at(17, 10);
const DAY = 24 * 36e5;

// ---- relevance
const job = (id, title, lastRunAt, extra = {}) => ({ id, title, lastError: 'the page was gone', lastRunAt, ...extra });
let s = evaluate({ now: NOW, jobs: [job('j1', 'News fetch', NOW - 3 * DAY)] }, {});
assert.equal(s.length, 0, 'a failure older than two days is dropped');
s = evaluate({ now: NOW, jobs: [job('j1', 'News fetch', NOW - DAY)] }, {});
assert.equal(s.length, 1);
s = evaluate({ now: NOW, jobs: [job('j1', 'Fetch Israeli news', NOW - 3 * 36e5), job('j2', 'Fetch Israeli news', NOW - 2 * 36e5), job('j3', 'Price check', NOW - 36e5)] }, {});
assert.equal(s.filter((x) => x.id.startsWith('job:')).length, 1, 'duplicate jobs and a second job the same day: one suggestion per source per day');
s = evaluate({ now: NOW, jobs: [job('j1', 'Fetch Israeli news', NOW - 3 * 36e5), job('j2', 'Fetch Israeli news', NOW - 2 * 36e5)] }, {});
assert.match(s[0].id, /^job:j2:/, 'the latest of identical jobs');
// already spoken today: no other job suggestion today; yesterday's does not block
assert.equal(evaluate({ now: NOW, jobs: [job('j9', 'Other', NOW - 36e5)] }, { spoken: { 'job:j1:the page was gone': NOW - 2 * 36e5 } }).length, 0);
assert.equal(evaluate({ now: NOW, jobs: [job('j9', 'Other', NOW - 36e5)] }, { spoken: { 'job:j1:the page was gone': NOW - DAY } }).length, 1);
// memory facts never appear: the sentence is fixed and holds only its own source's words
s = evaluate({ now: NOW, jobs: [job('j1', 'Fetch news', NOW - 36e5)], facts: ['Inbal works on the Nudigo project'], memory: ['Nudigo'] }, {});
assert.ok(!/Nudigo|focus on|Given your/i.test(s[0].text));
// every suggestion carries what clicking it does: a fixed task (no error text), or none for plain information
const jobTask = s[0].task;
assert.match(jobTask, /Fetch news/); assert.ok(!/page was gone/.test(jobTask), 'error text never goes into the task');
assert.equal(evaluate({ now: NOW, calendar: 'ok', events: [{ id: 'a', title: 'Standup', start: NOW + 20 * 60_000, end: NOW + 50 * 60_000 }] }, {})[0].task, null, 'an event reminder has nothing to start');
const t = evaluate({ now: NOW, tasks: [{ id: 't-1', instruction: 'Draft the Q4 summary', status: 'failed', startedAt: at(16, 17), source: 'chat' }] }, {})[0];
assert.match(t.task, /Draft the Q4 summary/);

// ---- createProactive: dismiss by id (the chip's "Not now")
let st = {}; let clock = NOW;
const p = createProactive({ gather: async () => ({ jobs: [job('j1', 'Fetch news', NOW - 36e5)] }), state: { load: () => st, save: (x) => { st = x; } }, now: () => clock });
await p.refresh();
const pend = p.pending();
assert.ok(pend.task);
p.markTold([pend.id]);
assert.equal(p.dismissId(pend.id), true);
assert.ok(st.dismissed.includes(pend.id));
assert.equal(p.dismissId(pend.id), false, 'already dismissed');

// ---- delivery
const log = { chips: [], native: [], spoken: [], runs: [], dismissed: [] };
let t0 = NOW;
const mk = (extra = {}) => createSuggestions({
  showChip: (item) => { log.chips.push(item.id); return new Promise((r) => { log.answer = r; }); },
  notify: (m) => log.native.push(m), speak: (text) => log.spoken.push(text), run: (task) => log.runs.push(task), onDismiss: (id) => log.dismissed.push(id), now: () => t0, ...extra });
let S = mk();
const item = { id: 'job:j1:x', text: 'Your scheduled job Fetch news failed on its last run: the page was gone.', task: 'Look into why my scheduled job "Fetch news" failed and tell me what to do.' };
// not in Live, quiet: chip, native notification, read aloud
S.deliver(item, { live: false });
assert.deepEqual(log.chips, ['job:j1:x']);
assert.deepEqual(log.native[0], { type: 'notify_native', id: 'job:j1:x', title: 'Jarvis', body: item.text });
assert.deepEqual(log.spoken, [item.text]);
// the chip answered "Do it": the task starts once; a second click (the notification) does nothing
log.answer('Do it'); await new Promise((r) => setImmediate(r));
assert.deepEqual(log.runs, [item.task]);
assert.equal(S.accept('job:j1:x'), false, 'once only');
assert.equal(log.runs.length, 1);
// in Live: no speech, still a notification and a chip
log.chips.length = log.native.length = log.spoken.length = 0;
S = mk(); S.deliver({ ...item, id: 'job:j2:x' }, { live: true });
assert.equal(log.spoken.length, 0, 'never interrupts Live with speech'); assert.equal(log.native.length, 1); assert.equal(log.chips.length, 1);
// a notification click (proactive_accept) starts it; unknown, expired and dismissed ids do nothing
log.runs.length = 0;
assert.equal(S.accept('job:j2:x'), true); assert.equal(log.runs.length, 1);
assert.equal(S.accept('never-seen'), false);
S = mk(); S.deliver({ ...item, id: 'a' }, { live: true }); t0 += 7 * 36e5; assert.equal(S.accept('a'), false, 'expired after six hours');
t0 = NOW; S = mk(); S.deliver({ ...item, id: 'b' }, { live: true }); S.dismiss('b');
assert.equal(S.accept('b'), false); assert.deepEqual(log.dismissed, ['b']);
// "Not now" on the chip dismisses; a chip that was replaced or timed out (null) leaves the notification usable
S = mk(); S.deliver({ ...item, id: 'c' }, { live: true }); log.answer('Not now'); await new Promise((r) => setImmediate(r));
assert.equal(S.accept('c'), false);
S = mk(); S.deliver({ ...item, id: 'd' }, { live: true }); log.answer(null); await new Promise((r) => setImmediate(r));
assert.equal(S.accept('d'), true, 'the notification still works after the chip went away');
// information only (no task): nothing starts, and accept says so
S = mk(); log.runs.length = 0; S.deliver({ id: 'e', text: 'Standup starts in 20 minutes.', task: null }, { live: true });
assert.equal(S.accept('e'), false); assert.equal(log.runs.length, 0);
// the chip's choices: a task offers "Do it", information only "OK"
assert.equal(mk().choicesFor({ task: 'x' })[0], 'Do it'); assert.equal(mk().choicesFor({ task: null })[0], 'OK');

// ---- wiring in sidekick
const side = fs.readFileSync(new URL('../sidekick.mjs', import.meta.url), 'utf8');
assert.doesNotMatch(side, /news: \(\) => \(live\.on \|\| !config\.onboarded \? \[\] : proactive\.news\(\)\)/, 'the desk is no longer held during Live');
assert.match(side, /m\.type === 'proactive_accept'/); assert.match(side, /m\.type === 'proactive_dismiss'/);
assert.match(side, /createSuggestions\(/);
console.log('proactive relevance and delivery: passed');
