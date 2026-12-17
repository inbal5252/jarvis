// Fix D6: the notch capsule's full text has a Copy chip (like the agents panel's), wired to a `notch_copy` message the sidecar answers with pbcopy.
// Run: npm test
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
const copy = capsule.querySelector('.nc-copy');
const sent = [];
R.notchCopy = (t) => sent.push(t);

R.notch.enabled = true;
assert.ok(notchSrc.includes('class="nc-copy"') || notchSrc.includes("'nc-copy'"), 'the chip is in the capsule');
R.notch.think();
assert.notEqual(copy.hidden, false, 'nothing to copy while thinking');
const FULL = 'Missions keep hitting the Gemini limit: the free allowance for gemini-3.6-flash is used up and resets about 3:00 am. I stopped here.';
R.notch.text(FULL); R.notch.done(); flush();
assert.equal(copy.hidden, false, 'the full text has a Copy chip');
assert.equal(copy.textContent, 'Copy');
copy.fire('click');
assert.deepEqual(sent, [FULL], 'it copies the whole text, not the clipped pill line');
assert.equal(copy.textContent, 'Copied'); flush(); assert.equal(copy.textContent, 'Copy', 'Copied fades back');
// no chip on a question (Allow) and none left over for the next turn
R.notch.close(); flush();
R.notch.prompt('Run npm test?', ['Allow', "Don't allow"], noop); flush();
assert.equal(copy.hidden, true, 'no Copy on an Allow question');
R.notch.close(); flush();
R.notch.think();
assert.equal(copy.hidden, true, 'a new turn starts without it');
copy.fire('click'); assert.equal(sent.length, 1, 'nothing to copy, nothing sent');
// a click on the chip never folds the reply (the capsule's own handler ignores buttons)
assert.match(notchSrc, /closest\('button, \.nc-body'\)/);

// ---- the sidecar and the host: a message, pbcopy through copyText (stdin, no shell string), the content is never logged ----
const side = fs.readFileSync(new URL('../sidekick.mjs', import.meta.url), 'utf8');
const line = side.split('\n').find((l) => l.includes("m.type === 'notch_copy'"));
assert.ok(line, 'sidekick answers notch_copy');
assert.match(line, /copyText\(/); assert.doesNotMatch(line, /logLine|console\.|exec\(|execSync|spawn\(/);
const host = fs.readFileSync(new URL('../../../roamies/host.js', import.meta.url), 'utf8');
assert.match(host, /Roamie\.notchCopy = \(text\) => send\(\{ type: 'notch_copy', text \}\)/);
console.log('notchcopy ok');
