import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
import { parseWebFast } from '../webfast.mjs';
import { createChromeDirect } from '../chromedirect.mjs';
import { skipAdNow, SKIP_SCRIPT, SKIP_AT_SCRIPT, SKIP_AT_JS } from '../skipad.mjs';
import { JS } from '../phonelivepage.mjs';

test('fast path leaves a second step after a comma, question mark or "and" to the usual way', () => {
  for (const said of ['search youtube for cats, send it to Dan', 'search google for flights to Rome, book the cheapest', 'search youtube for cats and delete my history',
    'search youtube for cats? Also email mom', 'search google for x & send it', 'play despacito on youtube in full screen', 'play the ad on youtube', 'watch me on youtube',
    'find out who emailed me on google', 'open youtube, send him a message']) assert.equal(parseWebFast(said), null, said);
  for (const said of ['open youtube, search for cats', 'open youtube and then search for cats', 'play eat, pray, love trailer on youtube', 'play tom and jerry on youtube'])
    assert.equal(parseWebFast(said)?.kind, 'youtube', said);
});

test('Stop also ends a fast request that is still waiting its turn', async () => {
  let release; const calls = [], gate = new Promise((r) => { release = r; });
  const run = async (args) => { calls.push(args.at(-1)); await gate; return '3'; };
  const d = createChromeDirect({ run, checkFetch: async () => ({ level: 'safe' }), sleep: async () => {} });
  const site = { kind: 'site', url: 'https://example.com/', name: 'x' };
  const first = d.quick(site), second = d.quick(site);
  await new Promise((r) => setImmediate(r)); d.halt(); release();
  assert.equal((await first).line, 'Stopped.'); assert.equal((await second).line, 'Stopped.');
  assert.equal(calls.length, 1);
});

test('only real YouTube addresses run the skip script, and no click without a real spot', async () => {
  for (const s of [SKIP_SCRIPT, SKIP_AT_SCRIPT]) { const text = s.join('\n'); assert.ok(!text.includes('contains "youtube.com/"')); assert.ok(text.includes('URL of t starts with "https://www.youtube.com/"')); }
  let clicks = 0;
  await skipAdNow({ run: async (a) => (a.at(-1) === `(${SKIP_AT_JS})()` ? '{"x":null,"y":5}' : 'video'), realClick: async () => { clicks++; }, wait: async () => {}, most: 1000 });
  assert.equal(clicks, 0);
});

test('without earphones a held translation is not stuck in a noisy room, nor lost on Stop', () => {
  const part = JS.slice(JS.indexOf('  function play(r'), JS.indexOf('  function sound(r'));
  const make = () => { let now = 10_000; const out = [], timers = [];
    const f = new Function('half', 'sound', 'setTimeout', 'Date', `${part}; return { play, hold };`)(true, (r, b) => out.push(b), (fn) => timers.push(fn), { now: () => now });
    return { ...f, out, step: (ms) => { now += ms; timers.splice(0).forEach((t) => t()); }, now: () => now }; };
  const noisy = make(), r = { loud: noisy.now() };
  noisy.play(r, 'a', 24000); assert.deepEqual(noisy.out, []);
  for (let i = 0; i < 100; i++) { r.loud = noisy.now(); noisy.step(100); }
  assert.deepEqual(noisy.out, ['a']);
  const stopped = make(), s = { loud: stopped.now() };
  stopped.play(s, 'b', 24000); s.dead = true; stopped.step(100);
  assert.deepEqual(stopped.out, ['b']);
});

test('Stop reaches the spoken "skip the ad"', () => {
  const src = readFileSync(new URL('../sidekick.mjs', import.meta.url), 'utf8');
  assert.match(src, /signal: skipHalt\.signal/); assert.match(src, /skipHalt\.abort\(\)/);
});
