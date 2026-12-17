// Fix C re-review R1: the REAL notch.js and the REAL host.js together in vm. The chip closes only if it is still what the capsule shows, closes
// quietly (no error flash, no announcement), frees host.js's state when a turn wipes it,. Run: npm test
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const noop = () => {};
const els = [];
function node(tag) {
  const attrs = {}, kids = [], found = {};
  const base = {
    tag, attrs, style: { set: [], setProperty(k, v) { this.set.push([k, v]); } }, dataset: {}, get textContent() { return this.text ?? ''; }, set textContent(v) { kids.length = 0; this.text = v; },
    classList: { set: new Set(), add(...c) { c.forEach((x) => this.set.add(x)); }, remove(...c) { c.forEach((x) => this.set.delete(x)); }, contains(c) { return this.set.has(c); }, toggle(c, on) { if (on === undefined ? !this.set.has(c) : on) this.set.add(c); else this.set.delete(c); return this.set.has(c); } },
    setAttribute(k, v) { attrs[k] = String(v); }, getAttribute: (k) => attrs[k] ?? null,
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 500, bottom: 60, width: 500, height: 60 }),
    querySelector: (q) => (found[q] ??= node('div')), querySelectorAll: () => [], appendChild: (c) => { kids.push(c); c.remove = () => kids.splice(kids.indexOf(c), 1); }, append: (...c) => kids.push(...c),
    replaceChildren(...c) { kids.length = 0; kids.push(...c); }, get children() { return kids; }, closest: () => null, remove: noop,
    on: {}, addEventListener(t, f) { (this.on[t] ??= []).push(f); }, fire(t) { (this.on[t] ?? []).forEach((f) => f({ stopPropagation: noop, target: base })); }, animate: () => ({ cancel: noop }), getAnimations: () => [], getContext: () => new Proxy({}, { get: () => noop }),
    scrollHeight: 0, offsetHeight: 0, offsetWidth: 0, scrollTop: 0, clientHeight: 0,
  };
  els.push(base);
  return base;
}
const document = { head: node('head'), body: node('body'), createElement: node, addEventListener: noop, fonts: null };
const timers = [], rafs = [];
let tid = 0;
const flush = () => { while (timers.length) timers.shift().f(); };
const ctx = {
  window: {}, document, Math, performance, innerWidth: 1512, innerHeight: 982, devicePixelRatio: 2,
  matchMedia: () => ({ matches: true, addEventListener: noop }), addEventListener: noop,
  requestAnimationFrame: (f) => { rafs.push(f); return rafs.length; }, cancelAnimationFrame: noop, setTimeout: (f, ms) => { timers.push({ f, ms, id: ++tid }); return tid; }, clearTimeout: (i) => { const k = timers.findIndex((t) => t.id === i); if (k >= 0) timers.splice(k, 1); },
  getComputedStyle: () => ({}),
};
ctx.window.Roamie = { safe: { top: 38, notch: { x: 666, w: 180, h: 38 } }, wake: noop };
const notchSrc = fs.readFileSync(new URL('../../../roamies/notch.js', import.meta.url), 'utf8');
vm.runInNewContext(notchSrc, ctx);
const R = ctx.window.Roamie;
const capsule = els.find((e) => e.className?.startsWith?.('nc '));
const choices = capsule.querySelector('.nc-choices');

R.notch.enabled = true;
const sr = els.find((e) => e.className === 'nc-sr');
const fails = []; const realFail = R.notch.fail.bind(R.notch);
R.notch.fail = (...a) => { fails.push(a[0]); return realFail(...a); };

// the real host.js around the real capsule
const any = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : k in t ? t[k] : (t[k] = any())), apply: () => any(), construct: () => any() });
const invoked = [];
const agent = { visible: true, pos: { x: 0, y: 0 }, typing: () => false, working: noop, setAuto: noop, hand: { end: noop, begin: noop }, think: () => any(), say: () => any(), tool: () => any(), hide: noop, show: noop, act: noop, prompt: () => any(), cards: any(), focus: noop };
const hwin = { __TAURI__: { core: { invoke: (cmd, args) => { invoked.push([cmd, args]); return Promise.resolve(true); } } }, Roamie: { tiles: [{ creature: { agent } }], notch: R.notch, agentHome: any(), ptr: () => false } };
const htimers = []; let hid = 0;
const hctx = { window: hwin, Roamie: hwin.Roamie, document: any(), navigator: { platform: 'Linux x86_64' }, performance, console, Math, JSON, Promise, Set, Map, WeakMap, Array, Object, String, Number, RegExp, Date, Symbol, Error,
  addEventListener: noop, setTimeout: (f, ms) => { htimers.push({ f, ms, id: ++hid }); return hid; }, clearTimeout: (i) => { const k = htimers.findIndex((t) => t.id === i); if (k >= 0) htimers.splice(k, 1); },
  setInterval: () => 0, clearInterval: noop, requestAnimationFrame: noop, matchMedia: () => ({ matches: false, addEventListener: noop }), innerWidth: 1512, innerHeight: 982, devicePixelRatio: 2, Path2D: any(), Image: any() };
