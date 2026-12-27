import test from 'node:test';
import assert from 'node:assert/strict';
import { createLimits, firstFree, withBackupLane } from '../limits.mjs';

const make = (on, lane = 'main') => { let t = 0; const base = createLimits({ now: () => t }); let backup = on, l = lane; return { lim: withBackupLane(base, { backupOn: () => backup, laneOf: () => l }), setLane: (x) => { l = x; }, setBackup: (x) => { backup = x; }, tick: (x) => { t = x; } }; };
const pick = { provider: 'gemini', model: 'm1', spec: 'gemini:m1' };

test('no second key: a limit marks the model as before', () => {
  const { lim } = make(false);
  lim.mark('gemini:m1', 1000);
  assert.equal(lim.isLimited('gemini:m1'), true);
  assert.equal(firstFree([pick], lim).pick, null);
});
test('second key: a main-key limit leaves the model usable', () => {
  const { lim } = make(true);
  lim.mark('gemini:m1', 1000);
  assert.equal(lim.isLimited('gemini:m1'), false);
  assert.equal(lim.laneLimited('m1', 'main'), true);
  assert.equal(lim.laneLimited('m1', 'backup'), false);
  assert.equal(firstFree([pick], lim).pick.spec, 'gemini:m1');
  assert.equal(lim.infoFor(pick), null);
});
test('second key: both lanes limited means the model is limited, until the earlier one frees', () => {
  const { lim, setLane } = make(true);
  lim.mark('gemini:m1', 1000);
  setLane('backup'); lim.mark('gemini:m1', 500);
  assert.equal(lim.isLimited('gemini:m1'), true);
  assert.equal(lim.until('gemini:m1'), 500);
  assert.equal(lim.infoFor(pick).until, 500);
  assert.equal(firstFree([pick], lim).pick, null);
});
test('limits expire per lane', () => {
  const { lim, setLane, tick } = make(true);
  lim.mark('gemini:m1', 1000); setLane('backup'); lim.mark('gemini:m1', 500);
  tick(600);
  assert.equal(lim.isLimited('gemini:m1'), false);
});
test('other providers and the platform key are untouched', () => {
  const { lim } = make(true);
  lim.mark('openai:x', 1000); lim.mark('gemini', 1000);
  assert.equal(lim.isLimited('openai:x'), true);
  assert.equal(lim.isLimited('gemini'), true);
});
test('clear removes both lanes', () => {
  const { lim, setLane } = make(true);
  lim.mark('gemini:m1', 1000); setLane('backup'); lim.mark('gemini:m1', 1000);
  lim.clear('gemini:m1');
  assert.equal(lim.isLimited('gemini:m1'), false);
  assert.equal(lim.laneLimited('m1', 'backup'), false);
});
