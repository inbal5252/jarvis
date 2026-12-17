// Feature 2 fix round: inside a phone turn no approval is ever answered automatically. Every "skip Allow prompts" / "always allow" seam (tools confirm, MCP confirm and trust,
// agents, mission approvals) is closed while a phone turn is running or for anything it started, and the question becomes a code texted to the paired phone instead.
// Each seam is exercised for real with skipAllow ON (the default), plus a control outside a phone turn that still auto-approves.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'phonegate-test-'));
process.env.HOME = TMP; process.env.USERPROFILE = TMP;
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
const { createPhoneGate } = await import('../phonegate.mjs');
const { createPhone } = await import('../phone.mjs');
const { createTools } = await import('../tools.mjs');
const { createMcpTools } = await import('../mcp.mjs');
const { checkMcpCall, isYes, checkRead, checkWrite, checkOpen, checkLink } = await import('../safety.mjs');
const { createAgents } = await import('../agents.mjs');
const { createMissionApprovals } = await import('../approvals.mjs');

const phone = createPhone({ getConfig: () => ({ phoneHandle: '+15550100199' }), setConfig() {}, inbox: {}, send: async () => ({ sent: true }), runTurn: async () => ({}), tell() {}, log() {} });
const gate = createPhoneGate({ approve: (q, c) => phone.approve(q, c) });
const newCtx = (origin = 'text') => ({ grants: new Set(), challenges: [], origin, via: 'phone' });
const macAsked = [];
const macAsk = async (o) => { macAsked.push(o); return 'Allow'; };
const SKIP = () => true; // Skip Allow prompts: ON, the default

// ---- the gate itself
{
  assert.equal(gate.skip(SKIP)(), true, 'outside a phone turn skipAllow is unchanged');
  assert.equal(gate.origin(), null);
  const ctx = newCtx();
  await gate.run(ctx, async () => {
    assert.equal(gate.skip(SKIP)(), false, 'inside a phone turn it is off');
    assert.equal(gate.origin(), 'phone');
    await new Promise((r) => setImmediate(r));
    assert.equal(gate.skip(SKIP)(), false, 'and stays off across awaits');
  });
  assert.equal(gate.skip(SKIP)(), true, 'back to normal afterwards');
  assert.equal(gate.trust(() => true)(), true);
  await gate.run(newCtx(), async () => assert.equal(gate.trust(() => true)('mail'), false, 'always-allow connections are not trusted inside a phone turn'));
}

// ---- seam 1: tools.mjs confirm() (run_command at ASK level, file overwrite)
const toolsFor = () => createTools({ allowActions: () => true, ui: () => {}, ask: gate.ask(macAsk), openUrl: async () => {}, onCommitments: async () => {}, showList: async () => {}, fmtWhen: String, commitmentsText: () => '', userName: 'Test', skipAllow: gate.skip(SKIP), instinctCtx: () => ({ missionId: 'chat', unattended: false }) }).tools;
{
  const tools = toolsFor(), run = tools.find((t) => t.name === 'run_command'), write = tools.find((t) => t.name === 'write_file');
  const f = path.join(TMP, 'victim.dmg'); fs.writeFileSync(f, 'x');
  const ctx = newCtx('delete the installer');
  await gate.run(ctx, async () => { await assert.rejects(run.execute({ command: `rm ${f}` }, {}), /said no/); });
  assert.ok(fs.existsSync(f), 'the file is still there: rm did not run');
  assert.equal(ctx.challenges.length, 1, 'a code was issued instead'); assert.equal(macAsked.length, 0, 'and nothing was shown on the Mac');
  assert.match(ctx.challenges[0].display, /rm /);
  // overwrite of an existing file
  const g = path.join(TMP, 'doc.txt'); fs.writeFileSync(g, 'old');
  const c2 = newCtx('overwrite');
  await gate.run(c2, async () => { await write.execute({ path: g, content: 'new' }, {}).catch(() => {}); });
  assert.equal(fs.readFileSync(g, 'utf8'), 'old', 'the existing file was not overwritten'); assert.equal(c2.challenges.length, 1);
  // control: outside a phone turn skipAllow still runs it without asking
  const h = path.join(TMP, 'plain.dmg'); fs.writeFileSync(h, 'x');
  await run.execute({ command: `rm ${h}` }, {});
  assert.ok(!fs.existsSync(h), 'control: normal behaviour is unchanged'); assert.equal(macAsked.length, 0);
}

