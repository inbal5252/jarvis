// The light at the top of the screen (working.mjs), and closing apps by the Dock (closeapps.mjs).
import { test } from 'node:test'; import assert from 'node:assert/strict'; import { createWorking } from '../working.mjs'; import { closeApps, parseCloseApps, whichApps } from '../closeapps.mjs';
const make = () => { const s = { t: 1000, l: [], q: false, out: [] }; s.w = createWorking({ look: () => s.l, waiting: () => s.q, ui: (m) => s.out.push(m), now: () => s.t, timer: () => 0 }); s.go = (ms) => { for (let i = 0; i < ms; i += 400) { s.t += 400; s.w.tick(); } }; return s; };
test('on while something runs, whatever happens to its steps, and off when it is over', () => {
  const s = make(); s.go(2000); assert.equal(s.out.length, 0, 'nothing runs, nothing shows');
  s.l = [{ id: 'job', label: 'Working out the first step', at: s.t }]; s.w.tick(); assert.equal(s.out.length, 0, 'half a second of work is no news'); s.go(800); assert.deepEqual([s.out[0].on, s.out[0].label, s.out[0].more, s.out[0].stop, s.w.top], [true, 'Working out the first step', 0, true, 'job']);
  const n = s.out.length; s.go(60_000); assert.equal(s.out.length, n, 'a minute later it is still on, without a message for every second'); assert.ok(s.w.on);
  s.l = [{ ...s.l[0], label: 'Closing Notes' }]; s.go(400); assert.equal(s.out.at(-1).label, 'Closing Notes'); assert.ok(s.out.at(-1).ms > 60_000, 'the clock goes on');
  const l = s.l; s.l = []; s.go(400); s.l = l; s.go(400); assert.ok(s.out.every((m) => m.on), 'one quiet look between two steps is not the end');
  s.q = true; s.go(400); assert.deepEqual([s.out.at(-1).label, s.out.at(-1).asks], ['Waiting for your answer', true]); s.q = false; s.l = []; s.go(1200); assert.deepEqual(s.out.at(-1), { kind: 'working', on: false }); assert.ok(!s.w.on);
});
test('closing apps shows at once; a promise that fails takes the light with it; a broken look breaks nothing', async () => {
  const s = make(), x = s.w.begin('Closing apps', { soon: true }); assert.deepEqual([s.out[0].label, s.out[0].stop], ['Closing apps', false], 'no Stop that does nothing'); x.say('Closing 5 apps'); assert.equal(s.out[1].label, 'Closing 5 apps'); x.end(); s.go(800); assert.equal(s.out.at(-1).on, false);
  const p = s.w.during(Promise.reject(new Error('x')), 'Working on it'); await assert.rejects(p); s.go(2000); assert.equal(s.out.at(-1).on, false); assert.equal(s.w.during(null, 'x'), null);
  const o = make(); void o.w.during(new Promise(() => {}), 'Working on it'); const y = o.w.begin('Closing 3 apps', { soon: true }); o.go(2000); assert.deepEqual([o.out.at(-1).label, o.out.at(-1).more], ['Closing 3 apps', 0], 'the exact words win from the vague ones'); y.end(); o.go(400); assert.equal(o.out.at(-1).label, 'Working on it');
  const b = createWorking({ look: () => { throw new Error('x'); }, ui: () => {}, timer: () => 0 }); b.tick();
});
test('"close every app on the Dock" is understood at once, both ways', () => {
  for (const t of ['close every app on the dock', 'Close all the apps that are in my dock.', 'close all apps in the Dock', 'quit all my dock apps', 'close every app saved in my dock']) assert.deepEqual(parseCloseApps(t), { ask: 'dock' }, t);
  for (const t of ["close all the apps that aren't in my dock", 'close every app not on the dock']) assert.deepEqual(parseCloseApps(t), { keep: 'dock' }, t);
  for (const [t, k] of [['the ones in my Dock', 'others'], ['The apps in the dock.', 'others'], ['the ones I keep in my dock', 'others'], ['all the others', 'dock'], ['the others', 'dock'], ["the ones that aren't in my dock", 'dock'], ['the ones not in it', 'dock']]) assert.deepEqual(whichApps(t), { keep: k }, t);
  assert.deepEqual(whichApps('all of them'), { keep: [] }); for (const t of ['what time is it', 'yes', 'never mind']) assert.equal(whichApps(t), null, t);
});
test('closing is quick: done when they are gone, and no long wait for one that asks to save', async () => {
  const a = (name, pid) => ({ name, id: `x.${name}`, pid }), all = [a('Safari', 2), a('Notes', 3), a('TextEdit', 4)], dock = [{ id: 'x.Safari', name: 'Safari' }];
  const run = async (keep, stuck = []) => { let t = 0, open = all, asked; const said = []; const line = await closeApps({ keep }, { list: async () => { t += 150; return { apps: open, dock }; }, quit: async (p) => { asked = p; open = open.filter((x) => !p.includes(x.pid) || stuck.includes(x.name)); }, own: async () => new Set(), sleep: async (ms) => { t += ms; }, now: () => t, start: (l) => said.push(l) }); return { line, asked, t, said }; };
  const x = await run('dock'); assert.deepEqual(x.asked, [3, 4]); assert.ok(x.t < 1000, `${x.t} ms`); assert.equal(x.said[0], 'Closing 2 apps'); assert.match(x.line, /I closed 2 apps: Notes, TextEdit/);
  const y = await run('others'); assert.deepEqual(y.asked, [2], 'the ones in the Dock, and only those'); const z = await run('dock', ['TextEdit']); assert.ok(z.t < 3500, `${z.t} ms`); assert.match(z.line, /Still open: TextEdit/); assert.equal(z.said.at(-1), 'Closing TextEdit');
});
