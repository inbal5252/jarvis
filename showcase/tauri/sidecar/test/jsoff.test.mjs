// Page JavaScript refused by Chrome: the plain retry, what is remembered, and the real-mouse way with every check, pressing once. All fakes.
import test from 'node:test'; import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events'; import { PassThrough } from 'node:stream';
import { createOsaRunner } from '../osaserver.mjs';
import { createChromeDirect, SCRIPTS } from '../chromedirect.mjs';
import { skipAdNow, SKIP_TAB_SCRIPT } from '../skipad.mjs';
import { createSeen, videosIn } from '../seenclick.mjs';

const OFF = 'Google Chrome got an error: Executing JavaScript through AppleScript is turned off.';
const JS_ARGS = ['-e', 'on run argv', '-e', 'return (execute t javascript (item 1 of argv))', '-e', 'end run', '--', '1'];
const OTHER = ['-e', 'on run argv', '-e', 'return "x"', '-e', 'end run', '--', '1'];
function runner(plain) {
  const sent = [], fell = [], logs = [];
  const spawn = () => {
    const c = new EventEmitter(); c.stdout = new PassThrough(); c.kill = () => {};
    c.stdin = Object.assign(new EventEmitter(), { write: (line) => { const q = JSON.parse(line); sent.push(q); setImmediate(() => c.stdout.write(`${JSON.stringify(/javascript/.test(q.source) ? { id: q.id, ok: false, error: OFF, number: 12 } : { id: q.id, ok: true, out: 'kept' })}\n`)); } });
    setImmediate(() => c.stdout.write('{"ready":true}\n')); return c;
  };
  const r = createOsaRunner({ spawn, fallback: async (args) => { fell.push(args); return plain(); }, log: (k, d) => logs.push([k, d]) });
  return { r, sent, fell, logs };
}

test('a refusal is tried once plain, then page JavaScript goes plain and the rest stays in the runner', async () => {
  const f = runner(() => 'plain');
  assert.equal(await f.r.run(JS_ARGS), 'plain'); assert.equal(await f.r.run(JS_ARGS), 'plain');
  assert.equal(f.sent.length, 1); assert.equal(f.fell.length, 2);
  assert.equal(await f.r.run(OTHER), 'kept');
  assert.deepEqual(f.logs, [['osa_runner', { step: 'js_needs_plain', plainOk: true }]]); f.r.close();
});

test('when plain says off too it is one retry, and nothing is remembered', async () => {
  const f = runner(() => { throw new Error(OFF); });
  await assert.rejects(f.r.run(JS_ARGS), /turned off/); assert.equal(f.fell.length, 1);
  await assert.rejects(f.r.run(JS_ARGS), /turned off/); assert.equal(f.sent.length, 2);
  assert.equal(f.logs[0][1].plainOk, false); f.r.close();
});

const which = (args) => Object.keys(SCRIPTS).find((n) => JSON.stringify(args.slice(0, args.indexOf('--'))) === JSON.stringify(SCRIPTS[n].flatMap((l) => ['-e', l])));
function chrome({ url = 'https://shop.example/item', yes = true, hits = ['Watch now'], videoUrlAfterClick = true } = {}) {
  const calls = [], clicks = [], asked = [], went = []; let at = url;
  const run = async (args) => {
    const name = which(args), values = args.slice(args.indexOf('--') + 1); calls.push(name);
    if (name === 'js') throw new Error(OFF);
    if (name === 'info') return `${at}\nfalse\nA page`;
    if (name === 'newTab') { at = values[0]; return '7'; }
    if (name === 'goTab') { at = values[1]; went.push(at); return '7'; }
    if (name === 'active') return '7';
    return 'ok';
  };
  const seen = {
    find: async (words) => hits.filter((h) => h.toLowerCase().includes(words.toLowerCase())).map((text) => ({ text, x: 10, y: 200, window: 3 })),
    click: async (spot) => { clicks.push(spot.text); if (videoUrlAfterClick && /First/.test(spot.text)) at = 'https://www.youtube.com/watch?v=aaaaaaaaaaa'; },
  };
  const page = `<script>var ytInitialData = ${JSON.stringify({ a: [{ adSlotRenderer: { videoRenderer: { videoId: 'adadadadada', title: { runs: [{ text: 'Ad' }] } } } }, { videoRenderer: { videoId: 'aaaaaaaaaaa', title: { runs: [{ text: 'First video title here' }] } } }, { videoRenderer: { videoId: 'bbbbbbbbbbb', title: { runs: [{ text: 'Second one' }] } } }] })};</script>`;
  const d = createChromeDirect({ run, seen, fetchImpl: async () => ({ ok: true, text: async () => page }), checkFetch: async (u) => ({ level: /192\.168/.test(u) ? 'block' : 'safe', reason: 'private' }), ask: async (q) => { asked.push(q.placeholder); return yes ? 'Yes' : 'No'; }, isYes: (v) => v === 'Yes', sleep: async () => {} });
  return { d, calls, clicks, asked, went };
}
const click = (f, on) => f.d.tool.execute({ steps: [{ do: 'click', on }], current: true }, {});

