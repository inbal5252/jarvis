// What he copied before (cliphistory.mjs) and the week in a few sentences (weekreview.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { createClipHistory, parseClip, runClip, secretText } from '../cliphistory.mjs';
import { buildWeek, isWeekRequest } from '../weekreview.mjs';

const fake = () => { const c = new EventEmitter(); c.stdout = new EventEmitter(); c.kill = () => { c.killed = true; }; c.copy = (text) => c.stdout.emit('data', `${JSON.stringify({ n: 1, text })}\n`); return c; };
test('his own words from the log are understood; ordinary paste requests are left to the model', () => {
  assert.deepEqual(parseClip('Paste the second thing on my clipboard, but do not send anything.'), { kind: 'paste', n: 2 });
  assert.deepEqual(parseClip('could you paste the third thing I copied?'), { kind: 'paste', n: 3 });
  assert.deepEqual(parseClip('paste what I copied before'), { kind: 'paste', n: 2 });
  assert.deepEqual(parseClip('paste the second to last thing I copied'), { kind: 'paste', n: 2 });
  assert.deepEqual(parseClip('copy the third one from my clipboard history again'), { kind: 'copy', n: 3 });
  assert.equal(parseClip('what have I copied?').kind, 'list'); assert.equal(parseClip('remember what I copy').kind, 'on');
  assert.equal(parseClip('stop remembering what I copy').kind, 'off'); assert.equal(parseClip('clear my clipboard history').kind, 'clear');
  for (const s of ['paste that', 'could you paste that?', 'paste the second paragraph into Notes', 'remember what I said', 'open the second thing', 'what is on my clipboard', 'delete everything', 'copy the second file to my desktop']) assert.equal(parseClip(s), null, s);
});
test('first ask starts it, and says plainly what it does', async () => {
  let child, on = null; const h = createClipHistory({ start: () => (child = fake()) });
  const o = { turnOn: () => { on = true; h.set(true); setTimeout(() => child.copy('alpha'), 5); }, turnOff: () => { on = false; h.set(false); }, write: async () => true, paste: async (t) => `Pasted ${t}` };
  assert.equal(h.running(), false, 'nothing watches before he asks');
  const r = await runClip(h, parseClip('paste the second thing on my clipboard'), o);
  assert.equal(on, true); assert.match(r.say, /was not keeping track.*second one.*started now.*never on disk/);
  child.copy('beta');
  assert.equal((await runClip(h, parseClip('paste the second thing on my clipboard'), o)).say, 'Pasted alpha');
  const l = await runClip(h, parseClip('what have I copied'), o); assert.match(l.say, /1\. “beta” 2\. “alpha”/); assert.doesNotMatch(l.record, /alpha|beta/, 'the conversation file never holds the texts');
  const c = await runClip(h, parseClip('copy the second thing I copied'), o); assert.match(c.say, /alpha/); assert.doesNotMatch(c.record, /alpha/); assert.equal(h.list()[0].text, 'alpha');
  assert.match((await runClip(h, { kind: 'paste', n: 5 }, o)).say, /only have 2 things/);
  await runClip(h, parseClip('stop remembering what I copy'), o); assert.equal(on, false); assert.equal(child.killed, true); assert.deepEqual(h.list(), []);
});
test('secrets, Jarvis’s own pastes and hidden items are never kept', () => {
  let child, own = false; const h = createClipHistory({ start: () => (child = fake()), own: () => own }); h.set(true);
  for (const s of ['4111 1111 1111 1111', 'password: hunter22', `sk-ant-${'a1B2'.repeat(8)}`]) { assert.equal(secretText(s), true, s); child.copy(s); }
  child.copy(null); child.stdout.emit('data', 'not json\n'); assert.deepEqual(h.list(), []);
  child.copy('mine'); own = true; child.copy('a story Jarvis pasted'); child.copy('mine'); own = false;
  assert.deepEqual(h.list().map((x) => x.text), ['mine']);
  for (let i = 0; i < 15; i++) child.copy(`t${i}`); assert.equal(h.list().length, 10); child.copy('t9'); assert.deepEqual(h.list().slice(0, 2).map((x) => x.text), ['t9', 't14']); h.set(false);
});
test('a watcher that keeps dying is given up on, quietly', async () => {
  let starts = 0; const logs = []; const h = createClipHistory({ start: () => { starts++; const c = fake(); setTimeout(() => c.emit('exit', 1), 1); return c; }, retryMs: 2, log: (k, d) => logs.push(d) });
  h.set(true); await new Promise((r) => setTimeout(r, 200)); assert.equal(starts, 6); assert.deepEqual(logs.at(-1), { failed: true }); h.stop();
});
test('the week: only what is known, compared with the week before', () => {
  for (const s of ['How was my week?', 'weekly review', 'Jarvis, recap my week', 'give me my weekly summary']) assert.equal(isWeekRequest(s), true, s);
  for (const s of ['how was my day', 'plan my week', 'what is on this week', 'write a weekly review for my boss']) assert.equal(isWeekRequest(s), false, s);
  const now = new Date(2026, 11, 22, 21).getTime(), D = 864e5;
  assert.match(buildWeek({ now }).text, /nothing written down/);
  const wrote = [{ type: 'step', data: { name: 'write_file', args: { path: 'plan.docx' } } }, { type: 'result', data: { tool: 'write_file', result: 'Created' } }];
  const r = buildWeek({ now, name: 'Inbal', tasks: [{ status: 'done', startedAt: now - D, events: wrote }, { status: 'failed', startedAt: now - D }, { status: 'done', startedAt: now - 9 * D }, { status: 'done', startedAt: now - D, source: 'scheduled' }],
    goals: { habits: [{ title: 'Stretch', week: [1, 1, 0, 0, 1, 0, 0] }], reading: { days: [{ v: 99 }, ...Array(7).fill({ v: 10 })] } },
    life: { metrics: [{ key: 'steps', series: [...Array(7).fill(5000), ...Array(7).fill(6000)] }, { key: 'sleep', series: [null, null, 7.5, 7.5, null, 7.5] }], workouts: { week: 2, minutes: 80 } },
    channel: { name: 'WhatIfProductions', week: { views: 1234, subs: -2 } }, budget: { left: 390, over: 0, cur: 'ILS' }, calendar: { state: 'ok', events: [{ title: 'Gym', start: now + D }] }, deadlines: [{ title: 'Rent', due: now + 2 * D, status: 'open' }, { title: 'Far', due: now + 30 * D, status: 'open' }] });
  assert.match(r.text, /I made plan\.docx\. 1 thing did not work\./); assert.match(r.text, /Stretch 3 of 7 days/); assert.match(r.text, /70 minutes/); assert.match(r.text, /6,000 steps a day on average, 20% more/);
  assert.match(r.text, /slept 7 h 30 min a night on average\./); assert.match(r.text, /1,234 views and lost 2 subscribers/); assert.match(r.text, /390 ILS.*left/); assert.match(r.text, /Ahead: 1 event.*Gym on Wednesday; due: Rent\./); assert.doesNotMatch(r.text, /Far/);
});
test('both are wired for typing and for Live, never for the phone', () => {
  const s = readFileSync(new URL('../sidekick.mjs', import.meta.url), 'utf8');
  assert.match(s, /clipRoute\(text, \{ textOnly \}\) \|\| weekRoute\(text, \{ textOnly \}\)/); assert.match(s, /clipRoute\(h, \{ live: true \}\)/); assert.match(s, /weekRoute\(h, \{ live: true \}\)/);
  assert.ok(s.indexOf('if (phone) { queued++') < s.indexOf('clipRoute(text, { textOnly })'), 'a text from the phone never reaches the clipboard');
});
