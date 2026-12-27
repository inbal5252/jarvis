// "Say yes to allow it": the question stays on the screen while he says it. The overlay used to close it the moment he began to talk, and a closed question is a no,
// so a spoken yes never sent anything. The overlay's host.js runs here in a vm.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const noop = () => {}, any = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : k in t ? t[k] : (t[k] = any())), apply: () => any(), construct: () => any() });
function overlay({ capsule }) {
  const calls = [], every = [], esc = [], sent = [], rec = (n) => (...a) => { calls.push([n, ...a]); }, handle = (n) => ({ append: noop, end: rec(`${n}.end`), close: rec(`${n}.close`), set: noop, processing: noop, level: noop });
  const agent = { visible: false, pos: { x: 0, y: 0, r: 20 }, typing: () => false, working: noop, setAuto: noop, hand: { end: noop, begin: noop }, think: () => { calls.push(['cloud']); return handle('cloud'); }, say: () => handle('say'), prompt: () => { calls.push(['prompt']); return { ...handle('prompt'), focus: noop, select: noop }; }, listen: () => handle('listen'), tool: () => any(), hide: rec('hide'), show: noop, act: noop, hush: noop, pen: {} };
  const notch = new Proxy({ enabled: capsule, speaking: false, active: false, prompt: () => { calls.push(['prompt']); return { ...handle('prompt'), focus: noop, select: noop }; } }, { get: (t, k) => (k in t ? t[k] : (t[k] = rec(k))) });
  const window = { __TAURI__: { core: { invoke: (cmd, a) => { if (cmd === 'esc_watch') esc.push(a.on); else sent.push([cmd, a]); return Promise.resolve(true); } } }, Roamie: { tiles: [{ creature: { agent } }], notch, agentHome: any(), ptr: () => false } };
  const ctx = { window, Roamie: window.Roamie, document: any(), navigator: { platform: 'MacIntel' }, performance, console, Math, JSON, Promise, Set, Map, WeakMap, Array, Object, String, Number, RegExp, Date, Symbol, Error, addEventListener: noop, setTimeout: () => 0, clearTimeout: noop, setInterval: (f, ms) => { every.push({ f, ms }); return every.length; }, clearInterval: noop, requestAnimationFrame: noop, matchMedia: () => ({ matches: false, addEventListener: noop }), innerWidth: 1512, innerHeight: 982, devicePixelRatio: 2, Path2D: any(), Image: any() };
  vm.createContext(ctx); vm.runInContext(fs.readFileSync(new URL('../../../roamies/host.js', import.meta.url), 'utf8'), ctx, { filename: 'host.js' });
  const look = () => { every.filter((x) => x.ms === 120).forEach((x) => x.f()); return esc.at(-1); };
  return { calls, sent, ui: (m) => window.__roamieHost(m), look, ev: (e) => window.__roamieHost({ kind: 'agent', e }), voice: (m) => window.__roamieHost({ kind: 'voice', ...m }) };
}
const answers = (o) => o.sent.map(([, a]) => a?.msg ?? a?.m ?? a).map((x) => (typeof x === 'string' ? JSON.parse(x) : x)).filter((x) => x?.type === 'answer'), listening = { type: 'state', state: 'listening', mode: 'hold', wave: true };
for (const capsule of [false, true]) {
  const o = overlay({ capsule }), open = (id, more) => o.ui({ kind: 'ask', id, placeholder: 'Text Erez: "hi"?', choices: ['Allow', "Don't allow"], ...more }), closed = () => o.calls.filter((c) => c[0] === 'prompt.close' || c[0] === 'close').length;
  open('a1', { always: true, voice: true }); o.calls.length = 0; o.voice(listening);
  assert.deepEqual(answers(o), [], 'starting to talk is no answer'); assert.ok(!o.calls.some((c) => c[0] === 'hide'), 'and the question is still there to read'); assert.equal(o.look(), true);
  o.voice({ type: 'state', state: 'processing' }); o.voice({ type: 'final', text: 'yes' }); o.ui({ kind: 'cancel_ask', id: 'a1' }); assert.deepEqual(answers(o), [], 'the sidecar took the yes: nothing is sent back for it');
  open('a2', { always: true }); o.voice(listening); assert.deepEqual(answers(o).map((x) => [x.id, x.text]), [['a2', null]], 'a question that is not for the voice closes, as before');
}
console.log('a spoken yes finds its question: passed');
