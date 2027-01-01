// 1 Jan: "Skip the ad" gave up before the button appeared, and a press YouTube ignored was handed back to him.
import test from 'node:test';
import assert from 'node:assert/strict';
import { skipAdNow, SKIP_AT_JS, SKIP_JS, SKIP_STATE_JS, SKIP_SCRIPT, SKIP_AT_SCRIPT, SKIP_TAB_SCRIPT } from '../skipad.mjs';

const wait = async () => {};
const OFF = 'Executing JavaScript through AppleScript is turned off.';
const seenAfter = (looks) => { const s = { n: 0, clicks: 0, find: async (w) => (w === 'Skip' && !s.clicks && ++s.n > looks ? [{ text: 'Skip', x: 5, y: 500 }] : []), click: async () => { s.clicks++; } }; return s; };

test('Chrome is addressed by bundle id', () => {
  for (const s of [SKIP_SCRIPT, SKIP_AT_SCRIPT, SKIP_TAB_SCRIPT]) { assert.ok(s.includes('tell application id "com.google.Chrome"')); assert.ok(!s.join('\n').includes('application "Google Chrome"')); }
});
test('a Skip button that comes after 12 seconds is still pressed, even when the caller allows only 6', async () => {
  const seen = seenAfter(24);
  const run = async (a) => { if (a.at(-1) !== 'x') throw new Error(OFF); return 'https://www.youtube.com/watch?v=1'; };
  assert.match(await skipAdNow({ run, seen, wait, most: 6000 }), /^Skipped the ad\./);
  assert.equal(seen.clicks, 1);
});
test('a script press YouTube ignores is followed by a real click on the button', async () => {
  const seen = seenAfter(0);
  const run = async (a) => (a.at(-1) === 'x' ? 'https://www.youtube.com/watch?v=1' : a.at(-1) === `(${SKIP_JS})()` ? 'skipped' : 'none');
  assert.match(await skipAdNow({ run, seen, wait }), /^Skipped the ad\./);
  assert.equal(seen.clicks, 1);
});
test('still there after every press: said honestly', async () => {
  const seen = { find: async (w) => (w === 'Skip' ? [{ text: 'Skip', x: 1, y: 1 }] : []), click: async () => {} };
  const run = async (a) => (a.at(-1) === 'x' ? 'https://www.youtube.com/watch?v=1' : a.at(-1) === `(${SKIP_AT_JS})()` ? '{"x":1,"y":2}' : a.at(-1) === `(${SKIP_STATE_JS})()` ? 'stuck' : 'none');
  assert.match(await skipAdNow({ run, seen, wait, realClick: async () => {} }), /did not react/);
});
