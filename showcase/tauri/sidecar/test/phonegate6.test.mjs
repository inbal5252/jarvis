// Round 3, R1: a mission started by a phone text plans after the turn has closed. Its agents must still be phone-origin, and its asks must never be auto-approved
// (skipAllow on, a switched-off class, a classless step). Nothing here passes phone:true by hand: the origin has to travel from the turn through the mission to the agents.
import assert from 'node:assert/strict';
import fs from 'node:fs';
process.env.HOME = process.env.USERPROFILE = fs.mkdtempSync('/tmp/pg6-');
const { rig, newCtx, wait } = await import('./phonegate2-rig.mjs');
const { createMissionApprovals } = await import('../approvals.mjs');
const { createMissions } = await import('../mission.mjs');
const { createOrchestrator } = await import('../orchestrator.mjs');
const { SUBAGENTS } = await import('../subagents.mjs');

const plan = (delay) => async () => { await wait(delay); return JSON.stringify({ direct: false, summary: 'Clean up.', criteria: ['done'], steps: [{ id: 's1', agent: 'builder', returns: 'files', criteria: ['done'], review: false, needs: [], title: 's1', brief: 'tidy the disk' }] }); };
const crew = Object.fromEntries(SUBAGENTS.map((s) => [s.id, { ...s, spec: 'x:y', slot: 'agents' }]));

async function scenario(startInPhoneTurn) {
  const macAsks = [];
  const ap = createMissionApprovals({ ask: async (o) => { macAsks.push(o.placeholder ?? o.question); return "Don't allow"; }, off: () => ['delete'] });
  let r;
  r = rig({ missionAsk: (a, q, signal) => ap.decide(a.mission.id, { ...q, skipAllow: true, phone: a.origin === 'phone' || r.gate.suspicious() }, signal) });
  const orch = createOrchestrator({ agents: r.mgr, crewFor: () => null, plan: plan(40), log: () => {}, userName: 'Ken' });
  const missions = createMissions({ orchestrator: orch, approvals: ap, startTask: () => 't1', saveMission: async () => {}, loadMissions: async () => [], originOf: () => r.gate.origin(), store: { read: () => ({ day: new Date().toISOString().slice(0, 10), missions: 0, tokens: 0 }), write() {} } });
  const start = () => missions.start('Clean up my disk please, thoroughly.', {});
  const state = startInPhoneTurn ? await r.gate.run(newCtx('start a mission'), async () => start()) : start();
  await wait(150); // the planner returns, the agent starts: the phone turn is long closed
  const child = r.children[0];
  assert.ok(child, 'the mission launched its agent ' + JSON.stringify(missions.current()?.status ?? state));
  const agent = r.mgr.list()[0];
  child.emit('message', { t: 'ask', id: 1, question: 'Run `python3 tidy.py`?' });                      
  await wait(40);
  child.emit('message', { t: 'ask', id: 2, question: 'Delete ~/Documents/old?', command: 'rm -rf ~/Documents/old' }); // a switched-off class
  await wait(80);
  const out = { state, agent, sent: child.sent.filter((m) => m.t === 'reply'), macAsks };
  missions.stop('test'); await wait(30);
  return out;
}
{ // started from the phone: marked, never auto-approved, the questions reach a human at the Mac
  const x = await scenario(true);
  assert.equal(x.state.origin, 'phone', 'the mission is recorded as phone-origin, synchronously, inside the turn');
  assert.equal(x.agent.origin, 'phone', 'its agent (started after the turn closed) is phone-origin');
  assert.ok(!x.sent.some((m) => m.value === true), `nothing auto-approved, got ${JSON.stringify(x.sent)}`);
  assert.equal(x.macAsks.length, 2, 'both questions went to the Mac as asks');
}
{ // control: a Mac mission is unchanged
  const x = await scenario(false);
  assert.equal(x.state.origin ?? null, null); assert.equal(x.agent.origin, undefined);
  assert.ok(x.sent.some((m) => m.id === 1 && m.value === true), 'control: skipAllow still answers a classless step for a Mac mission '+JSON.stringify([x.sent,x.macAsks]));
}
{ // restart: the mission is not resumed (it is marked stopped) and its record keeps the origin; an agent a phone turn started reloads as phone-origin
  const saved = [];
  const ap = createMissionApprovals({ ask: async () => false });
  const missions = createMissions({ orchestrator: { run: async () => new Promise(() => {}) }, approvals: ap, startTask: () => 't2', saveMission: async (m) => { saved.push(m); }, loadMissions: async () => saved.slice(-1), finishTask: async () => {}, originOf: () => 'phone', store: { read: () => ({ day: new Date().toISOString().slice(0, 10), missions: 0, tokens: 0 }), write() {} } });
  const st = missions.start('Clean up my disk please, thoroughly.', {});
  await wait(20);
  assert.equal(saved.at(-1).origin, 'phone', 'the saved mission record carries the origin');
  const again = createMissions({ orchestrator: { run: async () => ({}) }, approvals: ap, startTask: () => 't3', saveMission: async (m) => { saved.push(m); }, loadMissions: async () => saved.slice(-1), finishTask: async () => {} });
  await again.recover(); await wait(20);
  assert.equal(saved.at(-1).status, 'stopped', 'a cut-off mission is stopped, never resumed');
  assert.equal(saved.at(-1).origin, 'phone', 'and still marked');
  missions.stop('test');
  const r = rig();
  const a = await r.gate.run(newCtx('agent'), () => r.mgr.start({ type: 'maker', title: 'Persisted', brief: 'x' }));
  r.children[0].emit('message', { t: 'ask', id: 1, question: 'Run `ls`?' }); await wait();
  const dir = r.mgr.get(a.id).dir;
  const { createAgents } = await import('../agents.mjs');
  const fs2 = await import('node:fs');
  const state = JSON.parse(fs2.readFileSync(dir + '/.agent.json', 'utf8'));
  assert.equal(state.origin, 'phone', 'the agent record on disk carries the origin, so a restart keeps it');
}
console.log('phonegate6 tests: passed'); process.exit(0);
