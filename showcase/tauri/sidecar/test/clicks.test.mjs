import test from 'node:test';
import assert from 'node:assert/strict';
import { clickAtCheck, clickVerdict, controlsAt, pointReadings, shotMap, targetAt, toScreen, windowSignature } from '../pointing.mjs';
import { chromeTabsHint, activeTabCloseProblem } from '../tools.mjs';
import { GeminiLive, UNSURE_NOTE, claimsAction } from '../geminilive.mjs';

// Logged 2026-12-19: Chrome window 1440×777 pt at (0, 30), screenshot 1568×846 px.
const map = shotMap([0, 30, 1440, 777], 1568, 846);
test('the logged landings are the pixel mapping (the sidecar maths was right)', () => {
  assert.deepEqual(toScreen(map, 30, 35), [28, 62]);
  assert.deepEqual(toScreen(map, 980, 15), [900, 44]);
  assert.deepEqual(toScreen(map, 850, 25), [781, 53]);
  assert.deepEqual(toScreen(map, 976, 56), [896, 81]); // 2026-12-18
});
test('the same numbers read as a 0–1000 grid land at the right edge', () => {
  const r = pointReadings(map, 976, 56);
  assert.deepEqual(r.asPixels, [896, 81]);
  assert.deepEqual(r.asGrid, [1405, 74]);
});
const controls = [
  { id: 1, role: 'button', label: 'Back', bounds: [10, 45, 30, 30] },
  { id: 6, role: 'button', label: 'Inbal', bounds: [1385, 55, 40, 40] },
  { id: 9, role: 'group', label: '', bounds: [0, 30, 1440, 777] },
];
test('a click that lands on nothing while its grid reading hits a control is refused with that control named', () => {
  const c = clickAtCheck(map, 976, 56, controls);
  assert.match(c.refuse, /Nothing was clicked.*grid.*button "Inbal" \(id 6\)/);
});
test('a click on a real control proceeds and says what is under it', () => {
  const c = clickAtCheck(map, 30, 35, controls);
  assert.equal(c.refuse, undefined);
  assert.match(c.note, /button "Back" \(id 1\)/);
});
test('a click on nothing readable proceeds with an honest note', () => {
  const c = clickAtCheck(map, 500, 400, [controls[0]]);
  assert.match(c.note, /unidentified spot/);
});
test('hit testing prefers the smallest real control and skips groups', () => {
  assert.equal(controlsAt(controls, [20, 60])[0].id, 1);
  assert.equal(targetAt([controls[2]], [100, 100]), null);
});
test('click verdict: unchanged window is NOT verified, a changed one only says it changed', () => {
  const a = windowSignature('Claude', [{ role: 'button', label: 'Back' }, { role: 'slider', label: 'p', value: '1:02' }]);
  const same = windowSignature('Claude', [{ role: 'button', label: 'Back' }, { role: 'slider', label: 'p', value: '1:03' }]);
  const diff = windowSignature('Gmail', [{ role: 'button', label: 'Back' }]);
  assert.match(clickVerdict(a, same), /NOT verified.*may not have worked/);
  assert.match(clickVerdict(a, diff), /only that the window changed/);
  assert.equal(clickVerdict(null, diff), null);
});
test('close other tabs: the refusal carries a working Chrome script, and the failed filter script is corrected', () => {
  assert.match(activeTabCloseProblem('Google Chrome', [{ do: 'click_text', text: 'Close' }]), /close_tab/);
  assert.match(activeTabCloseProblem('Google Chrome', [{ do: 'click_text', text: 'Close' }]), /close_tab.*others:true/);
  assert.match(chromeTabsHint(`osascript -e 'tell application "Google Chrome" to close (every tab of front window whose active is false)'`, 'The variable active is not defined. (-2753)'), /close_tab.*others:true/);
  assert.equal(chromeTabsHint('ls', 'x'), '');
});
test('a cut-off or unconfirmed action leaves a note that bans claims in the next turn', () => {
  const s = new GeminiLive({ getKey: async () => 'k' });
  s.carryDid = true; s.carryDidAt = Date.now();
  assert.equal(s.takeCarry(), UNSURE_NOTE);
  assert.equal(s.takeCarry(), '');
});
test('claims without "I" are caught too', () => {
  for (const t of ['I pressed it.', 'Pressed it.', 'Closed all the other tabs.', 'I am closing all the other tabs']) assert.equal(claimsAction(t), true, t);
  for (const t of ["Hey, I'm good!", 'Press the pause button twice.']) assert.equal(claimsAction(t), false, t);
});
