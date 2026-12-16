// A silent guide check turn must never touch the capsule (N()), from start to done or error. Behavioural: host.js runs
// in a vm with a fake notch that records every call. Run: npm test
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
const rec = (n) => () => { calls.push(n); };
const notch = { enabled: true, speaking: false, close: rec('close'), begin: rec('begin'), think: rec('think'), text: rec('text'), tool: rec('tool'), yieldTo: rec('yieldTo'), done: rec('done'), fail: rec('fail'), reset: rec('reset'), heard: rec('heard'), hello: rec('hello') };
const window = { __TAURI__: { core: { invoke: () => Promise.resolve(true) } }, Roamie: { tiles: [{ creature: { agent } }], notch, ptr: () => false } };
const ctx = {
  window, Roamie: window.Roamie, document: any(), navigator: { platform: 'Linux x86_64' }, performance, console,
  Math, JSON, Promise, Set, Map, WeakMap, Array, Object, String, Number, RegExp, Date, Symbol, Error,
  addEventListener: noop, setTimeout, clearTimeout, setInterval: () => 0, clearInterval: noop, requestAnimationFrame: noop,
  matchMedia: () => ({ matches: false, addEventListener: noop }), innerWidth: 1512, innerHeight: 982, devicePixelRatio: 2, Path2D: any(), Image: any(),
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(new URL('../../../roamies/host.js', import.meta.url), 'utf8'), ctx, { filename: 'host.js' });
const ev = (e) => window.__roamieHost({ kind: 'agent', e });

// A silent guide check that thinks, looks, speaks, draws, then ends: the capsule is never touched.
calls.length = 0;
ev({ type: 'start', silent: true });
ev({ type: 'thinking', text: 'hmm' });
ev({ type: 'tool', id: 't1', anim: { tool: 'screenshot', label: 'looking' } });
ev({ type: 'text', text: 'Next, click Save.' });
ev({ type: 'draw', id: 'd', seg: 0, last: true, beats: [] });
ev({ type: 'tool_end', id: 't1', isError: false });
ev({ type: 'done', silent: true });
assert.deepEqual(calls, [], 'a silent turn makes no capsule call: ' + calls.join(','));

// A silent turn that fails shows no error capsule either.
ev({ type: 'start', silent: true });
ev({ type: 'error', message: 'boom', silent: true });
assert.deepEqual(calls, [], 'a failed guide check is silent: ' + calls.join(','));

// A normal turn straight after drives the capsule again (the flag does not stick).
ev({ type: 'start' });
ev({ type: 'thinking', text: 'x' });
ev({ type: 'tool', id: 't2', anim: { tool: 'screenshot', label: 'looking' } });
ev({ type: 'text', text: 'Hi' });
ev({ type: 'done' });
for (const n of ['begin', 'think', 'tool', 'text', 'done']) assert.ok(calls.includes(n), `a normal turn calls ${n}: ${calls}`);
console.log('silentturn ok');
