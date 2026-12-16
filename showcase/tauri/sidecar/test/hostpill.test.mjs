// What the overlay host (showcase/roamies/host.js) does with the status events: every tool shows a label in the capsule
// (with or without an animation), "Putting it together" after the last one, a mission's steps keep it up, and a live
// (raw audio) take is not closed just because nothing was transcribed. Behavioural: host.js runs in a vm with a fake
// capsule that records every call. Run: npm test
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const noop = () => {};
const any = () => new Proxy(function () {}, {
  get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : k in t ? t[k] : (t[k] = any())),
  apply: () => any(), construct: () => any(),
});
const agent = { visible: false, pos: { x: 0, y: 0 }, typing: () => false, working: noop, setAuto: noop, hand: { end: noop, begin: noop }, think: () => any(), say: () => any(), tool: () => any(), hide: noop, show: noop, act: noop, hush: noop, pen: {} };
const calls = [];
const rec = (n) => (...a) => { calls.push([n, ...a]); };
const notch = { workReset: rec('workReset'), enabled: true, speaking: false, active: true, close: rec('close'), begin: rec('begin'), think: rec('think'), text: rec('text'), tool: rec('tool'), work: rec('work'), workEnd: rec('workEnd'), pause: rec('pause'),
  yieldTo: rec('yieldTo'), done: rec('done'), fail: rec('fail'), reset: rec('reset'), heard: rec('heard'), hello: rec('hello'), listen: rec('listen'), level: rec('level') };
const homeCalls = [];
const agentHome = { mission: (m) => homeCalls.push(['mission', m.phase, m.mission]), setPos: (dx, dy) => homeCalls.push(['setPos', dx, dy]), hatch: noop, hatchOff: noop, event: noop };
const window = { __TAURI__: { core: { invoke: () => Promise.resolve(true) } }, Roamie: { tiles: [{ creature: { agent } }], notch, agentHome, ptr: () => false } };
const timers = [];
const ctx = {
  window, Roamie: window.Roamie, document: any(), navigator: { platform: 'Linux x86_64' }, performance, console,
  Math, JSON, Promise, Set, Map, WeakMap, Array, Object, String, Number, RegExp, Date, Symbol, Error,
  addEventListener: noop, setTimeout: (f, ms) => { timers.push({ f, ms }); return timers.length; }, clearTimeout: noop, setInterval: () => 0, clearInterval: noop, requestAnimationFrame: noop,
  matchMedia: () => ({ matches: false, addEventListener: noop }), innerWidth: 1512, innerHeight: 982, devicePixelRatio: 2, Path2D: any(), Image: any(),
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(new URL('../../../roamies/host.js', import.meta.url), 'utf8'), ctx, { filename: 'host.js' });
const ev = (e) => window.__roamieHost({ kind: 'agent', e });
const voice = (m) => window.__roamieHost({ kind: 'voice', ...m });
const names = () => calls.map((c) => c[0]);
const reset = () => { calls.length = 0; homeCalls.length = 0; timers.length = 0; };

// A tool with a label and no animation (type_in_window, start_mission, ...) used to be dropped: the pill stayed on "Thinking".
reset();
ev({ type: 'start' });
ev({ type: 'tool', id: 't1', label: 'Typing in Google Docs' });
assert.deepEqual(calls.slice(-1)[0], ['tool', 'Typing in Google Docs']);
ev({ type: 'thinking', text: 'hm' });
// thinking text goes to think(), which the capsule itself keeps from wiping the label (notchwork.test.mjs)
ev({ type: 'tool', id: 't2', anim: { tool: 'read', label: 'reading', detail: 'notes.md' } });
assert.deepEqual(calls.slice(-1)[0], ['tool', 'Reading notes.md'], 'an animation alone still gets its words');
ev({ type: 'tool', id: 't3', anim: { tool: 'read', label: 'reading', detail: 'x' }, label: 'Reading your Gmail' });
assert.deepEqual(calls.slice(-1)[0], ['tool', 'Reading your Gmail'], 'the sidecar label wins');
const n = calls.length;
ev({ type: 'tool', id: 't4' });
assert.equal(calls.length, n, 'no label, no animation: nothing');
// the last tool ends: putting it together; not while another is still running
ev({ type: 'tool_end', id: 't1' }); ev({ type: 'tool_end', id: 't2' });
assert.ok(!calls.some((c) => c[1] === 'Putting it together'));
ev({ type: 'tool_end', id: 't3' });
assert.deepEqual(calls.slice(-1)[0], ['tool', 'Putting it together']);
ev({ type: 'text', text: 'Done.' });
ev({ type: 'done' });
// a tool end after the turn has ended does not light the capsule again
const m = calls.length; ev({ type: 'tool_end', id: 't1' });
assert.equal(calls.length, m);

