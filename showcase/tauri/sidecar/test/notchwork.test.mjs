// The pill's live status (notch.js): a label for what it is doing, kept by its owner (think() and begin() cannot wipe it),
// a seconds counter after a quiet spell, a mission label that survives replies and Esc-less closes, an honest end,
// and Paused. Run: npm test
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

let clock = 1000;
const noop = () => {};
// A stand-in DOM: every element answers anything, and covers the box 0..500 x 0..60.
const els = [];
function node(tag) {
  const attrs = {}, kids = [], found = {};
  const base = {
    tag, attrs, style: { set: [], setProperty(k, v) { this.set.push([k, v]); } }, dataset: {}, get textContent() { return this.text ?? ''; }, set textContent(v) { kids.length = 0; this.text = v; }, hidden: false, isConnected: true, width: 0, height: 0,
    classList: { set: new Set(), add(...c) { c.forEach((x) => this.set.add(x)); }, remove(...c) { c.forEach((x) => this.set.delete(x)); }, contains(c) { return this.set.has(c); }, toggle(c, on) { if (on ?? !this.set.has(c)) this.set.add(c); else this.set.delete(c); return this.set.has(c); } },
    setAttribute(k, v) { attrs[k] = String(v); }, getAttribute: (k) => attrs[k] ?? null,
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 500, bottom: 60, width: 500, height: 60 }),
    querySelector: (q) => (found[q] ??= node('div')), querySelectorAll: () => [], appendChild: (c) => { kids.push(c); c.remove = () => kids.splice(kids.indexOf(c), 1); }, append: (...c) => kids.push(...c),
    replaceChildren(...c) { kids.length = 0; kids.push(...c); }, get children() { return kids; },
    on: {}, addEventListener(t, f) { (this.on[t] ??= []).push(f); }, fire(t) { (this.on[t] ?? []).forEach((f) => f({})); }, animate: () => ({ cancel: noop }), getAnimations: () => [], getContext: () => new Proxy({}, { get: () => noop }),
    scrollHeight: 0, offsetHeight: 0, offsetWidth: 0, scrollTop: 0, clientHeight: 0,
  };
  els.push(base);
  return base;
}
const document = { head: node('head'), body: node('body'), createElement: node, addEventListener: noop, fonts: null };
const timers = [], rafs = [];
const frames = (n = 3) => { for (let i = 0; i < n; i++) rafs.splice(0).forEach((f) => f(0)); };
const ctx = {
  window: {}, document, Math, performance: { now: () => clock }, innerWidth: 1512, innerHeight: 982, devicePixelRatio: 2,
  matchMedia: () => ({ matches: true, addEventListener: noop }), addEventListener: noop,
  requestAnimationFrame: (f) => { rafs.push(f); return rafs.length; }, cancelAnimationFrame: noop, setTimeout: (f) => { timers.push(f); return 0; }, clearTimeout: noop,
  getComputedStyle: () => ({}),
};
ctx.window.Roamie = { safe: { top: 38, notch: { x: 666, w: 180, h: 38 } }, wake: noop };
vm.runInNewContext(fs.readFileSync(new URL('../../../roamies/notch.js', import.meta.url), 'utf8'), ctx);
const R = ctx.window.Roamie;
const sr = els.find((e) => e.className === 'nc-sr');

const flush = () => { while (timers.length) timers.shift()(); };
const capsule = els.find((e) => e.className?.startsWith?.('nc '));
const label = capsule.querySelector('.nc-label');
const mode = () => capsule.dataset.mode;
const tick = (ms) => { clock += ms; for (let i = 0; i < 2; i++) rafs.splice(0).forEach((f) => f(clock)); };
R.notch.enabled = true;

// the label's words
assert.equal(R.workLabel('Reading example.com', 0), 'Reading example.com');
assert.equal(R.workLabel('Reading example.com', 7999), 'Reading example.com', 'under 8 s: just the label');
assert.equal(R.workLabel('Compiling', 12400), 'Compiling · 12s');
assert.equal(R.workLabel('Compiling', 59999), 'Compiling · 59s');
assert.equal(R.workLabel('Compiling', 65000), 'Compiling · 1m 05s');
assert.equal(R.workLabel('', 0), 'Working');

