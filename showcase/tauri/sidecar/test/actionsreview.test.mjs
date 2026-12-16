// Review round 1 for fix A (I1, I4, I5, I6, I7 and friends).
import assert from 'node:assert/strict';
import { BLOCK, SAFE, checkQuit, redactArgs } from '../safety.mjs';
import { pkillArgs, appName } from '../actions.mjs';

// I1: pasted text and search queries are logged as their length only.
{
  const r = redactArgs('act_in_app', { target: 'Notes', steps: [{ do: 'paste', text: 'my private letter' }, { do: 'search', text: 'secret query' }, { do: 'click_text', text: 'Save' }] });
  assert.equal(r.steps[0].text, '[17 chars]');
  assert.equal(r.steps[1].text, '[12 chars]');
  assert.equal(r.steps[2].text, 'Save');
  assert.doesNotMatch(JSON.stringify(r), /private letter|secret query/);
}
// I7: system processes are never quit; Finder only by a plain quit; pkill takes -- before the name.
for (const n of ['loginwindow', 'WindowServer', 'launchd', 'kernel_task', 'coreservicesd', 'Dock', 'SystemUIServer', 'coreaudiod', 'universalaccessd']) {
  assert.equal(checkQuit(n).level, BLOCK, n);
  assert.equal(checkQuit(n, { force: true }).level, BLOCK, `${n} force`);
}
assert.equal(checkQuit('Finder').level, SAFE);
assert.equal(checkQuit('Finder', { force: true }).level, BLOCK);
assert.equal(checkQuit('System Settings', { force: true }).level, SAFE);
assert.deepEqual(pkillArgs('Notes'), ['-9', '-x', '--', 'Notes']);
assert.equal(appName('-9'), null, 'a leading dash is not an app name');
assert.equal(appName('.hidden'), null);
console.log('actions review tests: passed');
