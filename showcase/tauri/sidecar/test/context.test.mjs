// Context awareness: project detection, privacy, debounce, speaking gate, relevance, setting, failures. Run: npm test
import assert from 'node:assert/strict';
import { createContext, detectProject } from '../context.mjs';

// A fake clock with timers; advance(ms) runs what falls due.
function clock() {
  let t = 1000; const q = [];
  return {
    now: () => t,
    setTimer: (fn, ms) => { const h = { fn, at: t + ms }; q.push(h); return h; },
    clearTimer: (h) => { const i = q.indexOf(h); if (i >= 0) q.splice(i, 1); },
    async advance(ms) {
      const end = t + ms;
      await new Promise((r) => setImmediate(r)); // let pending reads finish and schedule their next timer
      for (;;) {
        q.sort((a, b) => a.at - b.at);
        if (!q.length || q[0].at > end) break;
        const h = q.shift(); t = h.at; await h.fn(); await new Promise((r) => setImmediate(r));
      }
      t = end;
    },
    pending: () => q.length,
  };
}
const make = (front, extra = {}) => {
  const c = clock(), events = [], errors = []; let reads = 0;
  const ctx = createContext({
    readFront: async () => { reads++; const f = typeof front === 'function' ? front() : front; if (f instanceof Error) throw f; return f; },
    now: c.now, setTimer: c.setTimer, clearTimer: c.clearTimer, onChange: (e) => events.push(e), onError: (e) => errors.push(e),
    gitRoot: () => null, ...extra,
  });
  return { c, ctx, events, errors, reads: () => reads };
};

// detects project from VS Code window title
assert.equal(detectProject({ app: 'Code', windowTitle: 'index.mjs — roamies-src — Visual Studio Code' }), 'roamies-src');
assert.equal(detectProject({ app: 'Code', windowTitle: '● sidekick.mjs - jarvis [Extension Development Host]' }), 'jarvis');
assert.equal(detectProject({ app: 'Code', windowTitle: 'Visual Studio Code' }), null);
assert.equal(detectProject({ app: 'Xcode', windowTitle: 'Roamies — AppDelegate.swift' }), 'Roamies');
assert.equal(detectProject({ app: 'Terminal', windowTitle: 'inbal@mac:~/Developer/roamies-src' }, { gitRoot: () => null }), 'roamies-src');
assert.equal(detectProject({ app: 'Terminal', windowTitle: 'api — -zsh — 80×24' }), 'api');
assert.equal(detectProject({ app: 'Safari', windowTitle: 'a — b' }), null);

// detects project from git root of a file path
assert.equal(detectProject({ app: 'TextEdit', windowTitle: 'notes.txt', path: '/Users/i/Developer/proj-x/src/notes.txt' }, { gitRoot: (p) => (p.startsWith('/Users/i/Developer/proj-x') ? '/Users/i/Developer/proj-x' : null) }), 'proj-x');
{
  const seen = [];
  const { ctx, c } = make({ app: 'Code', windowTitle: 'a.js', path: '/w/app/a.js' }, { gitRoot: (p) => { seen.push(p); return '/w/app'; } });
  await ctx.poll();
  assert.equal(ctx.getContext().project, 'app'); assert.equal(ctx.getContext().activity, 'coding'); assert.ok(seen.length);
}

// ignores password-manager and BLOCK-path windows
for (const front of [
  { app: '1Password', windowTitle: 'Vault' },
  { app: 'Safari', windowTitle: 'Sign in to GitHub' },
  { app: 'Chrome', windowTitle: 'Reset password — Example' },
  { app: 'TextEdit', windowTitle: 'x.txt', path: '/Users/i/.ssh/config' },
  { app: 'Terminal', windowTitle: 'i@mac:~/.aws' },
  { app: 'Code', windowTitle: 'notes — key sk-abcdefghijklmnopqrstuvwx' },
]) {
  const { ctx } = make(front, { isBlockedPath: (p) => /\.(ssh|aws)(\/|$)/.test(p) });
  await ctx.poll();
  assert.deepEqual({ ...ctx.getContext(), since: 0 }, { app: front.app, windowTitle: '', project: null, activity: 'private', since: 0 }, front.app + front.windowTitle);
  assert.equal(ctx.summaryForPrompt('what is this?', 'coding'), '');
}