// a turn: Thinking, then the tool's label which thinking cannot wipe, then Answering
R.notch.begin(); flush();
assert.equal(mode(), 'think'); assert.equal(label.textContent, 'Thinking');
R.notch.tool('Searching the web');
assert.equal(mode(), 'tool'); assert.equal(label.textContent, 'Searching the web');
R.notch.think('hmm'); R.notch.think();
assert.equal(label.textContent, 'Searching the web', 'think() keeps the label');
R.notch.work('Reading example.com');
assert.equal(label.textContent, 'Reading example.com', 'the next tool replaces it');
// seconds appear after a quiet spell, and keep counting
tick(5000); frames(); assert.equal(label.textContent, 'Reading example.com');
tick(5000); frames(); assert.equal(label.textContent, 'Reading example.com · 10s');
tick(4000); frames(); assert.equal(label.textContent, 'Reading example.com · 14s');
R.notch.work('Reading example.com');
assert.equal(label.textContent, 'Reading example.com · 14s', 'the same label again does not restart the count');
R.notch.work('Putting it together');
assert.equal(label.textContent, 'Putting it together', 'a new label restarts it');
R.notch.text('Here you go.');
assert.equal(mode(), 'reply'); assert.equal(label.textContent, 'Answering');
R.notch.done(); flush();
assert.equal(mode(), 'done');
R.notch.close(true); flush(); tick(1000);

// a new turn does not inherit the last turn's label
R.notch.work('Opening Spotify'); R.notch.begin();
assert.equal(label.textContent, 'Thinking', 'begin() starts clean');
R.notch.think('x');
assert.equal(label.textContent, 'Thinking');
R.notch.close(true); flush();

// a question waiting for a yes is never covered
R.notch.prompt('Run it?', ['Allow', "Don't allow"], noop);
R.notch.work('Typing in Notes'); R.notch.think(); R.notch.work('Looking at your screen', 'mission');
assert.equal(mode(), 'ask', 'Allow stays on top');
R.notch.close(true); flush();

// Paused (amber), cleared by the next turn
R.notch.pause('Waiting for the connection');
assert.equal(mode(), 'pause'); assert.equal(label.textContent, 'Waiting for the connection');
R.notch.begin(); assert.equal(mode(), 'think');
R.notch.close(true); flush();

// ---- a mission keeps the pill up
R.notch.work('Planning the mission', 'mission');
assert.equal(R.notch.active, true, 'the capsule opens for a mission');
assert.equal(mode(), 'tool'); assert.equal(label.textContent, 'Planning the mission');
R.notch.work('Step 1 of 3: Open Google Docs', 'mission');
assert.equal(label.textContent, 'Step 1 of 3: Open Google Docs', 'it follows the steps');
// a turn on top (he asks something): the turn is shown, the mission waits underneath
R.notch.begin(); R.notch.tool('Checking the mission');
R.notch.work('Step 1 of 3: Typing in Google Docs', 'mission');
assert.equal(label.textContent, 'Checking the mission', 'a mission update does not cover a turn');
R.notch.text('It is on step one.'); R.notch.done({ quiet: false }); flush();
assert.equal(mode(), 'done');
R.notch.work('Step 2 of 3: Write the essay', 'mission');
assert.equal(label.textContent, 'Done', 'the reply is being read: not covered');
// the reply has been read: back to the mission, not closed
tick(60_000); frames();
assert.equal(R.notch.active, true, 'a mission keeps the capsule up');
assert.equal(mode(), 'tool'); assert.equal(label.textContent, 'Step 2 of 3: Write the essay · 1m 00s', 'with how long it has been on this step');
// closes that are not Esc / hide go back to the mission
R.notch.close(); flush(); tick(1000);
assert.equal(R.notch.active, true); assert.equal(label.textContent.startsWith('Step 2 of 3'), true);
// a quiet end of a turn (nothing to say) does not close it either
R.notch.begin(); R.notch.done({ quiet: true }); flush(); tick(10);
assert.equal(R.notch.active, true); assert.equal(label.textContent.startsWith('Step 2 of 3'), true);
// the seconds count on the mission label too
tick(20_000); frames();
assert.match(label.textContent, /^Step 2 of 3: Write the essay · 1m \d\ds$/);

// E3: the pill fades after ~7 s with no new step (clock injected), comes back on a new step / question / end / error, never hides an approval or an error
R.notch.close(true); flush(); tick(1000);
R.notch.work('Step 1 of 3: Open Google Docs', 'mission');
assert.ok(!capsule.classList.contains('idle'), 'visible when a step starts');
tick(5000); frames(); assert.ok(!capsule.classList.contains('idle'), 'still visible at 5 s');
tick(3000); frames(); assert.ok(capsule.classList.contains('idle'), 'faded after ~8 s with no new step');
assert.equal(R.notch.active, true, 'faded, not closed: the mission is still on');
R.notch.work('Step 2 of 3: Write the essay', 'mission');
assert.ok(!capsule.classList.contains('idle'), 'a new step brings it back');
tick(9000); frames(); assert.ok(capsule.classList.contains('idle'));
R.notch.prompt('Send it?', ['Allow', "Don't allow"], noop);
assert.ok(!capsule.classList.contains('idle'), 'a question brings it back');
tick(20_000); frames(); assert.ok(!capsule.classList.contains('idle'), 'an approval is never hidden');
R.notch.close(true); flush(); tick(1000);
R.notch.work('Step 3 of 3: Save', 'mission'); tick(9000); frames(); assert.ok(capsule.classList.contains('idle'));
R.notch.workEnd('mission', { status: 'failed', text: 'It did not work out.' }); flush();
assert.ok(!capsule.classList.contains('idle'), 'an error is shown');
tick(60_000); frames(); assert.ok(!capsule.classList.contains('idle'), 'an error is never hidden');
R.notch.close(true); flush(); tick(1000);
R.notch.work('Step 1 of 1: x', 'mission'); tick(9000); frames(); assert.ok(capsule.classList.contains('idle'));
R.notch.workEnd('mission', { status: 'done', checked: true, text: 'All good.' }); flush();
assert.ok(!capsule.classList.contains('idle'), 'the end brings it back');
R.notch.close(true); flush(); tick(1000);

