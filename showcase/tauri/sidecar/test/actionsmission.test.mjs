// Fix A item 10: a mission agent can write long text (an essay with line breaks) into Google Docs: act_in_app is in its tools (paste step), and the agent is
// told to use it and not to stop after `open`.
import assert from 'node:assert/strict';
import { MISSION_SCREEN_TOOLS, agentSystem, toolsFor } from '../agents.mjs';
import { ACT_DOS } from '../actions.mjs';

assert.ok(MISSION_SCREEN_TOOLS.includes('act_in_app'));
assert.ok(ACT_DOS.includes('paste') && ACT_DOS.includes('search'));
const as = agentSystem('maker', { dir: '/x', screen: true });
assert.match(as, /paste \(long text such as an essay/);
assert.match(as, /Google Docs body, read back/);
assert.match(as, /type_in_window stops at 500 characters/);
assert.match(as, /Opening an app is only the first step: after open, keep going/);
assert.doesNotMatch(agentSystem('maker', { dir: '/x' }), /paste \(long text/, 'not mentioned without screen control');
const all = MISSION_SCREEN_TOOLS.map((name) => ({ name }));
assert.deepEqual(toolsFor('maker', all, { screen: true }).map((t) => t.name), MISSION_SCREEN_TOOLS);
console.log('actions mission tests: passed');
