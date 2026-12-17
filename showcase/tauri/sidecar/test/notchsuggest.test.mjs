// Fix C review I2: the capsule offers a suggestion only when idle, with no key hints (it takes no keyboard focus). Run: npm test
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
const flush = () => { while (timers.length) timers.shift()(); };
const ctx = {
  window: {}, document, Math, performance, innerWidth: 1512, innerHeight: 982, devicePixelRatio: 2,
  matchMedia: () => ({ matches: true, addEventListener: noop }), addEventListener: noop,
  requestAnimationFrame: (f) => { rafs.push(f); return rafs.length; }, cancelAnimationFrame: noop, setTimeout: (f) => { timers.push(f); return 0; }, clearTimeout: noop,
  getComputedStyle: () => ({}),
};
ctx.window.Roamie = { safe: { top: 38, notch: { x: 666, w: 180, h: 38 } }, wake: noop };
const notchSrc = fs.readFileSync(new URL('../../../roamies/notch.js', import.meta.url), 'utf8');
vm.runInNewContext(notchSrc, ctx);
const R = ctx.window.Roamie;
const capsule = els.find((e) => e.className?.startsWith?.('nc '));
const choices = capsule.querySelector('.nc-choices');
R.notch.enabled = true;
const picked = [];
// busy (a turn is thinking): declined, nothing replaced
R.notch._busy = () => true; R.notch.think();
assert.equal(R.notch.suggest('Fix the job?', ['Do it', 'Not now'], (i) => picked.push(i)), null, 'never over a turn');
R.notch._busy = () => false; R.notch.close(true); flush();
const h = R.notch.suggest('Fix the job?', ['Do it', 'Not now'], (i) => picked.push(i));
assert.ok(h, 'idle: offered');
assert.equal(choices.hidden, false);
assert.equal(choices.children.length, 2);
assert.ok(choices.children.every((b) => !b.children.some((k) => k.tag === 'kbd')), 'no Y/N key hints: Y and N do not answer it');
choices.children[1].fire('click');
assert.deepEqual(picked, [1]);
assert.equal(R.notch.suggest('again?', ['OK', 'Not now'], () => {}) !== undefined, true);
assert.equal(R.notch.suggest('second while one is up?', ['Do it', 'Not now'], () => {}), null, 'one at a time');
console.log('notch suggestion: passed');
