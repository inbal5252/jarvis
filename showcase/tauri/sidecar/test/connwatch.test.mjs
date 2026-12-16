// The "I'm back online" watch after a lost Live connection. Run: npm test
import assert from 'node:assert/strict';
import { createConnWatch } from '../connwatch.mjs';

function rig(answers, opts = {}) {
  const r = { t: 0, timers: [], back: 0, probed: 0 };
  r.w = createConnWatch({
    probe: async () => { const a = answers[Math.min(r.probed++, answers.length - 1)]; if (a instanceof Error) throw a; return a; },
    onBack: () => { r.back++; }, now: () => r.t, setTimer: (f, ms) => { r.timers.push({ f, ms }); return r.timers.length; }, clearTimer: (h) => { r.timers[h - 1].cleared = true; }, ...opts,
  });
  r.fire = async () => { const t = r.timers.filter((x) => !x.cleared && !x.done).at(-1); if (!t) return false; t.done = true; await t.f(); return true; };
  return r;
}
// goes up on the third look: told once
{
  const r = rig([false, false, true]);
  r.w.start(); r.w.start();
  assert.equal(r.timers.length, 1, 'start is idempotent');
  await r.fire(); await r.fire(); assert.equal(r.back, 0);
  await r.fire(); assert.equal(r.back, 1); assert.equal(r.w.watching, false);
  assert.equal(await r.fire(), false, 'nothing more after it was told');
}
// a probe that throws counts as still down; gives up after maxMs
{
  const r = rig([new Error('x')], { maxMs: 10_000 });
  r.w.start();
  await r.fire(); r.t = 5000; await r.fire(); assert.equal(r.w.watching, true);
  r.t = 10_000; await r.fire(); assert.equal(r.w.watching, false); assert.equal(r.back, 0);
}
// stop() cancels; a throwing onBack is harmless; it can start again later
{
  const r = rig([true], { onBack: () => { throw new Error('speaker'); } });
  r.w.start(); r.w.stop(); assert.equal(r.w.watching, false);
  r.w.start(); await r.fire(); assert.equal(r.w.watching, false);
}
console.log('connwatch ok');