// ---- seam 2: mcp.mjs (a write that is not read-only: skipAllow, and the always-allow trust)
{
  let ran = 0;
  const mcp = { has: () => true, tool: async () => ({ annotations: {}, execute: async () => { ran++; return 'ok'; } }) };
  const mk = (trusted) => createMcpTools({ mcp, ask: gate.ask(macAsk), isYes, skipAllow: gate.skip(SKIP), trusted: gate.trust(trusted), userName: 'Ken', checkCall: checkMcpCall }).find((t) => t.name === 'use_connection');
  for (const trusted of [() => false, () => true]) {
    const uc = mk(trusted), ctx = newCtx('update the ticket');
    const before = ran;
    await gate.run(ctx, async () => { await assert.rejects(uc.execute({ server: 'linear', tool: 'update_issue', args: '{"id":"A-1","title":"changed"}' }, {}), /said no/); });
    assert.equal(ran, before, 'the connection tool did not run'); assert.equal(ctx.challenges.length, 1);
  }
  const uc = mk(() => false);
  assert.equal(await uc.execute({ server: 'linear', tool: 'update_issue', args: '{"id":"A-1"}' }, {}), 'ok', 'control: outside a phone turn skipAllow runs it');
  assert.equal(macAsked.length, 0);
}


// ---- I2 at the MCP seam: the question clips the arguments at 160 characters, so the full ones travel with it and the phone is shown them
{
  const mcp = { has: () => true, tool: async () => ({ annotations: {}, execute: async () => 'ran' }) };
  const fresh = createPhone({ getConfig: () => ({ phoneHandle: '+15550100199' }), setConfig() {}, inbox: {}, send: async () => ({ sent: true }), runTurn: async () => ({}), tell() {}, log() {} });
  const g = createPhoneGate({ approve: (q, c) => fresh.approve(q, c) });
  const uc = createMcpTools({ mcp, ask: g.ask(macAsk), isYes, skipAllow: g.skip(SKIP), trusted: g.trust(() => false), userName: 'Ken', checkCall: checkMcpCall }).find((t) => t.name === 'use_connection');
  const ctx = newCtx('send it');
  const body = `${'a'.repeat(300)} TAIL-MARKER-ENDS-HERE`;
  await g.run(ctx, async () => { await assert.rejects(uc.execute({ server: 'linear', tool: 'update_issue', args: JSON.stringify({ body }) }, {}), /said no/); });
  assert.equal(ctx.challenges.length, 1);
  assert.match(ctx.challenges[0].display, /TAIL-MARKER-ENDS-HERE/, 'the phone is shown the whole call, not the clipped one');
}

