import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { createMacPad, padOrder, PAD_KEYS } from '../macpad.mjs';

function rig(over = {}) {
  const got = [], logs = [], st = { allowed: true, app: 'Notes', locked: false, starts: 0, t: 0, trusted: true, child: null };
  const start = () => { st.starts++; const c = new EventEmitter(); c.stdin = new PassThrough(); c.stdout = new PassThrough(); c.kill = () => {}; c.stdin.on('data', (d) => String(d).trim().split('\n').forEach((l) => got.push(JSON.parse(l)))); st.child = c; setTimeout(() => c.stdout.write(`${JSON.stringify({ ready: true, trusted: st.trusted, x: 100, y: 50, w: 1000, h: 500 })}\n`), 2); return c; };
  const p = createMacPad({ allowed: () => st.allowed, helper: () => '/x/pointer', start, front: async () => ({ app: st.app }), isPrivate: (f) => f.app === '1Password', locked: async () => st.locked, now: () => (st.t += 1000), log: (k, d) => logs.push([k, d]), ...over });
  return { p, got, logs, st };
}
const wait = (ms = 5) => new Promise((r) => { setTimeout(r, ms); });

test('only the fixed orders pass, with every number inside its limits', () => {
  assert.deepEqual(padOrder({ m: 'by', dx: 5000, dy: -2 }), { m: 'by', dx: 900, dy: -2 }); assert.deepEqual(padOrder({ m: 'at', x: 2, y: -1, do: 'click' }), { m: 'at', x: 1, y: 0, do: 'click' });
  for (const bad of [null, 'x', {}, { m: 'run', cmd: 'ls' }, { m: 'by', dx: 'a', dy: 1 }, { m: 'at', x: 0, y: 0, do: 'launch' }, { m: 'key', k: 'cmd+q' }, { m: 'key', k: 'constructor' }, { m: 'type', t: '' }, { m: 'type', t: 5 }, { m: 'scroll', dy: NaN }]) assert.equal(padOrder(bad), null, JSON.stringify(bad));
  assert.equal(padOrder({ m: 'type', t: 'שלום\u0007 a\r\nb' }).t, 'שלום a\nb'); assert.equal(padOrder({ m: 'type', t: 'x'.repeat(5000) }).t.length, 1000); for (const k of PAD_KEYS) assert.ok(padOrder({ m: 'key', k }));
});

test('moves, clicks, drags and types; what he types is in no log', async () => {
  const { p, got, logs, st } = rig(); let r = await p.take([]); assert.deepEqual([r.ok, r.x, r.y], [true, 0.1, 0.1]);
  r = await p.take([{ m: 'by', dx: 50, dy: 25 }, { m: 'click' }, { m: 'at', x: 0.5, y: 0.5, do: 'double' }, { m: 'key', k: 'copy' }, { m: 'type', t: 'my secret words' }]); await wait();
  assert.deepEqual(got, [{ m: 'move', x: 150, y: 75 }, { m: 'click', n: 1, x: 150, y: 75 }, { m: 'click', n: 2, x: 500, y: 250 }, { m: 'key', k: 'c', mods: ['cmd'] }, { m: 'type', t: 'my secret words' }]);
  st.child.stdout.write('{"his":true,"x":10,"y":20}\n'); await wait(); r = await p.take([{ m: 'by', dx: 1, dy: 1 }]); assert.equal(r.x, 0.011, 'his own mouse moved: it goes on from there');
  got.length = 0; await p.take([{ m: 'down' }, { m: 'by', dx: 9, dy: 9 }]); p.stop(); await wait(); assert.equal(got.at(-1).m, 'up', 'nothing stays held'); assert.ok(!JSON.stringify(logs).includes('secret')); assert.equal(st.starts, 1);
});

test('off, private window, locked, not trusted: nothing moves and he is told what to do', async () => {
  const { p, got, st } = rig(); st.allowed = false; assert.match((await p.take([{ m: 'click' }])).say, /Allow it once on your Mac/); assert.equal(st.starts, 0);
  st.allowed = true; st.app = '1Password'; assert.equal((await p.take([{ m: 'type', t: 'x' }])).held, true); assert.equal(st.starts, 0);
  st.app = 'Notes'; st.locked = true; st.t += 9000; assert.match((await p.take([{ m: 'click' }])).say, /locked/); st.locked = false; st.trusted = false; assert.match((await p.take([{ m: 'click' }])).say, /Accessibility/); assert.equal(p.running, false); await wait(); assert.deepEqual(got, []);
  assert.match((await rig({ helper: () => null }).p.take([])).say, /Update Jarvis/);
});
