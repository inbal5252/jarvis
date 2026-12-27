import test from 'node:test'; import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events'; import { PassThrough } from 'node:stream';
import { createOsaRunner, splitArgs, RUNNER } from '../osaserver.mjs';

const ARGS = ['-e', 'on run argv', '-e', 'return item 1 of argv', '-e', 'end run', '--', 'שלום "x"'];
// A runner process in memory: answer(request, child) replies, stays silent or dies.
function fake(answer = (q) => ({ ok: true, out: q.argv[0] }), { ready = true } = {}) {
  const made = [], seen = [], fell = [];
  const spawn = () => {
    const c = new EventEmitter(); c.stdout = new PassThrough(); c.killed = false; c.kill = () => { c.killed = true; };
    c.stdin = Object.assign(new EventEmitter(), { write: (line) => { assert.ok(/^[\x00-\x7f]*$/.test(line)); const q = JSON.parse(line); seen.push(q); setImmediate(() => { const r = answer(q, c); if (r) c.stdout.write(`${JSON.stringify({ id: q.id, ...r })}\n`); }); } });
    made.push(c); setImmediate(() => ready !== null && c.stdout.write(`{"ready":${ready}}\n`)); return c;
  };
  const fallback = async (args) => { fell.push(args); return 'fallback'; };
  return { made, seen, fell, r: createOsaRunner({ spawn, fallback, readyMs: 50 }) };
}

test('the runner program parses and the arguments are split', () => {
  new Function('ObjC', `${RUNNER}`);
  assert.deepEqual(splitArgs(ARGS), { source: 'on run argv\nreturn item 1 of argv\nend run', argv: ['שלום "x"'] });
  assert.equal(splitArgs(['-l', 'JavaScript']), null);
});

test('one process serves many calls', async () => {
  const f = fake();
  assert.equal(await f.r.run(ARGS), 'שלום "x"'); assert.equal(await f.r.run(ARGS), 'שלום "x"');
  assert.equal(f.made.length, 1); assert.equal(f.fell.length, 0); f.r.close();
});

test('a script error is told the way osascript tells it, with no second try', async () => {
  const f = fake(() => ({ ok: false, error: 'Not authorized to send Apple events', number: -1743 }));
  await assert.rejects(f.r.run(ARGS, { replay: true }), /-1743/); assert.equal(f.fell.length, 0); f.r.close();
});

test('not ready: a plain osascript call, and after three times the runner is left alone', async () => {
  const f = fake(undefined, { ready: false });
  for (let i = 0; i < 4; i++) assert.equal(await f.r.run(ARGS), 'fallback');
  assert.equal(f.made.length, 3); assert.equal(f.seen.length, 0);
});

test('a crash mid-call is replayed only when the call just reads; the next call restarts', async () => {
  let die = true; const f = fake((q, c) => { if (die) { c.emit('exit', 1); return null; } return { ok: true, out: 'again' }; });
  await assert.rejects(f.r.run(ARGS), /may or may not have happened/); assert.equal(f.fell.length, 0);
  assert.equal(await f.r.run(ARGS, { replay: true }), 'fallback');
  die = false; assert.equal(await f.r.run(ARGS), 'again'); assert.equal(f.made.length, 3); f.r.close();
});

test('a timeout kills the process and says so', async () => {
  const f = fake(() => null);
  await assert.rejects(f.r.run(ARGS, { timeout: 30 }), (e) => e.killed === true);
  assert.ok(f.made[0].killed); assert.equal(f.fell.length, 0);
});

test('Stop rejects the waiting call and the queued one at once', async () => {
  const f = fake(() => null), ctl = new AbortController();
  const a = f.r.run(ARGS, { signal: ctl.signal }), b = f.r.run(ARGS, { signal: ctl.signal });
  setTimeout(() => ctl.abort(), 20);
  await assert.rejects(a, { name: 'AbortError' }); await assert.rejects(b, { name: 'AbortError' });
  assert.ok(f.made[0].killed); assert.equal(f.seen.length, 1); assert.equal(f.fell.length, 0);
});
