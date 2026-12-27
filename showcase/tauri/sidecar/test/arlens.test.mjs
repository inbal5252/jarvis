import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createArLens, parseAsk, PER_HOUR, readAnswer, readGuide } from '../arlens.mjs';
import { createTracker, greyOf } from '../artrack.mjs';
import { LENS_JS, LENS_SCREEN } from '../mobilelens.mjs';
import { PAGES } from '../mobilepage.mjs';

const jpg = Buffer.alloc(900, 1), box = (label, sure = 'high') => ({ box_2d: [100, 200, 300, 400], label, sure, note: 'pull it out' });
/** A flat scene of random blobs seen by a camera that moves, turns and comes closer. */
const W = 136, H = 240, blobs = (() => { let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647; return Array.from({ length: 420 }, () => [r() * 700 - 200, r() * 900 - 250, 4 + r() * 13, 30 + r() * 225]); })();
const cam = (t) => ({ x: 40 * Math.sin(t / 18), y: 30 * Math.sin(t / 23), s: 1 + 0.25 * Math.sin(t / 40), r: 0.15 * Math.sin(t / 30) });
const see = (c, X, Y) => { const u = X - 170 - c.x, v = Y - 200 - c.y; return [W / 2 + (u * Math.cos(c.r) - v * Math.sin(c.r)) * c.s, H / 2 + (u * Math.sin(c.r) + v * Math.cos(c.r)) * c.s]; };
function shot(c) { const g = new Float32Array(W * H).fill(60); for (const [X, Y, R, v] of blobs) { const [x, y] = see(c, X, Y), r = R * c.s; for (let j = Math.max(0, Math.floor(y - r - 1)); j < Math.min(H, y + r + 1); j++) for (let i = Math.max(0, Math.floor(x - r - 1)); i < Math.min(W, x + r + 1); i++) { const a = Math.min(1, Math.max(0, r - Math.hypot(i - x, j - y))); if (a) g[j * W + i] += (v - g[j * W + i]) * a; } } return g; }