// ---- seam 3: agents.mjs. An agent started in a phone turn is marked, and its asks are never auto-yes'd or auto-trusted
{
  const home = fs.realpathSync.native(fs.mkdtempSync(path.join(TMP, 'agents-')));
  const children = [];
  const fork = () => { const c = new EventEmitter(); Object.assign(c, { sent: [], connected: true, send(m) { c.sent.push(m); }, kill(sig) { if (sig === 'SIGTERM') setImmediate(() => c.emit('close', null, sig)); } }); children.push(c); return c; };
  const config = { model: async () => ({ provider: 'anthropic', model: 'm1', route: 'api' }), creds: async () => ({}), allowActions: () => true, userWords: () => '', skipAllow: gate.skip(SKIP), originOf: () => gate.origin(), image: () => null, open: async () => {}, reveal: async () => {}, connections: { names: () => [], has: () => true, tools: async () => [], tool: async () => ({ annotations: null }), call: async () => '', trusted: () => true } };
  const mgr = createAgents({ fork, ui: () => {}, config, root: path.join(home, 'Roamies'), userName: 'Ken', runner: '/x/agentrun.mjs', safety: { checkRead, checkWrite, checkOpen, checkLink }, home, now: () => 1 });
  const wait = (ms = 60) => new Promise((r) => setTimeout(r, ms));
  const phoneAgent = await gate.run(newCtx('agent'), () => mgr.start({ type: 'maker', title: 'From phone', brief: 'Do a thing.' }));
  const macAgent = await mgr.start({ type: 'maker', title: 'From the Mac', brief: 'Do another.' });
  assert.equal(mgr.get(phoneAgent.id).origin, 'phone'); assert.equal(mgr.get(macAgent.id).origin, undefined);
  const [cp, cm] = [children[0], children[1]];
  cp.emit('message', { t: 'ask', id: 1, question: 'Run `rm -r build`?' });
  cm.emit('message', { t: 'ask', id: 1, question: 'Run `rm -r build`?' });
  await wait();
  assert.ok(!cp.sent.some((m) => m.t === 'reply'), 'a phone-started agent is never auto-answered yes');
  assert.equal(mgr.get(phoneAgent.id).state, 'waiting', 'its question waits for him at the Mac');
  assert.deepEqual(cm.sent.at(-1), { t: 'reply', id: 1, value: true }, 'control: a Mac-started agent still follows skipAllow');
  mgr.stopAll();
}

// ---- seam 4: mission approvals (skipAllow on a classless ask, and a class the user switched off)
{
  const asked = [];
  const ap = createMissionApprovals({ ask: async (o) => { asked.push(o); return 'Allow'; }, off: () => ['message', 'delete'] });
  ap.begin('m1', {});
  assert.equal(await ap.decide('m1', { question: 'Run `ls`?', skipAllow: true }), true, 'control: skipAllow answers a classless ask');
  assert.equal(await ap.decide('m1', { question: 'gmail: send_message {}', skipAllow: true }), true, 'control: a switched-off class never asks');
  assert.equal(asked.length, 0);
  assert.equal(await ap.decide('m1', { question: 'Run `ls`?', skipAllow: true, phone: true }), true, 'asked, and he said yes at the Mac');
  assert.equal(asked.length, 1, 'a phone mission asks even with skipAllow on');
  assert.equal(await ap.decide('m1', { question: 'gmail: send_message {}', skipAllow: true, phone: true }), true);
  assert.equal(asked.length, 2, 'and a class switched off in settings still asks for a phone mission');
}


// ---- standing rules: a job scheduled from a phone turn would later run with skipAllow on, so scheduling needs the code too
{
  let ran = 0;
  const job = { name: 'schedule_job', execute: async () => { ran++; return 'scheduled'; } };
  const fresh = createPhone({ getConfig: () => ({ phoneHandle: '+15550100199' }), setConfig() {}, inbox: {}, send: async () => ({ sent: true }), runTurn: async () => ({}), tell() {}, log() {} });
  const g2 = createPhoneGate({ approve: (q, c) => fresh.approve(q, c) });
  const guarded = g2.guard(job, (a) => `Schedule a job: ${a.task}`);
  assert.equal(await guarded.execute({ task: 'clean downloads' }, {}), 'scheduled', 'outside a phone turn it is unchanged');
  const ctx = newCtx('schedule it');
  await g2.run(ctx, async () => { await assert.rejects(guarded.execute({ task: 'clean downloads' }, {}), /code/i); });
  assert.equal(ran, 1, 'not scheduled from the phone without the code'); assert.equal(ctx.challenges.length, 1);
  assert.match(ctx.challenges[0].display, /clean downloads/);
}


