// Hand mode: what the finger points mean, and the phrases that start it. The page itself was driven in a real browser (27 Dec).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { parseDashboard } from '../dashboard.mjs';
const read = (n) => readFileSync(new URL(n, import.meta.url), 'utf8');
const ctx = vm.createContext({ Math, Number, Object, Array }); vm.runInContext(read('../../../panel/handmath.js'), ctx); const M = ctx.HandMath;

const VIDEO = { w: 1000, h: 1000 }, SCREEN = { w: 1000, h: 1000 };
/** A hand whose thumb and index meet at (x, y) on the mirrored screen; gap: how far apart they are, in hand sizes. */
function hand(x, y, { gap = 0.1, fist = false, two = false } = {}) {
  const S = 100, P = (dx, dy) => ({ x: 1 - (x + dx * S) / 1000, y: (y + dy * S) / 1000 }), p = Array.from({ length: 21 }, () => P(0.3, 1));
  p[0] = P(0.3, 1.6); p[4] = P(-gap / 2, 0); [[5, 0.1], [9, 0.3], [13, 0.5], [17, 0.7]].forEach(([i, bx]) => { p[i] = P(bx, 0.6); p[i + 1] = P(bx, 0.35); p[i + 2] = P(bx, 0.15); p[i + 3] = fist ? P(bx, 0.95) : P(bx, two && i > 9 ? 0.9 : -0.3); });
  if (!fist) p[8] = P(gap / 2, 0); return p;
}
test('pinch, palm and fist are told apart, and a pinch does not flicker', () => {
  assert.equal(M.pose(hand(500, 500), false, 1).pose, 'pinch'); assert.equal(M.pose(hand(500, 500, { gap: 0.9 }), false, 1).pose, 'palm'); assert.equal(M.pose(hand(500, 500, { fist: true }), false, 1).pose, 'fist');
  const between = hand(500, 500, { gap: 0.32 }); assert.notEqual(M.pose(between, false, 1).pose, 'pinch'); assert.equal(M.pose(between, true, 1).pose, 'pinch');
});
test('the picture is a mirror and fills any window', () => {
  assert.deepEqual({ ...M.toScreen(0.25, 0.5, { w: 1280, h: 720 }, { w: 1280, h: 720 }) }, { x: 960, y: 360 });
  assert.equal(M.toScreen(0.5, 0.5, { w: 1280, h: 720 }, { w: 1000, h: 1000 }).x, 500);
});
test('a pinch starts once, survives a short gap, and ends when the hand is gone', () => {
  const t = M.createHands(), at = (now, hs) => t.update(hs, { now, video: VIDEO, screen: SCREEN });
  at(0, [hand(300, 300, { gap: 0.9 })]); assert.equal(at(33, [hand(300, 300)])[0].started, true); const h = at(66, [hand(302, 300)])[0]; assert.equal(h.started, false);
  assert.equal(at(150, [])[0].pose, 'pinch', 'a blurred picture does not drop the card'); const gone = at(600, [])[0]; assert.equal(gone.ended, true); assert.equal(gone.gone, true); assert.equal(at(700, []).length, 0);
});
test('two hands keep their own pinch when they move', () => {
  const t = M.createHands(), at = (now, hs) => t.update(hs, { now, video: VIDEO, screen: SCREEN }); const [a] = at(0, [hand(200, 300), hand(700, 300, { gap: 0.9 })]).filter((h) => h.pose === 'pinch');
  const later = at(33, [hand(690, 300, { gap: 0.9 }), hand(215, 300)]); assert.equal(later.find((h) => h.pose === 'pinch').id, a.id);
});
test('a held palm counts once, and only while it rests', () => {
  const t = M.createHands(); let done = 0; for (let i = 0; i < 60; i++) { const [h] = t.update([hand(500, 400, { gap: 0.9 })], { now: i * 33, video: VIDEO, screen: SCREEN }); if (M.hold(h, 'palm', 900, i * 33).done) done++; } assert.equal(done, 1);
  const w = M.createHands(); done = 0; for (let i = 0; i < 60; i++) { const [h] = w.update([hand(200 + (i % 12) * 50, 400, { gap: 0.9 })], { now: i * 33, video: VIDEO, screen: SCREEN }); if (M.hold(h, 'palm', 900, i * 33).done) done++; } assert.equal(done, 0);
});
test('two hands stretch a card within its limits; near misses find the nearest button', () => {
  const card = { x: 100, y: 100, w: 400, h: 400 }, from = { a: { x: 200, y: 300 }, b: { x: 400, y: 300 }, card }, max = { w: 900, h: 700 };
  const big = M.stretch({}, from, { x: 150, y: 300 }, { x: 450, y: 300 }, { max }); assert.equal(big.w, 600); assert.equal(M.stretch({}, from, { x: 299, y: 300 }, { x: 301, y: 300 }, { max }).w, 320); assert.equal(M.stretch({}, from, { x: 0, y: 300 }, { x: 2000, y: 300 }, { max }).w, 900);
  const b = (l, t, r, q, n) => ({ l, t, r, b: q, n }), list = [b(0, 0, 40, 40, 'a'), b(60, 0, 100, 40, 'b'), b(0, 0, 500, 500, 'all')];
  assert.equal(M.nearest(list, 20, 20).n, 'a'); assert.equal(M.nearest(list.slice(0, 2), 57, 20).n, 'b'); assert.equal(M.nearest(list.slice(0, 2), 300, 300), null);
});
test('the words that start and stop it, and the ones that do not', () => {
  for (const t of ['hand mode', 'Turn on hand control.', 'open hand mode', 'let me control you with my hands']) assert.deepEqual(parseDashboard(t), { kind: 'hands', on: true }, t);
  for (const t of ['stop hand control', 'hand mode off', 'exit hand mode']) assert.deepEqual(parseDashboard(t), { kind: 'hands', on: false }, t);
  for (const t of ['give me a hand', 'hands free mode', 'wash your hands', 'on the other hand, start a timer']) assert.equal(parseDashboard(t), null, t);
});
test('a yes needs a held pinch, and the pages load in order', () => {
  const js = read('../../../panel/hand.js'), heavy = new RegExp(/const HEAVY = \/(.+)\/i;/.exec(js)[1], 'i'), html = read('../../../panel/index.html');
  for (const w of ['Allow once', 'Send', 'Yes, send it', 'Delete', 'Pay', 'Confirm: Forget phones']) assert.match(w, heavy); for (const w of ['Start', 'Play', 'Home', 'Cancel']) assert.doesNotMatch(w, heavy);
  assert.ok(html.indexOf('handmath.js') < html.indexOf('hand.js"') && html.indexOf('hand.js"') < html.indexOf('"panel.js"')); assert.match(read('../../build.sh'), /dist\/vendor\/hands/);
});