// a tool that failed in the turn: the capsule is told, so the end is not "Done"; the next turn starts clean
reset(); ev({ type: 'start' }); ev({ type: 'tool', id: 'f1', label: 'Typing in Google Docs' }); ev({ type: 'tool_end', id: 'f1', isError: true }); ev({ type: 'text', text: 'Let me type it now.' }); ev({ type: 'done' });
assert.equal(calls.filter((c) => c[0] === 'done').at(-1)[1].toolFailed, true);
reset(); ev({ type: 'start' }); ev({ type: 'tool', id: 'f2', label: 'Looking at your screen' }); ev({ type: 'tool_end', id: 'f2', isError: false }); ev({ type: 'done' });
assert.ok(!calls.filter((c) => c[0] === 'done').at(-1)[1].toolFailed, 'a clean turn is not marked');

// paused, for a lost connection
reset(); ev({ type: 'start' }); ev({ type: 'paused', label: 'Waiting for the connection' });
assert.deepEqual(calls.slice(-1)[0], ['pause', 'Waiting for the connection']);
ev({ type: 'done' });

// a mission's steps: the capsule and the agents' panel hear them
reset();
window.__roamieHost({ kind: 'work', phase: 'step', mission: 'm-1', label: 'Step 2 of 5: Typing in Google Docs', steps: { done: 1, total: 5 } });
assert.deepEqual(calls.slice(-1)[0], ['work', 'Step 2 of 5: Typing in Google Docs', 'mission']);
assert.deepEqual(homeCalls.slice(-1)[0], ['mission', 'step', 'm-1']);
window.__roamieHost({ kind: 'work', phase: 'end', mission: 'm-1', status: 'failed', text: 'did not work out', label: '' });
assert.equal(calls.slice(-1)[0][0], 'workEnd'); assert.equal(calls.slice(-1)[0][1], 'mission'); assert.equal(calls.slice(-1)[0][2].status, 'failed');
assert.deepEqual(homeCalls.slice(-1)[0], ['mission', 'end', 'm-1']);

window.__roamieHost({ kind: 'work', phase: 'reset' });
assert.equal(calls.slice(-1)[0][0], 'workReset', 'a reset reaches the capsule');
assert.deepEqual(homeCalls.slice(-1)[0], ['mission', 'reset', undefined], 'and the panel');
// the saved spot of the agents' panel
window.__roamieHost({ kind: 'home_pos', dx: -120, dy: 40 });
assert.deepEqual(homeCalls.slice(-1)[0], ['setPos', -120, 40]);

// a live take (raw audio): the capsule is not closed at the end of the take, nothing was transcribed on this side
reset(); window.Roamie.live = true;
voice({ type: 'state', state: 'listening' });
voice({ type: 'state', state: 'idle' });
assert.ok(!names().includes('close'), 'the capsule stays: ' + names());
assert.equal(calls.slice(-1)[0][0], 'think', 'it goes on to Thinking');
// ...and an answer that never comes does not leave it up for ever
assert.ok(timers.some((t) => t.ms === 30000));
timers.filter((t) => t.ms === 30000).forEach((t) => t.f());
assert.ok(names().includes('close'), 'after 30 s of nothing it folds away');
// a take that turned out silent (a tap, or no voice): the capsule folds at once, not after 30 s; never under a running turn
reset(); window.Roamie.live = true;
voice({ type: 'state', state: 'listening' }); voice({ type: 'state', state: 'idle' });
ev({ type: 'take_silent' });
assert.ok(names().includes('close'), 'a silent take clears the Thinking');
reset(); ev({ type: 'start' }); ev({ type: 'take_silent' });
assert.ok(!names().includes('close'), 'not while a turn is on'); ev({ type: 'done' });
// a cancelled take closes at once, live or not
reset();
voice({ type: 'state', state: 'listening' });
voice({ type: 'state', state: 'idle', cancelled: true });
assert.ok(names().includes('close'));
// a take that is answered: the turn start is what shows
reset(); ev({ type: 'start' });
voice({ type: 'state', state: 'listening' }); voice({ type: 'state', state: 'idle' });
assert.ok(!names().includes('close'), 'a turn is on: nothing closes it');
ev({ type: 'done' });
// dictation (not live) with nothing heard: closes as before
reset(); window.Roamie.live = false;
voice({ type: 'state', state: 'listening' }); voice({ type: 'state', state: 'idle' });
assert.ok(names().includes('close'), 'dictation with nothing heard still closes');
console.log('hostpill ok');
