// Fix C review C1 + I2: the suggestion chip's real click path. The REAL host.js (in a vm, with a fake capsule) shows it and turns a click into the message
// it sends the sidecar; that exact message goes into the sidecar's handler. Explicit ids, no keyboard focus, no typed y/n, nothing held back.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const { createSuggestions, handleSuggestionMessage } = await import('../suggest.mjs');

const noop = () => {};
const any = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : k in t ? t[k] : (t[k] = any())), apply: () => any(), construct: () => any() });
const invoked = [], calls = [];
let offered = null;
const notch = { enabled: true, speaking: false, active: true, close: (...a) => calls.push(['close', ...a]), begin: noop, think: noop, text: noop, tool: noop, work: noop, workEnd: noop, workReset: noop, done: noop, fail: noop, reset: noop, heard: noop, hello: noop, listen: noop, level: noop, yieldTo: noop,
  prompt: (...a) => { calls.push(['prompt', ...a]); return { close: noop }; },
  suggest: (q, choices, onChoose) => { offered = { q, choices, onChoose, closed: false }; calls.push(['suggest', q, choices]); return { close: () => { offered.closed = true; } }; } };
const agent = { visible: true, pos: { x: 0, y: 0 }, typing: () => false, working: noop, setAuto: noop, hand: { end: noop, begin: noop }, think: () => any(), say: () => any(), tool: () => any(), hide: noop, show: noop, act: noop, prompt: () => any(), cards: any(), focus: noop };
const window = { __TAURI__: { core: { invoke: (cmd, args) => { invoked.push([cmd, args]); return Promise.resolve(true); } } }, Roamie: { tiles: [{ creature: { agent } }], notch, agentHome: any(), ptr: () => false } };
const timers = [];
const ctx = { window, Roamie: window.Roamie, document: any(), navigator: { platform: 'Linux x86_64' }, performance, console, Math, JSON, Promise, Set, Map, WeakMap, Array, Object, String, Number, RegExp, Date, Symbol, Error,
  addEventListener: noop, setTimeout: (f, ms) => { timers.push({ f, ms }); return timers.length; }, clearTimeout: noop, setInterval: () => 0, clearInterval: noop, requestAnimationFrame: noop,
  matchMedia: () => ({ matches: false, addEventListener: noop }), innerWidth: 1512, innerHeight: 982, devicePixelRatio: 2, Path2D: any(), Image: any() };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(new URL('../../../roamies/host.js', import.meta.url), 'utf8'), ctx, { filename: 'host.js' });
const sentAll = () => invoked.filter(([c]) => c === 'sidecar_send').map(([, a]) => JSON.parse(JSON.stringify(a.msg)));
const sent = () => sentAll().filter((m) => !/^suggestion_(shown|declined)$/.test(m.type)); // the acks have their own checks below and in chipack.test.mjs

// the sidecar side, real
const runs = [], dismissed = [], closed = [];
const S = createSuggestions({ showChip: noop, notify: noop, speak: noop, run: (t) => runs.push(t), onDismiss: (id) => dismissed.push(id) });
const job = { id: 'job:j1:x', text: 'Your scheduled job Fetch news failed.', task: 'Look into why my scheduled job "Fetch news" failed.' };
const other = { id: 'job:j2:y', text: 'Another.', task: 'Do the other thing.' };
S.deliver(job, { live: true }); S.deliver(other, { live: true });

// I2: shown without the ask path: no focus (set_typing), no capsule prompt, nothing closed or cleared
invoked.length = 0; calls.length = 0;
window.__roamieHost({ kind: 'suggest', id: job.id, text: job.text, choices: ['Do it', 'Not now'] });
assert.ok(offered, 'the capsule is offered the suggestion'); assert.deepEqual(offered.choices, ['Do it', 'Not now']);
assert.ok(!invoked.some(([c]) => c === 'set_typing'), 'no keyboard focus is taken');
assert.ok(!calls.some((c) => c[0] === 'prompt' || c[0] === 'close'), 'not the ask card, and nothing on screen is closed');
// a typed y/n goes nowhere: there is no ask open for the hidden field to answer
const field = ctx.document; // the hidden field only answers an open ask
assert.deepEqual(sent(), [], 'nothing is sent until a click'); assert.deepEqual(sentAll(), [{ type: 'suggestion_shown', id: job.id }], 'only the ack that it was shown');

