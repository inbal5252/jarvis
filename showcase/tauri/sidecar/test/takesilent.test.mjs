// After Transcribe has typed his words (or something was done without a word) nothing keeps "thinking": not beside the cursor, not in the capsule, and Esc
// works in other apps again. The overlay's host.js runs here in a vm; the dots beside the cursor themselves are main.rs's (shows_answer).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const noop = () => {}, any = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : k in t ? t[k] : (t[k] = any())), apply: () => any(), construct: () => any() });
function overlay({ capsule }) {
  const calls = [], every = [], esc = [], rec = (n) => (...a) => { calls.push([n, ...a]); }, handle = (n) => ({ append: noop, end: rec(`${n}.end`), close: rec(`${n}.close`), set: noop, processing: noop, level: noop });
  const agent = { visible: false, pos: { x: 0, y: 0, r: 20 }, typing: () => false, working: noop, setAuto: noop, hand: { end: noop, begin: noop }, think: () => { calls.push(['cloud']); return handle('cloud'); }, say: () => handle('say'), listen: () => handle('listen'), tool: () => any(), hide: noop, show: noop, act: noop, hush: noop, pen: {} };
  const notch = new Proxy({ enabled: capsule, speaking: false, active: false }, { get: (t, k) => (k in t ? t[k] : (t[k] = rec(k))) });
  const window = { __TAURI__: { core: { invoke: (cmd, a) => { if (cmd === 'esc_watch') esc.push(a.on); return Promise.resolve(true); } } }, Roamie: { tiles: [{ creature: { agent } }], notch, agentHome: any(), ptr: () => false } };
  const ctx = { window, Roamie: window.Roamie, document: any(), navigator: { platform: 'MacIntel' }, performance, console, Math, JSON, Promise, Set, Map, WeakMap, Array, Object, String, Number, RegExp, Date, Symbol, Error, addEventListener: noop, setTimeout: () => 0, clearTimeout: noop, setInterval: (f, ms) => { every.push({ f, ms }); return every.length; }, clearInterval: noop, requestAnimationFrame: noop, matchMedia: () => ({ matches: false, addEventListener: noop }), innerWidth: 1512, innerHeight: 982, devicePixelRatio: 2, Path2D: any(), Image: any() };
  vm.createContext(ctx); vm.runInContext(fs.readFileSync(new URL('../../../roamies/host.js', import.meta.url), 'utf8'), ctx, { filename: 'host.js' });
  const look = () => { every.filter((x) => x.ms === 120).forEach((x) => x.f()); return esc.at(-1); };
  return { calls, look, ev: (e) => window.__roamieHost({ kind: 'agent', e }), voice: (m) => window.__roamieHost({ kind: 'voice', ...m }) };
}
const take = (o, text) => { o.voice({ type: 'state', state: 'listening', mode: 'hold', wave: true }); assert.equal(o.look(), true, 'Esc is his while the microphone is on'); o.voice({ type: 'state', state: 'processing' }); o.voice({ type: 'final', text }); o.voice({ type: 'state', state: 'idle' }); };
{ // beside the cursor (his setting)
  const o = overlay({ capsule: false }); take(o, 'write this down'); assert.equal(o.look(), true, 'a spoken question still waits for its answer');
  o.ev({ type: 'take_silent' }); assert.equal(o.look(), false, 'nothing is waiting any more: Esc goes back to the other apps');
  o.ev({ type: 'start' }); assert.ok(o.calls.some((c) => c[0] === 'cloud'), 'the next typed question shows its thinking again'); o.ev({ type: 'take_silent' }); assert.equal(o.look(), true, 'a turn that is running keeps its thinking'); o.ev({ type: 'done' }); assert.equal(o.look(), false);
  o.voice({ type: 'state', state: 'listening', mode: 'hold', wave: true }); o.ev({ type: 'take_silent' }); assert.equal(o.look(), true, 'a microphone that is on again is left alone');
}
{ // the capsule
  const o = overlay({ capsule: true }); take(o, 'write this down'); o.calls.length = 0; o.ev({ type: 'take_silent' }); assert.deepEqual(o.calls.map((c) => c[0]), ['close']);
}
// The dots beside the cursor are taken away by the shell for every event that ends the waiting, this one included.
const rs = fs.readFileSync(new URL('../../src-tauri/src/main.rs', import.meta.url), 'utf8'), fn = rs.slice(rs.indexOf('fn shows_answer('), rs.indexOf('/// The cursor in global points'));
for (const t of ['text', 'done', 'error', 'take_silent']) assert.ok(fn.includes(`"${t}"`), `shows_answer knows ${t}`);
console.log('nothing keeps thinking after words that need no answer: passed');
