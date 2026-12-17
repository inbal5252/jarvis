// Fix D1 in the orchestrator: a per-minute Gemini 429 is waited out, a limited model is skipped (per model), and with every
// model limited the mission pauses once with an honest line. Fake agents, no processes, no network.
import assert from 'node:assert/strict';
import { createOrchestrator } from '../orchestrator.mjs';
import { SUBAGENTS } from '../subagents.mjs';

const PERMIN = (s) => `Gemini API error (429): {"error":{"code":429,"status":"RESOURCE_EXHAUSTED","details":[{"violations":[{"quotaId":"GenerateContentInputTokensPerModelPerMinute-FreeTier","quotaDimensions":{"model":"gemini-3.6-flash"},"quotaValue":"250000"}]},{"retryDelay":"${s}s"}]}} Free Tier`;
const DAILY = 'Gemini API error (429): {"error":{"code":429,"status":"RESOURCE_EXHAUSTED","details":[{"violations":[{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier","quotaDimensions":{"model":"gemini-3.6-flash"},"quotaValue":"20"}]}]}} Free Tier';
const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));

function fakeAgents(script) {
  const map = new Map(), listeners = new Set(), starts = [];
  let n = 0, peak = 0;
  const live = () => [...map.values()].filter((a) => a.state === 'working').length;
  const api = {
    starts, get peak() { return peak; },
    running: () => live(), get: (id) => map.get(String(id)),
    onEnd: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    async start(args) {
      n++; const a = { id: `a${n}`, state: 'working', dir: `/work/a${n}`, tokens: { in: 1, out: 1 }, result: null, reason: null, model: { provider: 'gemini', model: 'gemini-3.6-flash' }, mission: args.mission };
      map.set(a.id, a); starts.push({ ...args, agentId: a.id }); peak = Math.max(peak, live());
      setTimeout(() => { const r = script(args, a, starts.length); Object.assign(a, r.state === 'failed' ? { state: 'failed', reason: r.reason, reasonFull: r.reasonFull } : { state: 'done', result: r.result }); for (const fn of [...listeners]) fn(a); }, 5);
      return a;
    },
    stop(id) { const a = map.get(String(id)); if (!a || a.state !== 'working') return false; Object.assign(a, { state: 'stopped', reason: 'Mission stopped' }); setImmediate(() => listeners.forEach((fn) => fn(a))); return true; },
  };
  return api;
}
const ok = (n) => ({ state: 'done', result: { outcome: `made ${n}`, report: 'r', files: [], place: null } });
const fail = (full) => ({ state: 'failed', reason: full.slice(0, 100), reasonFull: full });
const crew = Object.fromEntries(SUBAGENTS.map((s) => [s.id, { ...s, spec: 'x:y', slot: 'agents' }]));
const P = (ids, extra = {}) => JSON.stringify({ direct: false, summary: 'Do it.', criteria: ['ok'], steps: ids.map((id) => ({ id, agent: 'scout', returns: 'answer', criteria: ['ok'], review: false, needs: [], title: id, brief: `brief ${id}`, ...extra })) });
const planner = (text) => async () => text;
const mk = (agents, o = {}) => createOrchestrator({ agents, crewFor: (id) => crew[id] ?? null, plan: planner(P(['s1'])), sleep: async (ms) => { (o.sleeps ??= []).push(ms); }, jitter: () => 1500, ...o });