// C1: the real click on "Do it" -> the message host.js sends -> the sidecar handler -> the stored task, once
offered.onChoose(0);
const [m1] = sent();
assert.deepEqual(m1, { type: 'suggestion_answer', id: job.id, action: 'accept' });
assert.equal(handleSuggestionMessage(m1, S, (id) => closed.push(id)), true);
assert.deepEqual(runs, [job.task]); assert.deepEqual(closed, [job.id]);
assert.equal(handleSuggestionMessage(m1, S, noop), false, 'a repeated click starts nothing'); assert.equal(runs.length, 1);
// "Not now" dismisses (and never starts it)
invoked.length = 0; window.__roamieHost({ kind: 'suggest', id: other.id, text: other.text, choices: ['Do it', 'Not now'] });
offered.onChoose(1);
const [m2] = sent();
assert.deepEqual(m2, { type: 'suggestion_answer', id: other.id, action: 'dismiss' });
handleSuggestionMessage(m2, S, noop);
assert.deepEqual(dismissed, [other.id]); assert.equal(runs.length, 1); assert.equal(S.accept(other.id), false);
// an unknown id, a made-up action or a missing id does nothing
for (const bad of [{ type: 'suggestion_answer', id: 'nope', action: 'accept' }, { type: 'suggestion_answer', id: job.id, action: 'run' }, { type: 'suggestion_answer', action: 'accept' }, { type: 'suggestion_answer', id: other.id, action: 'accept' }]) assert.equal(handleSuggestionMessage(bad, S, noop), false, JSON.stringify(bad));
assert.equal(runs.length, 1);
// the notification's click uses the same handler
const S2 = createSuggestions({ showChip: noop, notify: noop, speak: noop, run: (t) => runs.push(t) });
S2.deliver({ id: 'n1', text: 't', task: 'Task N.' }, { live: true });
assert.equal(handleSuggestionMessage({ type: 'proactive_accept', id: 'n1' }, S2, noop), true); assert.equal(runs.at(-1), 'Task N.');

// an OK chip has nothing to run (accept is false), but it was answered: its id is not kept (sidekick's chipFor)
const S3 = createSuggestions({ showChip: noop, notify: noop, speak: noop, run: noop }); S3.deliver({ id: 'ok1', text: 'Note.' }, { live: true });
const closedOk = []; assert.equal(handleSuggestionMessage({ type: 'suggestion_answer', id: 'ok1', action: 'accept' }, S3, (id) => closedOk.push(id)), false); assert.deepEqual(closedOk, ['ok1'], 'the chip id is cleared after an OK answer');
// a capsule that is busy (a reply, a turn) declines: nothing shown, nothing sent, the notification path still works
invoked.length = 0; notch.suggest = () => null;
window.__roamieHost({ kind: 'suggest', id: 'z', text: 'x', choices: ['Do it', 'Not now'] });
assert.deepEqual(sent(), []); assert.deepEqual(sentAll(), [{ type: 'suggestion_declined', id: 'z' }], 'declined, so the sidecar keeps it queued');
// the sidecar can take it back (accepted from the notification)
notch.suggest = (q, c, f) => { offered = { f, closed: false }; return { close: () => { offered.closed = true; } }; };
window.__roamieHost({ kind: 'suggest', id: 'y', text: 'x', choices: ['OK', 'Not now'] });
window.__roamieHost({ kind: 'suggest_clear', id: 'y' });
assert.equal(offered.closed, true);

// the sidecar's own side of it: not an ask (no pending entry, so agent and mission news is never held back)
const side = fs.readFileSync(new URL('../sidekick.mjs', import.meta.url), 'utf8');
const chip = side.slice(side.indexOf('function showSuggestionChip'), side.indexOf('const suggestions = createSuggestions'));
assert.match(chip, /kind: 'suggest'/); assert.doesNotMatch(chip, /pending\.set|kind: 'ask'/);
console.log('suggestion chip click path: passed');
