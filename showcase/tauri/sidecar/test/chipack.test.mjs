// Fix C re-review R2 (host side): the REAL notch.js and the REAL host.js together in vm. The chip closes only if it is still what the capsule shows, closes
// quietly (no error flash, no announcement), frees host.js's state when a turn wipes it, shows over Live's idle listen state, and the host acks shown/declined. Run: npm test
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
const sent = () => invoked.filter(([c]) => c === 'sidecar_send').map(([, a]) => JSON.parse(JSON.stringify(a.msg)));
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
assert.deepEqual(sent(), [{ type: 'suggestion_shown', id: 'a1' }], 'the host acks that it showed the chip');
assert.equal(R.notch.active, true);
choices.children[1].fire('click');
quietEnd('click');
assert.equal(R.notch.active, false, 'click: the capsule goes back');
assert.deepEqual(sent().slice(1), [{ type: 'suggestion_answer', id: 'a1', action: 'dismiss' }]);
clearSent(); offer('a2'); assert.deepEqual(sent(), [{ type: 'suggestion_shown', id: 'a2' }], 'the host state was freed: a later suggestion shows');

// B. the 60 s timeout closes it quietly too, and frees the host
reset(); offer('b1'); clearSent();
chipTimer().f();
quietEnd('timeout'); assert.equal(R.notch.active, false, 'timeout: closed');
offer('b2'); assert.deepEqual(sent(), [{ type: 'suggestion_shown', id: 'b2' }], 'after a timeout a later suggestion shows');

// C. a turn starts while the chip is up and a reply streams in: the chip is wiped, host state and timer go with it, and nothing later closes the reply
reset(); offer('c1');
R.notch.begin(); R.notch.text('The answer is forty two.');
assert.equal(chipTimer(), undefined, 'host.js dropped its 60 s timer when the capsule lost the chip');
flush();
assert.equal(R.notch.active, true, 'the reply stays up'); assert.notEqual(capsule.dataset.mode, 'ask'); assert.equal(choices.hidden, true);
// (the handle is dead: nothing a late close could do)
clearSent(); R.notch.done({ speech: null }); flush();
clearSent(); offer('c2'); // still showing the reply: declined, but not stuck
assert.deepEqual(sent(), [{ type: 'suggestion_declined', id: 'c2' }], 'a reply on screen: the suggestion is declined (and so stays queued in the sidecar)');

// D. a new listen wipes the chip: the timer must not close the capsule under the listen state
reset(); offer('d1'); R.notch.listen();
assert.equal(chipTimer(), undefined, 'the listen cleared the host timer');
flush(); assert.equal(R.notch.active, true); assert.equal(capsule.dataset.mode, 'listen');
clearSent(); offer('d2'); // idle listen state: shown over it
assert.deepEqual(sent(), [{ type: 'suggestion_shown', id: 'd2' }], 'Live idle listen: the chip shows');

// E. Live's idle listen state: the chip shows over it, and when it ends the capsule goes back to listening (not closed, not an error)
reset(); R.notch.listen(); clearSent();
offer('e1');
assert.deepEqual(sent(), [{ type: 'suggestion_shown', id: 'e1' }]);
assert.equal(capsule.dataset.mode, 'ask'); assert.equal(choices.hidden, false);
choices.children[0].fire('click');
quietEnd('live click');
assert.equal(R.notch.active, true, 'back to listening'); assert.equal(capsule.dataset.mode, 'listen');
assert.deepEqual(sent().slice(1), [{ type: 'suggestion_answer', id: 'e1', action: 'accept' }]);
// ... and its timeout does the same
offer('e2'); chipTimer().f(); quietEnd('live timeout'); assert.equal(capsule.dataset.mode, 'listen'); assert.equal(R.notch.active, true);
// a take in progress (words heard) is never covered
R.notch.heard('send a message to'); clearSent(); offer('e3');
assert.deepEqual(sent(), [{ type: 'suggestion_declined', id: 'e3' }], 'a take being spoken is not interrupted');
// a take that starts while the chip is up wipes it (begin), and the reply that follows stays
reset(); R.notch.listen(); offer('e4'); R.notch.begin(); R.notch.text('Sure.'); flush();
assert.equal(R.notch.active, true); assert.equal(chipTimer(), undefined);

// F. busy (a turn is thinking) and an ask already open are declined, with the ack the sidecar needs to keep it queued
reset(); R.notch._busy = () => true; R.notch.think(); clearSent();
offer('f1'); assert.deepEqual(sent(), [{ type: 'suggestion_declined', id: 'f1' }]);
R.notch._busy = () => false;
// no id, no choices: nothing to ack
clearSent(); hwin.__roamieHost({ kind: 'suggest', text: 'x', choices: ['OK'] }); assert.deepEqual(sent(), []);
// a stale clear for another id leaves the chip alone
reset(); offer('g1'); hwin.__roamieHost({ kind: 'suggest_clear', id: 'other' }); assert.equal(R.notch.active, true);
hwin.__roamieHost({ kind: 'suggest_clear', id: 'g1' }); quietEnd('sidecar clear'); assert.equal(R.notch.active, false);
console.log('chip close, ack and Live listen: passed');