test('a click step falls back to the real mouse and presses once', async () => {
  const f = chrome(), out = await click(f, 'Watch now');
  assert.deepEqual(f.clicks, ['Watch now']); assert.equal(f.asked.length, 0);
  assert.match(out, /pressed “Watch now” with the real mouse/); assert.doesNotMatch(out, /Then it stopped/);
  assert.match(out, /Allow JavaScript from Apple Events/);
});

test('buying asks first, a no presses nothing; human checks, uploads and private pages are refused', async () => {
  const no = chrome({ hits: ['Buy now'], yes: false }); await click(no, 'Buy now'); assert.equal(no.asked.length, 1); assert.equal(no.clicks.length, 0);
  const next = chrome({ hits: ['Continue'] }); await click(next, 'Continue'); assert.equal(next.asked.length, 1); assert.equal(next.clicks.length, 1);
  for (const words of ["I'm not a robot", 'Upload file']) { const f = chrome({ hits: [words] }); await click(f, words); assert.equal(f.clicks.length, 0, words); }
  const p = chrome({ url: 'https://192.168.0.1/' }); await click(p, 'Watch now'); assert.equal(p.clicks.length, 0);
});

test('play the first video: its title is clicked once, no second press or navigation', async () => {
  const f = chrome({ hits: ['First video title here'] });
  const r = await f.d.quick({ kind: 'youtube', query: 'x', play: true, n: 1 });
  assert.equal(r.ok, true); assert.match(r.line, /Playing “First video title here”/);
  assert.equal(f.clicks.length, 1); assert.equal(f.went.length, 0);
});

test('a title not on screen: the tab goes to the video instead, with no press', async () => {
  const f = chrome({ hits: [] });
  const r = await f.d.quick({ kind: 'youtube', query: 'x', play: true, n: 2 });
  assert.equal(r.ok, true); assert.equal(f.clicks.length, 0); assert.deepEqual(f.went, ['https://www.youtube.com/watch?v=bbbbbbbbbbb']);
  assert.equal(videosIn('nothing').length, 0);
});

test('skip ad without page JavaScript presses Skip on screen once', async () => {
  let shown = true; const clicks = [];
  const run = async (args) => { if (args.includes(SKIP_TAB_SCRIPT[0]) && args.some((a) => String(a).includes('javascript'))) throw new Error(OFF); return 'https://www.youtube.com/watch?v=1'; };
  const seen = { find: async (w) => (shown && w === 'Skip' ? [{ text: 'Skip navigation', x: 1, y: 1 }, { text: 'Skip ▷|', x: 5, y: 500 }] : []), click: async (h) => { clicks.push(h.text); shown = false; } };
  const line = await skipAdNow({ run, seen, wait: async () => {} });
  assert.match(line, /^Skipped the ad\./); assert.deepEqual(clicks, ['Skip ▷|']);
});

test('the helper looks in Chrome’s front window below its toolbar, and reads the screen when accessibility finds nothing', async () => {
  const asked = [];
  const hands = async (_s, cmd, ...args) => {
    asked.push([cmd, ...args]);
    if (cmd === 'locate') return { window: { id: 9, bounds: [0, 0, 800, 600] } };
    if (cmd === 'find-text') return { matches: [{ text: 'Go', match: 'exact', bounds: [10, 20, 40, 20] }] };
    if (cmd === 'ocr-find') return { matches: [{ text: 'Go', bounds: [100, 300, 40, 20] }] };
    return { ok: true };
  };
  const s = createSeen(hands), [hit] = await s.find('Go');
  assert.deepEqual(hit, { text: 'Go', x: 120, y: 310, window: 9 });
  await s.click(hit); assert.equal(JSON.parse(asked.at(-1)[1]).steps.filter((x) => x.do === 'click_at').length, 1);
});
