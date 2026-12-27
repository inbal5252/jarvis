import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSpeakEyes, takeTurns } from '../speakeyes.mjs';

const rig = (o = {}) => {
  let on = false, active = false, pending = null; const log = [];
  const eyes = createSpeakEyes({ enabled: () => o.enabled !== false, isOn: () => on, set: (v) => { on = v; log.push(v); }, active: () => active,
    setTimer: (f) => { pending = f; return 1; }, clearTimer: () => { pending = null; } });
  return { eyes, log, get on() { return on; }, set on(v) { on = v; }, set active(v) { active = v; }, fire() { const f = pending; pending = null; f?.(); }, get armed() { return !!pending; } };
};
test('comes on with his voice and goes off after everything is quiet', () => {
  const r = rig(); r.eyes.begin(); assert.equal(r.on, true);
  r.active = true; r.eyes.release(); r.fire(); assert.equal(r.on, true, 'still answering'); assert.equal(r.armed, true, 'looks again');
  r.active = false; r.fire(); assert.equal(r.on, false);
});
test('an old turn ending while he talks again does not switch it off', () => {
  const r = rig(); r.eyes.begin(); r.eyes.release(); r.eyes.begin(); assert.equal(r.armed, false);
  r.active = true; r.eyes.release(); r.fire(); assert.equal(r.on, true);
});
test('a feed he turned on himself is never touched', () => {
  const r = rig(); r.on = true; r.eyes.begin(); r.eyes.release(); assert.equal(r.armed, false); assert.equal(r.on, true);
  const s = rig(); s.eyes.begin(); s.eyes.manual(); s.eyes.release(); assert.equal(s.armed, false); assert.equal(s.on, true);
});
test('switched off: nothing comes on', () => { const r = rig({ enabled: false }); r.eyes.begin(); assert.deepEqual(r.log, []); });
test('camera and screen take turns, and a silent feed gives its turn away', async () => {
  let cam = 'c', scr = 's', camOn = true;
  const f = takeTurns([{ on: () => camOn, frame: async () => cam }, { on: () => true, frame: async () => scr }]);
  assert.deepEqual([await f(), await f(), await f(), await f()], ['c', 's', 'c', 's']);
  scr = null; assert.deepEqual([await f(), await f()], ['c', 'c']);
  scr = 's'; camOn = false; assert.deepEqual([await f(), await f()], ['s', 's']);
  scr = null; assert.equal(await f(), null);
});
test('wiring: every way a take ends lets the feeds rest, and chat can use the second key', () => {
  const src = readFileSync(new URL('../sidekick.mjs', import.meta.url), 'utf8');
  assert.match(src, /m\.type === 'voice_pcm_end' \|\| \(m\.type === 'voice_state' && m\.state !== 'listening'\)\) eyesRest\(\)/);
  assert.match(src, /const credsFor = async[^\n]*secondKeyCreds\(provider, model, scheduled\)/);
  assert.match(src, /if \(on === screenShare\.at > 0\) return;/);
});
