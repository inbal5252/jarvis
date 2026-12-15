// Stale screen answers: get_context re-reads the front window every time (forced poll), and says when it checked.
import assert from 'node:assert/strict';
import { createContext } from '../context.mjs';
import { createTools } from '../tools.mjs';
import { LIVE_NOTE } from '../geminilive.mjs';

let t = 1000;
let front = { app: 'Steam', windowTitle: 'Some Game' }, reads = 0;
const ctx = createContext({ readFront: async () => { reads++; return front; }, now: () => t, setTimer: () => ({}), clearTimer: () => {}, gitRoot: () => null });
assert.equal(await ctx.poll(), true);
assert.equal(ctx.getContext().app, 'Steam');
front = { app: 'Claude', windowTitle: 'Chat' };
t += 100; // inside the min read gap: a plain poll does nothing
await ctx.poll(); assert.equal(reads, 1); assert.equal(ctx.getContext().app, 'Steam');
await ctx.poll({ force: true }); assert.equal(reads, 2); assert.equal(ctx.getContext().app, 'Claude');
// force still ignores the Jarvis/Roamies front window
front = { app: 'Jarvis', windowTitle: 'x' };
await ctx.poll({ force: true }); assert.equal(ctx.getContext().app, 'Claude');
// force also gets through the reading guard (a read in flight)
{
  let release, n = 0;
  const slow = createContext({ readFront: () => { n++; return n === 1 ? new Promise((r) => { release = () => r({ app: 'A', windowTitle: '' }); }) : Promise.resolve({ app: 'B', windowTitle: '' }); }, now: () => t, setTimer: () => ({}), clearTimer: () => {}, gitRoot: () => null });
  const first = slow.poll();
  await slow.poll({ force: true });
  assert.equal(slow.getContext().app, 'B');
  release(); await first;
}

// every path of a forced poll answers: unchanged front, Jarvis front, failure, disabled
{
  let f = { app: 'Notes', windowTitle: 'a' }, on = true;
  const c = createContext({ readFront: async () => { if (f instanceof Error) throw f; return f; }, enabled: () => on, now: () => t, setTimer: () => ({}), clearTimer: () => {}, gitRoot: () => null });
  assert.equal(await c.poll({ force: true }), true);
  assert.equal(await c.poll({ force: true }), true, 'same window: still a fresh read');
  f = { app: 'Jarvis', windowTitle: '' }; assert.equal(await c.poll({ force: true }), true, 'Jarvis in front: the read happened');
  f = new Error('x'); assert.equal(await c.poll({ force: true }), false);
  on = false; f = { app: 'Notes', windowTitle: 'a' }; assert.equal(await c.poll({ force: true }), false);
}
// get_context: forced read first, fresh answer with checkedAt and fresh: true
const noop = () => {};
const base = { allowActions: () => false, ui: noop, ask: async () => false, openUrl: noop, onCommitments: noop, showList: noop, fmtWhen: String, commitmentsText: () => '', userName: 'Test' };
const calls = [];
const live = createContext({ readFront: async () => front, now: () => t, setTimer: () => ({}), clearTimer: () => {}, gitRoot: () => null });
const tools = createTools({ ...base, context: { getContext: () => live.getContext(), poll: (o) => { calls.push(o); return live.poll(o); } } }).tools;
const gc = tools.find((x) => x.name === 'get_context');
front = { app: 'Steam', windowTitle: 'Game' };
let r = JSON.parse(await gc.execute({}));
assert.equal(r.app, 'Steam'); assert.equal(r.fresh, true); assert.match(r.checkedAt, /\d/);
front = { app: 'Claude', windowTitle: 'Chat' };
r = JSON.parse(await gc.execute({}));
assert.equal(r.app, 'Claude', 'a second call sees the new front window at once');
r = JSON.parse(await gc.execute({})); assert.equal(r.fresh, true, 'unchanged front window: still fresh');
r = JSON.parse(await gc.execute({})); assert.deepEqual(calls.slice(0, 2), [{ force: true }, { force: true }]);
// without a poll function it still answers from the last check
const old = createTools({ ...base, context: { getContext: () => live.getContext() } }).tools.find((x) => x.name === 'get_context');
assert.equal(JSON.parse(await old.execute({})).app, 'Claude');

// descriptions and the live note say: call again every time
const shot = tools.find((x) => x.name === 'take_screenshot');
for (const d of [gc.description, shot.description]) assert.match(d, /every time/i);
assert.match(gc.description, /never reuse/i);
assert.match(shot.description, /never answer/i);
assert.match(LIVE_NOTE, /unless take_screenshot ran this turn/);
console.log('freshcontext ok');