// (b) a 2 s per-minute limit: waits ~3.5 s (not really: the sleep is a stub), runs the same step again, no attempt burned
{
  const sleeps = [], ag = fakeAgents((a, x, i) => (i === 1 ? fail(PERMIN(2)) : ok(i)));
  const out = await mk(ag, { sleeps, sleep: async (ms) => { sleeps.push(ms); } }).run('obj');
  assert.equal(out.status, 'done', out.summary); assert.equal(ag.starts.length, 2);
  assert.deepEqual(sleeps, [3500]); assert.equal(out.steps.s1.attempts, 1); assert.equal(out.problems.length, 0);
}
// the wait stops at 2 per step: a third per-minute 429 counts as the model being limited
{
  const marks = [], ag = fakeAgents((a, x, i) => (i <= 3 ? fail(PERMIN(5)) : ok(i)));
  const out = await mk(ag, { quota: { mark: (m) => marks.push(m), available: () => ({ ok: true }) } }).run('obj');
  assert.equal(out.status, 'done', out.summary); assert.equal(ag.starts.length, 4); assert.equal(marks.length, 1); assert.equal(marks[0].model, 'gemini-3.6-flash'); assert.equal(marks[0].provider, 'gemini');
}
// a retry delay over 90 s is not waited for: the model is marked and the step goes to the next one at once
{
  const marks = [], sleeps = [], ag = fakeAgents((a, x, i) => (i === 1 ? fail(PERMIN(600)) : ok(i)));
  const out = await mk(ag, { sleeps, sleep: async (ms) => { sleeps.push(ms); }, quota: { mark: (m) => marks.push(m), available: () => ({ ok: true }) } }).run('obj');
  assert.equal(out.status, 'done'); assert.equal(sleeps.length, 0); assert.equal(marks.length, 1); assert.equal(ag.starts.length, 2);
}
// (c) a daily limit on model A: A is marked per model, the step is relaunched, attempts not burned
{
  const marks = [], ag = fakeAgents((a, x, i) => (i === 1 ? fail(DAILY) : ok(i)));
  const out = await mk(ag, { quota: { mark: (m) => marks.push(m), available: () => ({ ok: true }) } }).run('obj');
  assert.equal(out.status, 'done', out.summary); assert.equal(ag.starts.length, 2); assert.equal(out.steps.s1.attempts, 1);
  assert.equal(marks[0].model, 'gemini-3.6-flash'); assert.ok(Number.isFinite(marks[0].until) && marks[0].until > Date.now());
}
// (d) every model limited: one launch, the mission pauses with a spoken line that says when it resets, later steps are not failed one by one
{
  const until = Date.now() + 3 * 3600_000, ag = fakeAgents(() => fail(DAILY));
  const o = createOrchestrator({ agents: ag, crewFor: (id) => crew[id] ?? null, plan: planner(JSON.stringify({ direct: false, summary: 's', criteria: ['ok'], steps: [{ id: 's1', agent: 'scout', returns: 'answer', criteria: ['ok'], review: false, needs: [], title: 'a', brief: 'b' }, { id: 's2', agent: 'writer', returns: 'files', criteria: ['ok'], review: false, needs: ['s1'], title: 'c', brief: 'd' }] })), quota: { mark() {}, available: () => ({ ok: false, until }) }, sleep: async () => {} });
  const out = await o.run('obj');
  assert.equal(ag.starts.length, 1, 'no loop'); assert.equal(out.status, 'failed');
  assert.match(out.summary, /allowance is used up, resets about /); assert.match(out.summary, /free/); assert.ok(out.paused && out.paused.until === until);
  assert.equal(out.problems.length, 0, 'no step-by-step failures'); assert.equal(out.steps.s2.status, 'skipped');
}
// (e) parallelism is config driven and defaults to the caller's choice: 1 means one agent at a time
{
  const ag = fakeAgents((a, x, i) => ok(i));
  const o = createOrchestrator({ agents: ag, crewFor: (id) => crew[id] ?? null, parallel: () => 1, plan: planner(P(['s1', 's2', 's3'])) });
  const out = await o.run('obj'); assert.equal(out.status, 'done'); assert.equal(ag.peak, 1);
  const ag2 = fakeAgents((a, x, i) => ok(i));
  const o2 = createOrchestrator({ agents: ag2, crewFor: (id) => crew[id] ?? null, plan: planner(P(['s1', 's2', 's3'])) });
  await o2.run('obj'); assert.ok(ag2.peak >= 2, 'default stays 3');
}
// no quota hooks at all (old wiring): a daily limit fails the step as before, once
{
  const ag = fakeAgents(() => fail(DAILY));
  const out = await mk(ag).run('obj');
  assert.equal(out.status, 'failed'); assert.equal(ag.starts.length, 1); assert.equal(out.steps.s1.status, 'failed');
}

// I1 in the orchestrator: a daily limit that still carries a retryDelay never waits, and the pause line carries the real reset (not "in 30 seconds")
{
  const BOTH = DAILY.replace('"quotaValue":"20"}]}', '"quotaValue":"20"}]},{"retryDelay":"21s"}');
  const sleeps = [], ag = fakeAgents(() => fail(BOTH));
  const out = await mk(ag, { sleep: async (ms) => { sleeps.push(ms); }, quota: { mark() {}, available: () => ({ ok: false, until: null }) } }).run('obj');
  assert.equal(sleeps.length, 0, 'no wait for a daily limit'); assert.equal(ag.starts.length, 1);
  assert.ok(out.paused.until > Date.now() + 60_000, 'the reset is midnight Pacific, not retryDelay');
}
// M2: the model the agent actually ran on is marked too (an alias in the body does not hide it)
{
  const marks = [], ag = fakeAgents((a, x, i) => (i === 1 ? fail(DAILY) : ok(i)));
  const orig = ag.start; ag.start = async (args) => { const a = await orig(args); a.model = { provider: 'gemini', model: 'gemini-3.6-flash-latest' }; return a; };
  const out = await mk(ag, { quota: { mark: (m) => marks.push(m.model), available: () => ({ ok: true }) } }).run('obj');
  assert.equal(out.status, 'done'); assert.deepEqual(marks.sort(), ['gemini-3.6-flash', 'gemini-3.6-flash-latest']);
}
console.log('quotaorch ok');
