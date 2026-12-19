import test from 'node:test';
import assert from 'node:assert/strict';
import { clickAtCheck, pointReadings, pointScaleFor, shotMap, toScreen, shotUnits } from '../pointing.mjs';
import { closeTabsArgs, closeTabsReport, closeTabsScript } from '../tools.mjs';
import { claimsAction, claimsAll, partialDone, pointsOf, samePoints, SAME_NUMBERS, UNCONFIRMED_RESULT } from '../geminilive.mjs';

// Logged 2026-12-19 15:43:06: Chrome window 1440×777 pt at (0, 30), screenshot 1568×846 px, model gave [966, 53].
const gmap = shotMap([0, 30, 1440, 777], 1568, 846, 'norm1000');
const controls = [{ id: 11, role: 'button', label: 'Google Account: Inbal Ovadia', bounds: [1370, 40, 40, 40] }, { id: 1, role: 'button', label: 'Back', bounds: [10, 45, 30, 30] }];

test('A: Gemini models use the 0–1000 grid', () => {
  assert.equal(pointScaleFor('gemini-4-live'), 'norm1000');
  assert.equal(pointScaleFor('claude-sonnet-5-5'), 'pixels');
  assert.match(shotUnits(1568, 846, 'norm1000'), /0–1000 grid.*0, 0 is its top left corner and 1000, 1000 its bottom right/);
});
test('A: [966,53] as a grid is the profile button (asGrid [1391,48] in the log)', () => {
  assert.deepEqual(pointReadings(gmap, 966, 53).asGrid, [1391, 71]); // y: 30 + 0.053*777 = 71
  const c = clickAtCheck(gmap, 966, 53, controls);
  assert.equal(c.refuse, undefined);
  assert.match(c.note, /Google Account: Inbal Ovadia/);
});
test('A: grid point on nothing but pixel reading on a control: uses the control and says so', () => {
  const m = shotMap([0, 30, 1440, 777], 1568, 846, 'norm1000');
  const px = [{ id: 1, role: 'button', label: 'Back', bounds: [20, 55, 15, 15] }]; // pixel (30,35) -> screen (28,62)
  const c = clickAtCheck(m, 30, 35, px);
  assert.deepEqual(c.use, [28, 62]);
  assert.match(c.note, /clicked that/);
});
test('A: neither reading lands on a control: nothing is clicked', () => {
  const c = clickAtCheck(gmap, 500, 500, controls);
  assert.match(c.refuse, /Nothing clickable there.*read_window ids/);
});
test('A: no controls known: primary reading clicked and called not verified', () => {
  const c = clickAtCheck(gmap, 500, 500, []);
  assert.equal(c.refuse, undefined);
  assert.match(c.note, /not verified/);
});
test('B3: pixel model landing on nothing says the target was probably missed, which blocks "I clicked it"', () => {
  const m = shotMap([0, 0, 1568, 980], 1568, 980);
  const c = clickAtCheck(m, 694, 657, controls);
  assert.match(c.note, /unidentified spot; the target was probably missed/);
  assert.ok(UNCONFIRMED_RESULT.test(c.note));
});
test('B2: identical coordinates after a refused call are recognised', () => {
  const a = { steps: [{ do: 'click_at', x: 756, y: 715 }] };
  assert.ok(samePoints(pointsOf(a), pointsOf({ steps: [{ do: 'click_at', x: 756, y: 715 }] })));
  assert.ok(!samePoints(pointsOf(a), pointsOf({ steps: [{ do: 'click_at', x: 700, y: 600 }] })));
  assert.match(SAME_NUMBERS, /same numbers as before the new screenshot/);
});
test('C: close_tab script uses the browser dictionary, not System Events, and keeps the active tab', () => {
  const chrome = closeTabsScript('Google Chrome').join('\n');
  assert.match(chrome, /tell application id "com.google.Chrome"/);
  assert.match(chrome, /active tab index of w/);
  assert.match(chrome, /repeat with i from n0 to 1 by -1/);
  assert.match(chrome, /close tab i of w/);
  assert.doesNotMatch(chrome, /System Events|whose/);
  assert.match(closeTabsScript('Safari').join('\n'), /tell application id "com.apple.Safari"[\s\S]*index of current tab/);
  const a = closeTabsArgs('Google Chrome', { do: 'close_tab', others: true });
  assert.deepEqual(a.args.slice(-2), ['others', '']);
  assert.deepEqual(closeTabsArgs('Google Chrome', { text: 'Gmail' }).args.slice(-2), ['text', 'Gmail']);
  assert.match(closeTabsArgs('Google Chrome', {}).error, /others:true/);
  assert.match(closeTabsReport('Google Chrome', '5,1,4,A | B | C | D | ', 'others'), /Closed 4 of 5 tabs.*tabs now 1.*A; B; C; D/);
});
test('D: first-person claims, in progress or done', () => {
  for (const t of ["I'm closing all of them right now.", 'I played it.', 'I scrolled down.', 'I added it.']) assert.ok(claimsAction(t), t);
  assert.ok(!claimsAction('You clicked it, nice.'));
});
test('D: "all" claim with one close is partial', () => {
  assert.ok(claimsAll("I am closing all of them right now"));
  assert.equal(partialDone(['Closed 1 of 5 tabs in Chrome']), 1);
  assert.equal(partialDone(['Closed the tab "Gmail"']), 1);
  assert.equal(partialDone(['Closed 4 of 5 tabs in Chrome (kept the active tab)']), 4);
  assert.equal(partialDone(['Closed 4 of 4 other tabs', 'x']), null);
});
