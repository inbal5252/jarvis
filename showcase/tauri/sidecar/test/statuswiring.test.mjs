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
assert.match(sk, /onTrouble: \(line\) => ui\(\{ kind: 'agent', e: \{ type: 'paused', label: line \} \}\)/, 'the capsule hears a lost connection while he is still talking');
assert.match(sk, /ui\(\{ kind: 'agent', e: \{ type: 'error', message: text, speech: v\?\.id \?\? null \} \}\)/, 'and gets the error on the same path a failed typed turn uses');
assert.match(sk, /createConnWatch\(\{ probe: dnsProbe\(\)/, 'and he is told when it is back');
assert.match(sk, /probe: dnsProbe\(\)/);
assert.match(sk, /err\?\.live === true && err\.kind === 'unclear'/, 'an unclear take is not a failure');
assert.match(sk, /lastFailed = !unclear/);
assert.match(sk, /speakLine\("I didn't catch that\. Say it again\?"/);
assert.match(sk, /onDown: \(text, kind, sound\) => \{ void liveStandIn\(text, kind, sound\); \}/); assert.match(sk, /\n  tellLiveDown\(text, kind\);\n\}/);
assert.match(sk, /if \(kind === 'offline'\) connWatch\.start\(\)/, 'only a network failure starts the watch: a rejected key never says the connection is back');
assert.match(sk, /onSilent: \(\) => ui\(\{ kind: 'agent', e: \{ type: 'take_silent' \} \}\)/, 'a silent take clears the capsule');
assert.match(sk, /const w = missions\.snapshot\(\); if \(w\) ui\(\{ kind: 'work', \.\.\.w \}\)/, 'ui_ready always sends the snapshot (a reset when there is no mission)');
// E5: the unclear branch runs in the catch, where the try's `turn` is out of scope: logging it threw a ReferenceError before
// the apology was spoken, so the pill closed in silence (log 2026-12-17 15:54: "error prompt ReferenceError: turn is not defined").
{
  const i = sk.indexOf("err.kind === 'unclear'"), j = sk.indexOf('} finally {', i);
  const branch = sk.slice(i, j);
  assert.ok(!/live_unclear', \{ turn \}/.test(branch), 'the catch must not use the try-scoped `turn`');
  assert.match(branch, /live_unclear', \{ turn: requestNo,/);
  assert.ok(branch.indexOf("speakLine(\"I didn't catch that") < branch.indexOf("live_unclear"), 'he says it again before anything that could throw');
  assert.ok(branch.indexOf("speakLine(\"I didn't catch that") < branch.indexOf("type: 'done', quiet: true"), 'the pill clears only after the line is said');
}
console.log('statuswiring ok');
