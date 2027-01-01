// 1 Jan honest results: claim verbs, stopped jobs, one-word routines, "what was I just looking at", "when should I leave for".
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { claimsAction, claimsEffect } from '../geminilive.mjs';
import { parseFocusCommand } from '../focusblock.mjs';
import { evaluate, briefingFacts } from '../proactive.mjs';
import { createDesk } from '../localdesk.mjs';
import { createScreenMemory } from '../screenmemory.mjs';
import { createRecall } from '../recallwire.mjs';
import { createLeaveNow } from '../leavenow.mjs';

for (const s of ["I've already initiated that focus block for two hours, sir.", "I've started the timer.", 'I have activated goal mode.', "I've turned on focus mode.", "I've set up the reminder.", 'I just set up your block.']) {
  assert.ok(claimsAction(s), s); assert.ok(claimsEffect(s), s);
}
for (const s of ['Focus mode is active for two hours while you draft your study plan.', 'Your timer is running.', 'The focus block is on until five.']) assert.ok(claimsEffect(s), s);
for (const s of ['Shall I set up a reminder?', 'Tell me if focus mode is on.', 'Your timer is on the list.', 'You can set up a block any time.']) assert.ok(!claimsEffect(s) && !claimsAction(s), s);

assert.deepEqual(parseFocusCommand('focus for two hours while I draft my study plan'), { kind: 'start', minutes: 120, task: 'draft my study plan' });

const now = new Date(2027, 0, 1, 10).getTime(), y = now - 864e5;
const m = (status, stopReason) => ({ id: `m-${status}`, objective: 'Say hello', status, stopReason, endedAt: y });
assert.deepEqual(evaluate({ now, missions: [m('stopped', 'Stopped by you.')] }), []);
assert.equal(evaluate({ now, missions: [m('stopped', 'Interrupted: Roamies closed')] }).length, 1);
assert.deepEqual(briefingFacts({ now, missions: [m('stopped', 'Stopped by you.')], tasks: [{ id: 't1', status: 'stopped', startedAt: y, instruction: 'x' }, { id: 't2', status: 'failed', startedAt: y, instruction: 'y', result: 'Stopped.' }] }).open, []);

let state = {}; const launched = [];
const desk = createDesk({ file: () => ({ load: () => state, save: async (s) => { state = s; } }), may: () => true, changed() {}, secret: () => false, launch: async (a) => (launched.push(a), true), perform: async () => null });
await desk.said('One word the routine check totals. Open calculator and tell me to check totals.');
assert.equal(await desk.said('Check totals.'), 'Opened calculator.\nTime to check your totals.');
assert.deepEqual(launched, ['calculator']);

let t = now, front = { app: 'Google Chrome' }, tab = { url: 'https://www.youtube.com/shorts/a', title: 'YouTube Shorts', id: '1' };
const dir = await mkdtemp(path.join(os.tmpdir(), 'recent-'));
const mem = createScreenMemory({ dir, now: () => t, probe: async () => ({}), front: async () => front, chrome: { look: async () => tab, text: async () => 'words' }, read: async () => '' });
assert.match(await mem.recent(), /is off/);
await mem.set(true); await mem.tick();
t += 10 * 60_000; tab = { url: 'https://www.etsy.com/', title: 'Etsy', id: '1' }; await mem.tick();
t += 10 * 60_000; await mem.tick(); // same words, not written again, but still in front
front = { app: 'Jarvis' }; t += 60_000;
assert.match(await mem.recent(), /At \d\d:\d\d you had “Etsy” \(etsy\.com\)/);
t += 10 * 60_000; assert.match(await mem.recent(), /don’t have/);
const r = createRecall({ dir, helper: '/x/roamies-recall', mac: { probe: async () => null, front: async () => null, chrome: {} }, tool: () => null, ask: async () => null, model: async () => '' });
assert.match(await r.said('What was I just looking at?'), /don’t have|is off/);

const leave = createLeaveNow({ events: async () => ({ state: 'ok', events: [] }), where: () => null, route: async () => null, notify() {}, now: () => now });
assert.match(await leave.answer({ kind: 'when', what: 'airport', day: null }), /What time do you need to be at airport\?/);
console.log('honest1jan ok'); process.exit(0);
