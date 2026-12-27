import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHelperLimit, parseLimit } from '../helperlimit.mjs';
import { createRoutines, findRoutines, parseRoutine } from '../routines.mjs';

const DAY = 864e5, at = (d, h, m = 0) => new Date(2026, 11, d, h, m).getTime(), ask = (instruction, startedAt, source = 'chat') => ({ instruction, startedAt, source, status: 'done' });
const now = at(27, 12), daily = [20, 21, 22, 23, 24, 26].map((d, i) => ask(i % 2 ? 'Hey Jarvis, open YouTube Studio.' : 'open youtube studio', at(d, 8, 5 + i * 3)));

test('finds what he asks at the same time, and nothing that acts for him', () => {
  const r = findRoutines([...daily, ...[6, 13, 20].map((d) => ask('show my week', at(d, 18, 2))), ...daily.map((x) => ask('send mom good morning', x.startedAt)), ...daily.map((x) => ask('(System note)', x.startedAt)), ...daily.map((x, i) => ask('play music', x.startedAt + i * 3 * 36e5))], now);
  assert.deepEqual(r.map((x) => x.key), ['open youtube studio', 'show my week']); assert.equal(r[0].days.length, 7); assert.ok(Math.abs(r[0].at - (8 * 60 + 12)) <= 5); assert.deepEqual(r[1].days, [0], 'only Sundays');
  assert.equal(findRoutines(daily.slice(0, 4), now).length, 0, 'four times is not enough'); assert.equal(findRoutines(daily.map((x) => ask(x.instruction, x.startedAt, 'scheduled')), now).length, 0, 'his own jobs do not count');
  for (const t of ['delete my downloads', 'open mail and reply to Dan', 'buy milk', 'text Erez hi', 'remind me to run']) assert.equal(findRoutines(daily.map((x) => ask(t, x.startedAt)), now).length, 0, t);
});
test('offers once, runs only after his yes, only when he is there, never twice', async () => {
  let t = now, here = true, busy = false, mem = null; const told = [], did = [], tasks = [...daily], r = createRoutines({ now: () => t, load: () => mem, save: (v) => { mem = JSON.parse(JSON.stringify(v)); }, tasks: async () => tasks, act: (w) => did.push(w), here: async () => here, busy: () => busy, tell: (x) => told.push(x) });
  assert.equal(r.said('do that by yourself'), null, 'nothing was offered'); await r.tick(); await r.tick(); assert.equal(told.length, 1); assert.match(told[0].body, /open youtube studio/i); t = at(28, 8, 10); await r.tick(); assert.equal(did.length, 0, 'not before his yes');
  assert.match(await r.said('do that by yourself'), /every day at 08:1/); await r.tick(); assert.equal(did.length, 0, 'it starts the next day'); t = at(29, 8, 20); here = false; await r.tick(); assert.equal(did.length, 0); here = true; busy = true; await r.tick(); assert.equal(did.length, 0); busy = false; await r.tick(); await r.tick(); assert.deepEqual(did, ['open youtube studio']);
  t = at(30, 11); await r.tick(); assert.equal(did.length, 1, 'too late: left out'); t = at(31, 8, 20); tasks.push(ask('open YouTube Studio', at(31, 7, 50))); await r.tick(); assert.equal(did.length, 1, 'he already asked');
  assert.match(await r.said('what are my routines'), /By myself: 1\./); assert.match(await r.said('stop routine 1'), /any more/); assert.equal(r.card().lines.length, 0); assert.equal(told.length, 1, 'a no stays a no');
  for (const x of ['no', 'yes', 'what are my goals', 'stop', 'do it']) assert.equal(parseRoutine(x), null, x);
});
test('the daily limit counts only what he starts on his own', async () => {
  let t = now; const config = {}, l = createHelperLimit({ config, save: () => {}, now: () => t }); assert.match(await l.said('limit the helpers to 2 a day'), /At most 2/); assert.equal(l.take(), null); assert.equal(l.take(), null); assert.match(l.take(), /limit for today: 2/); t += DAY; assert.equal(l.take(), null, 'a new day');
  assert.match(await l.said('how many helpers did you start by yourself today'), /1 of 2/); assert.match(await l.said('remove the helper limit'), /No limit/); assert.equal(parseLimit('at most 3 a day'), null); assert.equal(parseLimit('set a limit of 20 dollars'), null);
});
