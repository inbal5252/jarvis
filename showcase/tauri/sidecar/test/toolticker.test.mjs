// A long tool call must not look like "nothing happened": while one is open the worker sends a tick every ~20 s (M4).
import assert from 'node:assert/strict';
import { createToolTicker, TOOL_TICK_MS } from '../toolticker.mjs';

assert.ok(TOOL_TICK_MS <= 30_000, 'well inside the 3 minute stuck limit');
let t = 0, ticks = 0;
const timers = new Set();
const k = createToolTicker({ tick: () => ticks++, everyMs: 20_000, now: () => t, setTimer: (fn) => { const h = { fn }; timers.add(h); return h; }, clearTimer: (h) => timers.delete(h) });
const fire = () => { for (const h of [...timers]) h.fn(); };
fire(); assert.equal(ticks, 0, 'nothing open: no tick');
k.start('a'); assert.equal(timers.size, 1, 'one timer while a call is open');
fire(); fire(); assert.equal(ticks, 2, 'a tick for each interval while open');
k.start('b'); k.end('a'); fire(); assert.equal(ticks, 3, 'still open (b)');
k.end('b'); assert.equal(timers.size, 0, 'the timer stops when none is open');
k.end('zzz'); assert.equal(timers.size, 0, 'an unknown end is harmless');
k.start('c'); k.stop(); assert.equal(timers.size, 0, 'stop() clears everything');
console.log('tool ticker tests: passed');