// R1: a long single tool keeps its seconds counter (the hang indicator) on screen: only a mission step label between steps fades
R.notch.close(true); flush(); tick(1000);
R.notch.begin(); R.notch.tool('Compiling');
tick(30_000); frames(); assert.ok(!capsule.classList.contains('idle'), 'a running tool never fades');
assert.match(label.textContent, /^Compiling · 30s$/);
R.notch.close(true); flush(); tick(1000);

// the end, honestly worded
const end = (o) => { R.notch.workEnd('mission', o); flush(); };
end({ status: 'failed', text: 'The mission "write an essay" did not work out. Got stuck (nothing happened for 3 minutes) so I stopped.' });
assert.equal(mode(), 'error'); assert.equal(R.notch.active, true);
assert.ok(sr.textContent.includes('Got stuck (nothing happened for 3 minutes) so I stopped.'), 'the whole text is shown');
assert.ok(capsule.querySelector('.nc-text').children.map((c) => c.textContent).join('\\n').includes('Got stuck (nothing happened for 3 minutes) so I stopped.'), 'and drawn');
R.notch.close(); flush(); tick(120_000); frames(); flush();
// (no mission left: it closes now)
R.notch.close(true); flush(); tick(1000);
for (const [o, want] of [[{ status: 'done', checked: true, text: 'All good.' }, 'Done'], [{ status: 'done', checked: false, text: 'Made it.' }, 'Finished, not fully checked'], [{ status: 'partial', text: 'Half.' }, 'Partly done'], [{ status: 'stopped', text: 'Stopped.' }, 'Stopped']]) {
  R.notch.work('Step 1 of 1: x', 'mission');
  end(o);
  assert.equal(mode(), 'done', want); assert.equal(label.textContent, want, 'Done only when every step was checked');
  R.notch.close(true); flush(); tick(1000);
}
// Esc / hide really close, and forget the mission
R.notch.work('Step 1 of 1: x', 'mission');
R.notch.close(true); flush(); tick(1000);
assert.equal(R.notch.active, false);
R.notch.begin(); R.notch.done({ quiet: true }); flush(); tick(10);
assert.equal(R.notch.active, false, 'nothing left to keep it up');
// while a turn is on, the end does not talk over it
R.notch.close(true); flush();
R.notch._busy = () => true;
R.notch.work('Step 1 of 1: x', 'mission'); R.notch.begin(); R.notch.workEnd('mission', { status: 'failed', text: 'bad' });
assert.equal(mode(), 'think');
// a reset (the sidecar restarted, no mission any more): the mission label goes and the capsule folds; a turn on top is left alone
R.notch._busy = null;
R.notch.close(true); flush();
R.notch.work('Step 3 of 5: Write', 'mission');
assert.equal(R.notch.active, true);
R.notch.workReset(); flush(); tick(1000);
assert.equal(R.notch.active, false, 'a stale mission label does not keep the capsule up');
R.notch.work('Step 3 of 5: Write', 'mission'); R.notch.begin(); R.notch.tool('Searching the web');
R.notch.workReset();
assert.equal(label.textContent, 'Searching the web', 'a turn on top is not disturbed');
R.notch.text('ok'); R.notch.done(); flush(); tick(120_000); frames(); flush(); tick(1000);
assert.equal(R.notch.active, false, 'and once it is read, nothing brings the old mission back');
// "Done" only when nothing in the turn failed (a reply written after a failed tool is not "Done")
R.notch._busy = null; R.notch.close(true); flush(); tick(1000);
R.notch.begin(); R.notch.text('I will type it now.'); R.notch.done({ toolFailed: true }); flush();
assert.equal(mode(), 'done'); assert.equal(label.textContent, 'Finished, something failed');
R.notch.close(true); flush(); tick(1000);
R.notch.begin(); R.notch.text('All set.'); R.notch.done({ toolFailed: false }); flush();
assert.equal(label.textContent, 'Done', 'a clean turn still says Done');
R.notch.close(true); flush(); tick(1000);
console.log('notchwork tests: passed');
