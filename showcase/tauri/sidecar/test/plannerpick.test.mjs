// The mission planner's model choice: strongest runnable text model; a Live-only setup falls back to a signed-in text model.
import assert from 'node:assert/strict';
import { pickPlanner } from '../plannerpick.mjs';

const TIER = { 'claude-sonnet': 'medium', 'claude-opus': 'high', 'gemini-text': 'low', 'gemini-pro': 'medium', 'gemini-4-live': 'high' };
const base = { candidates: [], fallbacks: [], providers: [], defaultModelOf: () => null, canPlan: () => true, tierOf: (id) => TIER[id], panel: 'the panel' };

// existing behaviour: the best of the candidates by costTier, first wins a tie
assert.deepEqual(pickPlanner({ ...base, candidates: [{ provider: 'anthropic', model: 'claude-sonnet' }, { provider: 'anthropic', model: 'claude-opus' }, { provider: 'gemini', model: 'gemini-pro' }] }), { provider: 'anthropic', model: 'claude-opus' });
assert.deepEqual(pickPlanner({ ...base, candidates: [{ provider: 'anthropic', model: 'claude-sonnet' }, { provider: 'gemini', model: 'gemini-pro' }] }), { provider: 'anthropic', model: 'claude-sonnet' });
// Live chat model, no candidates, Claude and Gemini signed in: the strongest default text model
{
  const defaults = { anthropic: 'claude-sonnet', gemini: 'gemini-text' };
  const got = pickPlanner({ ...base, providers: ['gemini', 'anthropic'], defaultModelOf: (p) => defaults[p], live: true });
  assert.deepEqual(got, { provider: 'anthropic', model: 'claude-sonnet' });
}
// only Gemini signed in with a text model
assert.deepEqual(pickPlanner({ ...base, providers: ['gemini'], defaultModelOf: () => 'gemini-pro', live: true }), { provider: 'gemini', model: 'gemini-pro' });
// a Live default (not runnable as text) is skipped; backups are considered too
{
  const canPlan = (p, id) => id !== 'gemini-4-live';
  const got = pickPlanner({ ...base, providers: ['gemini'], defaultModelOf: () => 'gemini-4-live', canPlan, fallbacks: [{ provider: 'gemini', model: 'gemini-text' }], live: true });
  assert.deepEqual(got, { provider: 'gemini', model: 'gemini-text' });
}
// a provider whose default throws or is missing is skipped
assert.deepEqual(pickPlanner({ ...base, providers: ['x', 'anthropic'], defaultModelOf: (p) => { if (p === 'x') throw new Error('no'); return 'claude-opus'; } }), { provider: 'anthropic', model: 'claude-opus' });
// nothing: the old text, plus the Live explanation when the chat model is a Live one
assert.throws(() => pickPlanner({ ...base, live: true }), (e) => /No AI model is ready to plan a mission\. Check the Model page in the panel\./.test(e.message) && /Live voice models can't plan; sign in to a text model on the Model page/.test(e.message));
assert.throws(() => pickPlanner({ ...base }), (e) => /No AI model is ready/.test(e.message) && !/Live voice/.test(e.message));
console.log('plannerpick ok');
