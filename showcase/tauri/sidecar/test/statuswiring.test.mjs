// The sidecar side of the live status: every tool event to the overlay carries its label, the mission engine's
// progress reaches the capsule, and agent workers send their tool's label. Source checks, like missionwiring.test.mjs. Run: npm test
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const sk = read('sidekick.mjs'), run = read('agentrun.mjs'), ag = read('agents.mjs');
assert.match(sk, /type: 'tool', id: e\.toolCallId, anim: anim\(e\.name, e\.args \?\? \{\}\), label: statusFor\(e\.name, e\.args \?\? \{\}\)/, 'a tool call carries its label');
assert.match(sk, /anim: anim\('web_search', \{\}\), label: statusFor\('web_search', \{\}\)/, 'so does the built-in web search');
assert.match(sk, /onStatus: \(e\) => ui\(\{ kind: 'work', \.\.\.e \}\)/, 'mission progress goes to the overlay');
assert.match(sk, /missions\.detail\(a\.mission, a\.step_id, a\.doing\)/, 'what a mission agent is doing goes to the mission line');
assert.match(sk, /missions\.snapshot\(\)/, 'a reloaded overlay is told where the mission is');
assert.match(sk, /m\.type === 'home_pos'/); assert.match(sk, /m\.type === 'agent_copy'/);
assert.match(run, /label: statusFor\(e\.name, e\.args\)/, 'agent workers send the label');
assert.match(ag, /a\.doing = one\(m\.label, 60\)/);
console.log('statuswiring ok');
