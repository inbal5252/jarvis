// Shared rig for the phonegate round-2 tests: a real agents manager with a fake child, a real phone and a real gate.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
const { createPhoneGate } = await import('../phonegate.mjs');
const { createPhone } = await import('../phone.mjs');
const { checkRead, checkWrite, checkOpen, checkLink } = await import('../safety.mjs');
const { createAgents } = await import('../agents.mjs');
export const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'phonegate2-rig-'));
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
export const mkPhone = () => createPhone({ getConfig: () => ({ phoneHandle: '+15550100199' }), setConfig() {}, inbox: {}, send: async () => ({ sent: true }), runTurn: async () => ({}), tell() {}, log() {} });
export const newCtx = (origin = 'text') => ({ grants: new Set(), challenges: [], notes: [], origin, via: 'phone' });
export const SKIP = () => true;
export const wait = (ms = 40) => new Promise((r) => setTimeout(r, ms));
export function rig(extra = {}, homeDir = null) {
  const phone = mkPhone();
  const asked = [];
  const gate = createPhoneGate({ approve: (q, c) => { asked.push(q); return phone.approve(q, c); } });
  const home = homeDir ?? fs.realpathSync.native(fs.mkdtempSync(path.join(TMP, 'agents-')));
  const children = [];
  const fork = () => { const c = new EventEmitter(); Object.assign(c, { sent: [], connected: true, send(m) { c.sent.push(m); }, kill(sig) { if (sig === 'SIGTERM') setImmediate(() => c.emit('close', null, sig)); } }); children.push(c); return c; };
  const config = {
    model: async () => ({ provider: 'anthropic', model: 'm1', route: 'api' }), creds: async () => ({}), allowActions: () => true, userWords: () => '',
    skipAllow: gate.skip(SKIP), originOf: () => gate.origin(), phoneOK: (o, strict) => gate.confirm(o, strict), image: () => null, open: async () => {}, reveal: async () => {},
    connections: { names: () => [], has: () => false, list: () => [], tool: () => null },
    ...extra,
  };
  const mgr = createAgents({ fork, ui: () => {}, config, root: path.join(home, 'Roamies'), userName: 'Ken', runner: '/x/agentrun.mjs', safety: { checkRead, checkWrite, checkOpen, checkLink }, home, now: () => 1 });
  const tool = (n) => mgr.tools.find((t) => t.name === n);
  return { phone, gate, mgr, children, tool, asked, home };
}

