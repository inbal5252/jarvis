// Extreme focus (30 Dec): distracting apps quit, distracting tabs closed, at once, with a push back to work. Run: npm test
import assert from 'node:assert/strict';
import { createExtremeFocus, distraction, parseExtreme, EXTREME_END } from '../extremefocus.mjs';

assert.deepEqual(distraction({ app: 'Google Chrome', url: 'https://www.youtube.com/watch?v=x' }), { kind: 'tab', app: 'Google Chrome', site: 'youtube.com' });
assert.deepEqual(distraction({ app: 'WhatsApp' }), { kind: 'app', app: 'WhatsApp' });
for (const f of [{ app: 'Google Chrome', url: 'https://docs.google.com/document/d/1' }, { app: 'Terminal' }, { app: 'Jarvis' }, { app: 'Claude' }, { app: 'Google Chrome' }, null])
  assert.equal(distraction(f), null, JSON.stringify(f));
assert.deepEqual(parseExtreme('Extreme focus for 2 hours on my essay'), { minutes: 120, task: 'my essay' });
assert.deepEqual(parseExtreme('lock in for 45 minutes'), { minutes: 45, task: '' });
assert.equal(parseExtreme('focus for 25 minutes'), null, 'plain focus stays plain');
assert.ok(EXTREME_END.test('stop extreme focus'));

{ // One tick: the tab is closed once and he hears one line; the same thing a second later is not closed twice.
  let t = 0; const done = [], said = [];
  const x = createExtremeFocus({ front: async () => ({ app: 'Google Chrome', url: 'https://youtube.com/' }), closeTab: async (a) => done.push(['tab', a]), quitApp: async (a) => done.push(['quit', a]), say: (l) => said.push(l), on: () => true, now: () => t, everyMs: 1e9 });
  await x.tick(); t += 1000; await x.tick();
  assert.deepEqual(done, [['tab', 'Google Chrome']]); assert.equal(said.length, 1); assert.match(said[0], /work/i);
  x.stop();
}
{ // Work in front: nothing is closed. The block over: it stops by itself.
  const done = []; let on = true;
  const x = createExtremeFocus({ front: async () => ({ app: 'Pages' }), closeTab: async () => done.push(1), quitApp: async () => done.push(1), say: () => {}, on: () => on, everyMs: 1e9 });
  x.start(); await x.tick(); assert.equal(done.length, 0); on = false; await x.tick(); assert.equal(x.active(), false);
}
console.log('extremefocus ok');