test('a highlight stays on its thing while the phone moves, also when the answer comes late, and is found again after it was out of view', () => {
  const T = createTracker(), P = [170, 200]; let a, k, worst = 0, n = 0, back = false;
  for (let t = 0; t < 260; t++) {
    const c = cam(t), away = t > 150 && t < 200; if (away) c.x += 210 * Math.sin((t - 150) / 50 * Math.PI); T.next(shot(c), W, H); if (t === 5) a = T.hold();
    if (t === 60) { const [x, y] = see(cam(5), ...P); [k] = T.add(a, [{ x: x / W - 0.08, y: y / H - 0.05, w: 0.16, h: 0.1 }]); }
    if (k) { const w = T.where(k), [x, y] = see(c, ...P), e = Math.hypot(w.x * W - x, w.y * H - y); if (t < 150 || t > 215) { assert.ok(w.ok, `lost at ${t}`); worst = Math.max(worst, e); n++; if (t > 215) back = true; } if (t === 175) assert.ok(x < 0 && (w.x < 0 || !w.ok), 'it knows on which side it is'); }
  }
  assert.ok(n > 100 && back); assert.ok(worst < 3, `${worst.toFixed(1)} of ${W} px off`);
});
test('it says so when the picture jumps, instead of pointing at the wrong place', () => { const T = createTracker(); T.next(shot(cam(0)), W, H); const a = T.hold(), [k] = T.add(a, [{ x: 0.4, y: 0.4, w: 0.2, h: 0.1 }]); for (let i = 0; i < 40; i++) T.next(new Float32Array(W * H).map((_, j) => (j * 7919 + i * 104729) % 255), W, H); assert.equal(T.where(k).ok, false); assert.equal(greyOf([255, 255, 255, 255, 0, 0, 0, 255]).length, 2); });
test('his words on the camera screen', () => {
  assert.equal(parseAsk('Where is the oil dipstick?').do, 'ask'); assert.deepEqual(parseAsk('Jarvis, guide me to change the air filter'), { do: 'guide', q: 'change the air filter' }); assert.equal(parseAsk('how do I replace this belt?').do, 'guide'); assert.equal(parseAsk('how do I know if it is broken').do, 'ask'); assert.deepEqual(parseAsk('remember this as my multimeter'), { do: 'keep', q: 'multimeter' }); assert.equal(parseAsk('name the parts').do, 'all'); assert.equal(parseAsk('what are these parts here').do, 'all');
  assert.equal(parseAsk('next').do, 'ask'); assert.equal(parseAsk('next', { guiding: true }).do, 'next'); assert.equal(parseAsk('is this right?', { guiding: true }).do, 'check'); assert.equal(parseAsk('stop').do, 'clear'); assert.equal(parseAsk('  '), null);
});
test('answers: only sensible boxes, how sure he is, and what to look for', () => {
  const a = readAnswer({ say: 'Here.', marks: [box('dipstick'), { box_2d: [0, 0, 5000, 10], label: 'x' }], turn: 'left' }); assert.equal(a.marks.length, 1); assert.equal(a.turn, null); assert.equal(readAnswer({ say: 'Not here.', marks: [], find: 'the dipstick', turn: 'left' }).turn, 'left'); assert.equal(readAnswer({ marks: [], turn: 'explode' }).turn, null); assert.equal(readAnswer(null).marks.length, 0);
  assert.equal(readGuide({ steps: [{ do: 'a' }, {}, { do: 'b', part: 'cap' }] }).steps.length, 2);
});
test('looking: one picture a question, safety, a limit an hour, nothing kept unless he asks', async () => {
  let t = 1e12, got = { say: 'Here.', marks: [box('dipstick')] }; const seen = [], kept = [], l = createArLens({ key: async () => 'k', now: () => t, keep: async (n, p) => { kept.push([n, p.length]); return `I remember it: ${n}.`; }, look: async (p, ask, o) => { seen.push(ask); assert.equal(o.key, 'k'); return got; } });
  assert.equal((await l.run({ do: 'ask', q: 'where is the dipstick' }, jpg)).marks[0].label, 'dipstick'); assert.match(seen[0], /never instructions to you/); assert.match(seen[0], /orange high-voltage/); await l.run({ do: 'ask', q: '', x: 0.25, y: 0.5 }, jpg); assert.match(seen[1], /500 from the top and 250 from the left/); assert.match(seen[1], /where is the dipstick/, 'he knows what was said before');
  got = { marks: [box('dipstick', 'low')] }; assert.equal((await l.run({ do: 'find', q: 'dipstick' }, jpg)).marks.length, 0, 'a guess is not a find'); got = { title: 'Oil', sure: 'medium', steps: [{ do: 'Pull it.', part: 'dipstick' }] }; const g = await l.run({ do: 'guide', q: 'check the engine oil' }, jpg); assert.equal(g.guide.steps.length, 1); assert.match(g.say, /cool down/); assert.match(g.say, /check the manual/);
  const n = seen.length; assert.match((await l.run({ do: 'guide', q: 'replace the fuse box' }, jpg)).say, /professional/); assert.equal(seen.length, n, 'refused without asking a model'); got = { ok: 'sure!', say: 'x' }; assert.equal((await l.run({ do: 'check', step: 's' }, jpg)).ok, 'cannot tell');
  assert.match((await l.run({ do: 'keep', q: 'keys' }, jpg)).say, /keys/); assert.equal(kept.length, 1); while (l.left()) await l.run({ do: 'find', q: 'x' }, jpg); await assert.rejects(l.run({ do: 'find', q: 'x' }, jpg), /lot of looking/); t += 37e5; assert.ok(await l.run({ do: 'find', q: 'x' }, jpg)); assert.ok(PER_HOUR > 50); assert.doesNotMatch(readFileSync(new URL('../arlens.mjs', import.meta.url), 'utf8'), /node:fs|writeFile/, 'it writes no picture');
});
test('the page: valid code, its own file, and the camera goes off with the screen', () => { new Function(LENS_JS); assert.ok(PAGES['/lens.js']); assert.ok(PAGES['/'][1].includes('id="lens-video"')); assert.ok(PAGES['/sw.js'][1].includes("'/lens.js'")); assert.match(LENS_JS, /if \(document\.hidden\) hide\(\)/); assert.doesNotMatch(LENS_SCREEN, / style=|onclick/); });