// debounces rapid app switching to one event
{
  const apps = ['Safari', 'Notes', 'Slack', 'Code']; let i = 0;
  const { ctx, c, events } = make(() => ({ app: apps[Math.min(i++, 3)], windowTitle: 'w' }), { debounceMs: 5000 }); // reads are 2 s apart, so settling is longer than that
  ctx.start();
  await c.advance(0);
  await c.advance(2000); await c.advance(2000); await c.advance(2000); // three more reads, 2 s apart (the 2 s cap)
  assert.equal(events.length, 0, 'still settling');
  await c.advance(9000);
  assert.equal(events.length, 1); assert.equal(events[0].type, 'context-changed'); assert.equal(events[0].context.app, 'Code');
  await c.advance(10_000);
  assert.equal(events.length, 1, 'no repeat while nothing changes');
  ctx.stop();
}

// reads are capped at one per 2 s
{
  const { ctx, c, reads } = make({ app: 'Code', windowTitle: 'a — b' }, { pollMs: 500 });
  ctx.start(); await c.advance(0);
  for (let i = 0; i < 10; i++) { await ctx.poll(); await c.advance(100); }
  assert.ok(reads() <= 1 + Math.ceil(1000 / 2000) + 1, `reads ${reads()}`);
  ctx.stop();
}

// never emits while speaking and emits after
{
  let speaking = true;
  const { ctx, c, events } = make({ app: 'Code', windowTitle: 'a — b — Visual Studio Code' }, { isSpeaking: () => speaking });
  await ctx.poll();
  await c.advance(5000);
  assert.equal(events.length, 0, 'silent while speaking');
  assert.equal(ctx.getContext().project, 'b', 'getContext still current');
  speaking = false;
  await c.advance(1600);
  assert.equal(events.length, 1);
  await c.advance(5000);
  assert.equal(events.length, 1);
}

// summaryForPrompt empty when not relevant
{
  const { ctx } = make({ app: 'Code', windowTitle: 'a.js — proj — Visual Studio Code' });
  await ctx.poll();
  assert.equal(ctx.summaryForPrompt('what is the weather tomorrow', 'everyday'), '');
  assert.match(ctx.summaryForPrompt('can you fix this?', 'everyday'), /coding in Code.*project proj/);
  assert.match(ctx.summaryForPrompt('what I\'m working on', 'everyday'), /project proj/);
  assert.match(ctx.summaryForPrompt('hello', 'coding'), /project proj/);
  assert.ok(!ctx.summaryForPrompt('hello', 'coding').includes('\n'));
}

// setting off => no polling
{
  let on = false;
  const { ctx, c, reads } = make({ app: 'Code', windowTitle: 'a' }, { enabled: () => on });
  ctx.start(); await c.advance(20_000);
  assert.equal(reads(), 0); assert.equal(c.pending(), 0);
  assert.equal(ctx.summaryForPrompt('this', 'coding'), '');
  on = true; ctx.start(); await c.advance(0); assert.equal(reads(), 1);
  on = false; await c.advance(10_000); const r = reads(); await c.advance(20_000);
  assert.equal(reads(), r, 'stops when switched off');
  ctx.stop();
}

// readFront failure is swallowed and reported once (honest, no loop)
{
  const { ctx, c, errors, reads } = make(new Error('helper missing'));
  ctx.start(); await c.advance(60_000);
  assert.equal(errors.length, 1); assert.match(errors[0].message, /helper missing/);
  assert.ok(reads() <= 5, `gave up after ${reads()} reads`);
  const before = reads(); await c.advance(60_000); assert.equal(reads(), before, 'no loop');
}
// the poller starts when the setting turns on after boot, with no second poller
{
  let on = false;
  const { ctx, c, reads } = make({ app: 'Code', windowTitle: 'a' }, { enabled: () => on });
  ctx.start(); await c.advance(10_000); assert.equal(reads(), 0);
  on = true; ctx.start(); ctx.start(); ctx.start(); await c.advance(0);
  assert.equal(reads(), 1); assert.equal(c.pending() <= 2, true, 'one poll timer (plus at most one debounce)');
  await c.advance(30_000); assert.ok(reads() <= 12, `one poller only: ${reads()}`);
  on = false; await c.advance(10_000); const r = reads(); await c.advance(10_000); assert.equal(reads(), r);
  on = true; ctx.start(); await c.advance(0); assert.equal(reads(), r + 1, 'restarts after being off');
  ctx.stop(); assert.equal(c.pending(), 0, 'no timers leaked');
}
console.log('context tests passed');