vm.createContext(hctx);
vm.runInContext(fs.readFileSync(new URL('../../../roamies/host.js', import.meta.url), 'utf8'), hctx, { filename: 'host.js' });
const sent = () => invoked.filter(([c]) => c === 'sidecar_send').map(([, a]) => JSON.parse(JSON.stringify(a.msg))).filter((m) => !/^suggestion_(shown|declined)$/.test(m.type)); // the acks are chipack.test.mjs
const clearSent = () => { invoked.length = 0; };
const chipTimer = () => htimers.find((t) => t.ms === 60_000);
const offer = (id, ch = ['Do it', 'Not now']) => hwin.__roamieHost({ kind: 'suggest', id, text: 'Your job failed.', choices: ch });
const reset = () => { R.notch._busy = () => false; R.notch.close(true); flush(); htimers.length = 0; fails.length = 0; clearSent(); sr.textContent = ''; };
const quietEnd = (why) => {
  flush();
  assert.deepEqual(fails, [], why + ': never goes through fail()');
  assert.notEqual(capsule.dataset.mode, 'error', why + ': no error flash');
  assert.ok(!/catch an answer/.test(sr.textContent ?? ''), why + ': no screen-reader error announcement');
};

// A. a click closes the chip quietly: capsule gone, no error, host state freed, the answer is sent
reset();
offer('a1');
assert.equal(R.notch.active, true);
choices.children[1].fire('click');
quietEnd('click');
assert.equal(R.notch.active, false, 'click: the capsule goes back');
assert.deepEqual(sent(), [{ type: 'suggestion_answer', id: 'a1', action: 'dismiss' }]);
clearSent(); offer('a2'); assert.equal(R.notch.active, true, 'the host state was freed: a later suggestion shows'); assert.ok(chipTimer(), 'with its own timer');

// B. the 60 s timeout closes it quietly too, and frees the host
reset(); offer('b1'); clearSent();
chipTimer().f();
quietEnd('timeout'); assert.equal(R.notch.active, false, 'timeout: closed');
offer('b2'); assert.equal(R.notch.active, true, 'after a timeout a later suggestion shows');

// C. a turn starts while the chip is up and a reply streams in: the chip is wiped, host state and timer go with it, and nothing later closes the reply
reset(); offer('c1');
R.notch.begin(); R.notch.text('The answer is forty two.');
assert.equal(chipTimer(), undefined, 'host.js dropped its 60 s timer when the capsule lost the chip');
flush();
assert.equal(R.notch.active, true, 'the reply stays up'); assert.notEqual(capsule.dataset.mode, 'ask'); assert.equal(choices.hidden, true);
R.notch.done({ speech: null });
offer('c2'); assert.equal(R.notch.active, true); // a reply is on screen: declined, and the host is not stuck on the old chip (a new one is looked at, not ignored)
assert.equal(choices.hidden, true, 'the reply is not covered by a chip');

// D. a new listen wipes the chip: the timer must not close the capsule under the listen state
reset(); offer('d1'); R.notch.listen();
assert.equal(chipTimer(), undefined, 'the listen cleared the host timer');
flush(); assert.equal(R.notch.active, true); assert.equal(capsule.dataset.mode, 'listen');

// E. a late close from the stale handle never touches a newer turn
reset(); offer('g1'); hwin.__roamieHost({ kind: 'suggest_clear', id: 'other' }); assert.equal(R.notch.active, true);
hwin.__roamieHost({ kind: 'suggest_clear', id: 'g1' }); quietEnd('sidecar clear'); assert.equal(R.notch.active, false);
console.log('chip close: passed');
