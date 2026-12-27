import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createWakeScene, parseScene, sceneText } from '../wakescene.mjs';
import { brainMap, mapCard, parseMap } from '../brainmap.mjs';

test('what he says about the clap and the unlock', () => {
  assert.deepEqual(parseScene('When I clap, play music.'), { do: 'scene', music: true, workspace: null });
  assert.deepEqual(parseScene('Hey Jarvis, when I clap twice open my school workspace and play some lofi beats on Spotify'), { do: 'scene', music: 'lofi beats', workspace: 'school' });
  assert.deepEqual(parseScene('play my music when I clap'), { do: 'scene', music: true, workspace: null });
  for (const t of ['when I clap, delete my files', 'when I clap, send Erez a message', 'when I say go, play music', 'play music', 'I clap when I play music', 'why do people clap']) assert.equal(parseScene(t), null, t);
  assert.deepEqual([parseScene('when I clap just give me the briefing'), parseScene('stop playing music when I clap'), parseScene('what happens when I clap?')].map((x) => x.do), ['none', 'none', 'ask']);
  assert.deepEqual([parseScene('Welcome me when I unlock my Mac in the morning'), parseScene("don't greet me when I unlock my Mac")].map((x) => x.on), [true, false]); assert.equal(sceneText({ workspace: 'school', music: 'jazz' }), 'open your school workspace and play jazz');
});

function rig(s = {}) {
  let v = s, t = new Date('2026-12-28T08:00:00').getTime(); const did = [], st = { free: false, locked: true, busy: false };
  const w = createWakeScene({ get: () => v, set: (x) => { v = x; }, free: () => st.free, open: async (n) => did.push(`open ${n}`), play: async (m) => did.push(`play ${m}`), workspaces: () => ['school work'], locked: async () => st.locked, greet: () => did.push('greet'), busy: () => st.busy, now: () => t, wait: async (ms) => { t += ms; await new Promise((r) => { setImmediate(r); }); if (did.length > 50) throw new Error('loop'); } });
  return { w, did, st, get: () => v, day: (n) => { t += n * 864e5; } };
}
test('the two things wait until the briefing has been said, and Stop cancels them', async () => {
  const r = rig({ music: true, workspace: 'school' }); setTimeout(() => { r.st.free = true; }, 0); await r.w.after(); assert.deepEqual(r.did, ['open school', 'play true']);
  const c = rig({ music: true }); const p = c.w.after(); c.w.cancel(); c.st.free = true; await p; assert.deepEqual(c.did, []); const never = rig({ music: true }); await never.w.after(); assert.deepEqual(never.did, [], 'busy for four minutes: left out');
  assert.match(r.w.said('when I clap, open my office workspace'), /no workspace called “office”/); assert.match(r.w.said('when I clap, do nothing else'), /nothing else/); assert.equal(r.get().music, null);
});
test('the welcome: once a day, only from locked to unlocked, off until asked', async () => {
  const r = rig(); assert.equal(await r.w.look(), false); assert.match(r.w.said('welcome me when I unlock my Mac'), /From tomorrow/); await r.w.look(); r.st.locked = false; assert.equal(await r.w.look(), false, 'not today'); r.day(1);
  assert.equal(await r.w.look(), false, 'it was open all the time'); r.st.locked = true; await r.w.look(); r.st.locked = false; r.st.busy = true; assert.equal(await r.w.look(), false); r.st.busy = false; r.st.locked = true; await r.w.look(); r.st.locked = false; assert.equal(await r.w.look(), true); r.st.locked = true; await r.w.look(); r.st.locked = false; assert.equal(await r.w.look(), false, 'once'); assert.deepEqual(r.did, ['greet']);
});
test('the map: only what he keeps, linked where one names another', () => {
  const m = brainMap({ projects: ['Jarvis', 'Roamies'], ideas: ['A widget for Jarvis', '', null], people: ['Erez Cohen'], memory: ['Erez’s birthday is 3 May', 'x'.repeat(300)], goals: ['Read 12 books'] });
  assert.equal(m.nodes.length, 7); assert.ok(m.nodes.every((n) => n.t.length <= 91)); const say = m.links.map(([a, b]) => `${m.nodes[a].t}>${m.nodes[b].t}`); assert.deepEqual(say, ['Jarvis>A widget for Jarvis', 'Erez Cohen>Erez’s birthday is 3 May']);
  assert.equal(mapCard({ ideas: ['one'] }), null); for (const t of ['show my brain map', 'Jarvis, open my brain map', '3d map of my mind']) assert.ok(parseMap(t), t); assert.ok(!parseMap('show me a map of Paris'));
});
