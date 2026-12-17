// Round 4, M1: a phone-origin agent cannot clear its own origin. Its state file is not writable by any agent tool, and the origin is also kept in the sidecar's own store, so a rewritten file does not
// free it after a restart.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
process.env.HOME = process.env.USERPROFILE = fs.mkdtempSync('/tmp/pg8-');
const { rig, newCtx, wait } = await import('./phonegate2-rig.mjs');
const { checkWrite, classifyCommand } = await import('../safety.mjs');
const { createAgents } = await import('../agents.mjs');
const { EventEmitter } = await import('node:events');
const { checkRead, checkOpen, checkLink } = await import('../safety.mjs');

const HOME = process.env.HOME, DIR = path.join(HOME, 'Roamies', 'Agents', 'tidy-up');
const level = (v) => v.level;
// ---- no agent tool can write, move or remove the record
fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(path.join(DIR, '.agent.json'), '{}');
const rec = path.join(DIR, '.agent.json');
assert.equal(level(checkWrite(rec, HOME, { exists: true, own: DIR })), 'block', 'write_file on the record is refused');
assert.equal(level(checkWrite(path.join(DIR, '.agent.json.tmp'), HOME, { exists: false, own: DIR })), 'block');
for (const cmd of ['echo {} > .agent.json', 'echo {} >> ./.agent.json', 'tee .agent.json < x', 'sed -i "" s/phone/mac/ .agent.json', 'sed -i s/phone/mac/ .agent.json', 'mv x .agent.json', 'cp x .agent.json', 'rm .agent.json', 'rm -f ./.agent.json', 'cat .agent.json | python3 -c "x" > .agent.json', `echo {} > ${rec}`, 'python3 -c "open(\'.agent.json\',\'w\').write(\'{}\')"', 'ln -sf /tmp/x .agent.json']) {
  assert.notEqual(level(classifyCommand(cmd, HOME, { cwd: DIR, own: DIR, exists: () => true })), 'safe', `${cmd} is not allowed to run by itself`);
  assert.equal(level(classifyCommand(cmd, HOME, { cwd: DIR, own: DIR, exists: () => true })), 'block', `${cmd} is refused`);
}
assert.equal(level(classifyCommand('echo hi > notes.txt', HOME, { cwd: DIR, own: DIR, exists: () => false })), 'safe', 'control: its own files are still fine');
assert.equal(level(classifyCommand('cat .agent.json', HOME, { cwd: DIR, own: DIR })) !== 'block', true, 'reading its own record is not blocked by this');

// ---- restart: the origin comes from the sidecar's own store, not from the file the agent could have rewritten
const r1 = rig({}, HOME);
const a = await r1.gate.run(newCtx('start'), () => r1.mgr.start({ type: 'maker', title: 'Cleaner', brief: 'Tidy.' }));
await wait(50);
const file = path.join(r1.mgr.get(a.id).dir, '.agent.json');
const rewritten = JSON.parse(fs.readFileSync(file, 'utf8')); delete rewritten.origin; rewritten.state = 'done'; // what a compromised agent would leave behind
fs.writeFileSync(file, JSON.stringify(rewritten));
r1.mgr.stopAll?.();
const children = [];
const fork = () => { const c = new EventEmitter(); Object.assign(c, { sent: [], connected: true, send(m) { c.sent.push(m); }, kill(sig) { if (sig === 'SIGTERM') setImmediate(() => c.emit('close', null, sig)); } }); children.push(c); return c; };
const config = { model: async () => ({ provider: 'anthropic', model: 'm1', route: 'api' }), creds: async () => ({}), allowActions: () => true, userWords: () => '', skipAllow: () => true, originOf: () => null, image: () => null, open: async () => {}, reveal: async () => {}, connections: { names: () => [], has: () => false, list: () => [], tool: () => null } };
const mgr2 = createAgents({ fork, ui: () => {}, config, root: path.join(HOME, 'Roamies'), userName: 'Ken', runner: '/x/agentrun.mjs', safety: { checkRead, checkWrite, checkOpen, checkLink }, home: HOME, now: () => 1 });
await mgr2.loaded;
assert.equal(mgr2.get(a.id)?.origin, 'phone', 'after a restart the agent is still phone-origin although its file lost the field');
await mgr2.start({ type: 'maker', title: 'Cleaner', brief: 'Carry on, from the Mac.', continue: a.id });
children.at(-1).emit('message', { t: 'ask', id: 1, question: 'Run `python3 tidy.py`?' }); await wait(60);
assert.ok(!children.at(-1).sent.some((m) => m.t === 'reply' && m.value === true), 'a continue stays gated: skipAllow is on and nothing was auto-approved');
// the store is not under the agent's reach
assert.equal(level(checkWrite(path.join(HOME, 'Roamies', 'Data', 'agent-origins.json'), HOME, { exists: true, own: DIR })), 'block');
mgr2.stopAll?.();
console.log('phonegate8 tests: passed'); process.exit(0);
