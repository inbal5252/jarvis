// A background agent whose model gives out goes on with the next one, in the same folder: his research at 06:00 failed on three days because one model was full.
import assert from 'node:assert/strict'; import { EventEmitter } from 'node:events'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createAgents } from '../agents.mjs'; import { checkOpen, checkRead, checkWrite } from '../safety.mjs';

const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'roamies-hop-'))), kids = [], ui = [], log = [], given = []; let T = 1_800_000_000_000, next = [{ provider: 'local', model: 'm2', route: 'api', images: false }, { provider: 'local', model: 'm3', route: 'api' }], ends = 0;
const fork = () => { const c = new EventEmitter(); Object.assign(c, { sent: [], connected: true, send(m) { c.sent.push(m); }, kill(sig) { if (sig === 'SIGTERM') setImmediate(() => c.emit('close', null, sig)); } }); kids.push(c); return c; };
const mgr = createAgents({ fork, ui: (m) => ui.push(m.e), root: path.join(home, 'Roamies'), userName: 'Inbal', runner: '/x', safety: { checkRead, checkWrite, checkOpen }, home, now: () => T, log: (k, v) => log.push([k, v]),
  config: { model: async () => ({ provider: 'gemini', model: 'm1', route: 'api' }), canHop: () => next.length > 0, nextModel: async (a, why) => { given.push([a.model.model, why]); return next.shift() ?? null; }, creds: async () => ({}), allowActions: () => true, image: () => ({ type: 'image', mediaType: 'image/png', data: 'AA' }), open: async () => {}, reveal: async () => {} } });
mgr.onEnd(() => { ends++; });
const settle = () => new Promise((r) => setTimeout(r, 60)), LIMIT = 'Gemini API error (429): { "error": { "code": 429, "message": "You exceeded your current quota, please check your plan and billing details." } }';

const a = await mgr.start({ type: 'researcher', title: 'Morning research', brief: 'Look up the news.', inputs: ['snap'], scheduled: true });
assert.equal(kids[0].sent[0].agent.hop, true, 'the worker may leave a full model at once');
kids[0].emit('message', { t: 'end', ok: false, error: LIMIT }); kids[0].emit('close', 0, null); await settle();
assert.equal(kids.length, 2, 'started again by itself'); assert.equal(mgr.get(a.id).state, 'working'); assert.equal(ends, 0, 'not over, so nobody is told it failed'); assert.ok(!ui.some((e) => e.type === 'fail'));
const m = kids[1].sent[0]; assert.equal(m.model.model, 'm2'); assert.equal(m.agent.dir, a.dir, 'the same folder'); assert.ok(!m.content.some((x) => x.type === 'image'), 'no pictures for a model that sees none'); assert.match(m.content[0].text, /Look up the news\.[\s\S]*Another model started this/);
// A model that hangs: three minutes of nothing, then the next one
T += 200_000; kids[1].emit('message', { t: 'beat' }); mgr.check(); await settle(); assert.equal(kids.length, 3); assert.equal(kids[2].sent[0].model.model, 'm3'); assert.equal(kids[2].sent[0].content[0].text.split('Another model started this').length, 2, 'said once');
assert.deepEqual(given.map((x) => x[0]), ['m1', 'm2']); assert.deepEqual(log.filter(([k]) => k === 'agent_hop').map(([, v]) => v.to), ['m2', 'm3']);
// Twice is enough: then it fails, and says why
kids[2].emit('message', { t: 'end', ok: false, error: LIMIT }); kids[2].emit('close', 0, null); await settle(); assert.equal(kids.length, 3); assert.equal(mgr.get(a.id).state, 'failed'); assert.equal(ends, 1);
// What is not the model's fault is not tried again, and neither is what he stopped
next = [{ provider: 'local', model: 'm2', route: 'api' }];
const b = await mgr.start({ type: 'maker', title: 'Page', brief: 'Make it.' }); kids[3].emit('message', { t: 'end', ok: false, error: 'Ended without a result' }); kids[3].emit('close', 0, null); await settle(); assert.equal(mgr.get(b.id).state, 'failed'); assert.equal(kids.length, 4);
const c = await mgr.start({ type: 'maker', title: 'Page 2', brief: 'Make it.' }); mgr.stop(c.id); await settle(); assert.equal(mgr.get(c.id).state, 'stopped'); assert.equal(kids.length, 5);
// A mission's step goes on with the next model too, also when it hangs: the mission only hears of it when it is over
const before = ends, d = await mgr.start({ type: 'maker', title: 'Step', brief: 'Do it.', mission: { id: 'm', stepId: 's' } }); assert.equal(kids[5].sent[0].agent.hop, true); T += 200_000; kids[5].emit('message', { t: 'beat' }); mgr.check(); await settle();
assert.equal(mgr.get(d.id).state, 'working'); assert.equal(kids[6].sent[0].model.model, 'm2'); assert.equal(next.length, 0); assert.equal(ends, before);
// Stopped in the moment between two models: it stays stopped
let give; next = { length: 1, shift: () => new Promise((r) => { give = r; }) };
kids[6].emit('message', { t: 'end', ok: false, error: LIMIT }); kids[6].emit('close', 0, null); await settle(); assert.equal(mgr.stop(d.id, { state: 'stopped', reason: 'Mission stopped' }), true); give({ provider: 'local', model: 'm3', route: 'api' }); await settle();
assert.equal(mgr.get(d.id).state, 'stopped'); assert.equal(mgr.get(d.id).reason, 'Mission stopped'); assert.equal(kids.length, 7); assert.equal(ends, before + 1);
fs.rmSync(home, { recursive: true, force: true }); console.log('agents: the next model goes on when one gives out: passed'); process.exit(0);
