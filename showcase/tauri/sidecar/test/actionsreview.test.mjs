// Review round 1 for fix A (I1, I4, I5, I6, I7 and friends).
import assert from 'node:assert/strict';
import { redactArgs } from '../safety.mjs';

// I1: pasted text and search queries are logged as their length only.
{
  const r = redactArgs('act_in_app', { target: 'Notes', steps: [{ do: 'paste', text: 'my private letter' }, { do: 'search', text: 'secret query' }, { do: 'click_text', text: 'Save' }] });
  assert.equal(r.steps[0].text, '[17 chars]');
  assert.equal(r.steps[1].text, '[12 chars]');
  assert.equal(r.steps[2].text, 'Save');
  assert.doesNotMatch(JSON.stringify(r), /private letter|secret query/);
}
console.log('actions review tests: passed');