// ---- I1: only asks that belong to the phone turn are texted; everything else asks the Mac as normal
{
  const fresh = createPhone({ getConfig: () => ({ phoneHandle: '+15550100199' }), setConfig() {}, inbox: {}, send: async () => ({ sent: true }), runTurn: async () => ({}), tell() {}, log() {} });
  const g = createPhoneGate({ approve: (q, c) => fresh.approve(q, c) });
  const seen = [];
  const ask = g.ask(async (o) => { seen.push(o.placeholder); return 'Allow'; });
  const ctx = newCtx('phone request');
  let release; const hold = new Promise((r) => { release = r; });
  const turn = g.run(ctx, async () => { await hold; return ask({ placeholder: 'Delete the old installers?', choices: ['Allow', "Don't allow"] }); });
  // while the phone turn is running: a Mac-started mission, a Live tool call and an agent ask (all outside its context)
  const mission = await ask({ placeholder: 'Run `npm install`?', choices: ['Allow', "Don't allow"], always: true });
  const live = await ask({ placeholder: 'Click "Save"?', choices: ['Allow', "Don't allow"] });
  const typed = await ask({ prompt: 'Paste the API key', placeholder: 'key', mask: true });
  assert.deepEqual(seen, ['Run `npm install`?', 'Click "Save"?', 'Paste the API key'].slice(0, 2).concat(['key']), 'they all reached the Mac');
  assert.equal(mission, 'Allow'); assert.equal(live, 'Allow'); assert.equal(typed, 'Allow');
  assert.equal(ctx.challenges.length, 0, 'and nothing was texted for them');
  release();
  assert.equal(await turn, false, 'the phone turn is the only one challenged');
  assert.equal(ctx.challenges.length, 1); assert.match(ctx.challenges[0].display, /installers/);
  assert.equal(g.ctx(), null, 'no context outside');
  // after the turn is over, work it started (an agent, a mission) is no longer a phone question: it asks at the Mac
  let later;
  const kept = await g.run(newCtx('x'), async () => { later = new Promise((r) => setTimeout(() => r(ask({ placeholder: 'Run `ls`?', choices: ['Allow', "Don't allow"] })), 20)); return 1; });
  assert.equal(kept, 1);
  assert.equal(await later, 'Allow', 'an ask that arrives after the turn closed goes to the Mac');
  assert.equal(seen.at(-1), 'Run `ls`?');
  // a typed-answer question inside the turn gets nothing; and nothing is ever read as a yes from a text
  const c2 = newCtx('typed');
  assert.equal(await g.run(c2, () => ask({ prompt: 'Paste the key', placeholder: 'key', mask: true })), null);
}

// ---- wiring: every seam in sidekick goes through the gate
{
  const sk = fs.readFileSync(new URL('../sidekick.mjs', import.meta.url), 'utf8');
  assert.match(sk, /from '\.\/phonegate\.mjs'/);
  assert.ok((sk.match(/skipAllow: phoneGate\.skip\(/g) ?? []).length >= 3, 'tools, mcp and agents skipAllow all go through the gate');
  assert.ok((sk.match(/trusted: phoneGate\.trust\(/g) ?? []).length >= 2, 'both always-allow trust checks go through the gate');
  assert.match(sk, /originOf: \(\) => phoneGate\.origin\(\)/, 'agents are marked when a phone turn started them');
  assert.match(sk, /phone: a\.origin === 'phone'/, 'mission asks carry the phone origin');
  assert.match(sk, /phoneGate\.guard\(t, /, 'schedule_job and update_job are guarded');
  assert.doesNotMatch(sk, /skipAllow: \(\) => !!config\.allowActions && !!config\.skipAllow/, 'no ungated skipAllow left');
}
console.log('phonegate tests: passed');
