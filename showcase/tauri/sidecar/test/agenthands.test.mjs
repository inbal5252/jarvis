// M6: a mission agent's screen work reaches the overlay (the Sidekick hops to each step, clicks go through the overlay), over the worker's IPC.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createAgents } from '../agents.mjs';
import { checkLink, checkOpen, checkRead, checkWrite } from '../safety.mjs';

const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'roamies-agenthands-')));
const children = [], seen = [];
const fork = () => { const c = new EventEmitter(); Object.assign(c, { sent: [], connected: true, send(m) { c.sent.push(m); }, kill() {} }); children.push(c); return c; };
const config = { model: async () => ({ provider: 'anthropic', model: 'm1', route: 'api' }), creds: async () => ({}), allowActions: () => true, image: () => null, open: async () => {}, reveal: async () => {}, missionScreen: () => true };
const mgr = createAgents({ fork, ui: (m) => seen.push(m), config, root: path.join(home, 'Roamies'), userName: 'Ken', runner: '/x/agentrun.mjs', safety: { checkRead, checkWrite, checkOpen, checkLink }, home });
const a = await mgr.start({ type: 'maker', title: 'Screen job', brief: 'Open Notes and write hello.', mission: { id: 'm-1', stepId: 's1' } });
const c = children[0];
assert.equal(c.sent[0].agent.screen, true);
const hands = () => seen.filter((m) => m.kind === 'hands');
c.emit('message', { t: 'ui', m: { kind: 'hands', on: true } });
c.emit('message', { t: 'ui', m: { kind: 'hands', step: { bounds: [1, 2, 3, 4] } } });
c.emit('message', { t: 'ui', m: { kind: 'hands', borrow: true } });
c.emit('message', { t: 'ui', m: { kind: 'hands', on: false } });
assert.equal(hands().length, 4, 'the overlay hears every hands event');
// Only hands events pass: the worker cannot draw, speak or change settings through this.
c.emit('message', { t: 'ui', m: { kind: 'reply', text: 'hi' } });
c.emit('message', { t: 'ui', m: { kind: 'agents', e: {} } });
c.emit('message', { t: 'ui', m: 'junk' });
assert.equal(seen.filter((m) => m.kind !== 'hands' && m.kind !== 'agents').length, 0);
assert.equal(seen.filter((m) => m.kind === 'reply').length, 0);
assert.ok(a.id);
// E4: send_agent refuses an on-screen request, and the same writing job with "in Google Docs" dropped (the model's dodge).
{
  const { resetScreenBlock } = await import('../docs.mjs');
  resetScreenBlock();
  let words = 'open Google Docs and write an essay';
  const cfg = { ...config, userWords: () => words };
  const m2 = createAgents({ fork, ui: () => {}, config: cfg, root: path.join(home, 'Roamies'), userName: 'Ken', runner: '/x/agentrun.mjs', safety: { checkRead, checkWrite, checkOpen, checkLink }, home });
  const send = m2.tools.find((t) => t.name === 'send_agent');
  await assert.rejects(() => send.execute({ title: 'Write a short essay', brief: 'Write a short essay in Google Docs.', type: 'maker', subagent: 'writer' }), /write_in_docs/);
  words = 'write an essay about the Titanic';
  await assert.rejects(() => send.execute({ title: 'Essay', brief: 'Write a short essay about the Titanic for the Google Docs page.', type: 'maker', subagent: 'writer' }), /write_in_docs/, 'the dodge that still names the app fails');
  resetScreenBlock();
}
fs.rmSync(home, { recursive: true, force: true });
console.log('agent hands tests: passed');
