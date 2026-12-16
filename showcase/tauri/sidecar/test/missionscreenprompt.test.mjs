// M3: when mission screen control is on, the planner and the agents are told how to use it (look, act, verify) instead of "you can't see the screen".
import assert from 'node:assert/strict';
import { planPrompt } from '../plan.mjs';
import { agentSystem } from '../agents.mjs';
import { createOrchestrator } from '../orchestrator.mjs';

// Off (the default): unchanged.
assert.match(planPrompt('Ken', []), /never see the screen/);
assert.match(agentSystem('maker', { dir: '/x' }), /can't see the screen/);
assert.doesNotMatch(agentSystem('maker', { dir: '/x' }), /take_screenshot/);
// On: the planner may plan screen steps, and says what is still not allowed.
const sp = planPrompt('Ken', [], { screen: true });
assert.doesNotMatch(sp, /never see the screen/);
assert.match(sp, /look at the screen/i); assert.match(sp, /verify/i);
assert.match(sp, /sign up for, pay for or log in/, 'the limits that stay');
// On: the agent is told the tools and the loop.
const as = agentSystem('maker', { dir: '/x', screen: true });
assert.doesNotMatch(as, /can't see the screen/);
for (const w of ['take_screenshot', 'list_windows', 'read_window', 'act_in_app', 'open']) assert.match(as, new RegExp(w));
assert.match(as, /look[\s\S]*act[\s\S]*verify/i);
assert.match(as, /never type a password/i);
// The orchestrator asks for the screen-on planner prompt when it is on.
{
  const systems = [];
  const ag = { running: () => 0, get: () => null, onEnd: () => () => {}, start: async () => { throw new Error('no'); }, stop: () => false };
  const mk = (screen) => createOrchestrator({ agents: ag, crewFor: () => null, plan: async ({ system }) => { systems.push(system); return JSON.stringify({ direct: true, steps: [], summary: 'ok', criteria: [] }); }, log: () => {}, screen });
  await mk(() => true).run('(mission) do a thing please', { missionId: 'm-1' }).catch(() => {});
  await mk(() => false).run('(mission) do a thing please', { missionId: 'm-2' }).catch(() => {});
  assert.match(systems[0], /look at the screen/i); assert.match(systems.at(-1), /never see the screen/);
}
console.log('mission screen prompt tests: passed');
