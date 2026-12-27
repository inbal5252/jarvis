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
  if (!fist) p[8] = P(gap / 2, 0); if (gap > 0.8) p[20] = P(1.4, -0.1); return p;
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
test('the wheel, the knob and the real mouse: angles, reach and extra hand signs', () => {
  assert.deepEqual([[0, -100], [100, 0], [0, 100], [-100, 0], [5, 5]].map(([x, y]) => M.spoke(x, y, 8)), [0, 2, 4, 6, -1]); assert.ok(Math.abs(M.turned(3.1, -3.1) - 0.0132) < 0.001, 'no jump at the seam');
  const s = { w: 1440, h: 900 }; assert.deepEqual({ ...M.toPointer(0.99, 0.01, s) }, { x: 0, y: 0 }); assert.deepEqual({ ...M.toPointer(0.01, 0.99, s) }, { x: 1439, y: 899 });
  assert.equal(M.pose(hand(500, 500, { gap: 0.4, two: true }), false, 1).pose, 'two'); assert.equal(M.pose(hand(500, 500, { gap: 0.6 }), false, 1).pose, 'free', 'a hand that only points is no open hand');
});
test('cards never cover each other and stand on the 8 point grid', () => {
  for (const w of [1000, 1232, 1392, 1900]) for (const n of [1, 2, 3, 4]) for (const big of n > 1 ? [-1, 0, n - 1] : [-1]) {
    const l = M.tile(n, { x: 24, y: 88, w, h: 560 }, { big }); assert.equal(l.length, n);
    l.forEach((a, i) => { assert.ok([a.x, a.y, a.w, a.h].every((v) => v % 8 === 0), JSON.stringify(a)); assert.ok(a.x >= 24 && a.x + a.w <= 24 + w + 8 && a.y + a.h <= 88 + 560); for (const b of l.slice(i + 1)) assert.equal(M.covers(a, b), false, `${n} cards, ${w} wide`); });
  }
});
test('a shaky pinch: one odd picture neither presses nor lets go, and the bottom of the screen is reached with the hand still in the picture', () => {
  const at = (gap) => { const p = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5 })); p[0] = { x: 0.5, y: 0.75 }; for (const [i, x] of [[5, 0.46], [9, 0.49], [13, 0.52], [17, 0.55]]) { p[i] = { x, y: 0.55 }; p[i + 1] = { x, y: 0.48 }; p[i + 3] = { x, y: 0.36 }; } const size = Math.max(0.2, Math.hypot(0.09 * (16 / 9), 0) * 1.4); p[4] = { x: 0.46 - (gap * size) / (16 / 9), y: 0.36 }; return p; };
  const h = M.createHands(), o = { video: { w: 1280, h: 720 }, screen: { w: 1440, h: 820 }, reach: M.NEAR }; let t = 0; const go = (gap) => { t += 33; const [x] = h.update([at(gap)], { ...o, now: t }); return x; };
  for (let i = 0; i < 5; i++) go(0.9); assert.equal(go(0.27).started, false, 'one loose picture'); assert.equal(go(0.9).pose === 'pinch', false); go(0.27); assert.equal(go(0.27).started, true, 'two in a row');
  assert.equal(go(0.5).pose, 'pinch', 'one picture apart'); assert.equal(go(0.2).ended, false); go(0.55); assert.equal(go(0.55).ended, true); assert.equal(go(0.1).started, true, 'a tight pinch counts at once');
  assert.ok(M.toPointer(0.5, 0.74, o.screen, M.NEAR).y > 815, 'three quarters down the picture is the bottom of the screen');
});
