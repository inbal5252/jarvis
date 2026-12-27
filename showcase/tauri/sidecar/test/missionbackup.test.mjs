// A mission survives models that give out: the planner has backups, and a step that hangs or is refused goes on with another model.
import assert from 'node:assert/strict'; import { test } from 'node:test'; import { EventEmitter } from 'node:events'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createAgents } from '../agents.mjs'; import { createOrchestrator } from '../orchestrator.mjs'; import { planWith } from '../plannerpick.mjs'; import { checkOpen, checkRead, checkWrite } from '../safety.mjs';
const A = { provider: 'p', model: 'a' }, B = { provider: 'p', model: 'b' }, C = { provider: 'p', model: 'c' };
test('the planner: the next one when one fails or says nothing, full ones last, a stop ends it', async () => {
  const seen = [], miss = [], call = async (r) => { seen.push(r.model); if (r === A) throw new Error('429'); return r === B ? ' ' : 'plan'; };
  assert.equal(await planWith([A, B, C], call, { failed: (r) => miss.push(r.model) }), 'plan'); assert.deepEqual(seen, ['a', 'b', 'c']); assert.deepEqual(miss, ['a', 'b']);
  seen.length = 0; assert.equal(await planWith([A, C], call, { free: (r) => r !== A }), 'plan'); assert.deepEqual(seen, ['c']);
  await assert.rejects(planWith([A], call), /429/); const s = new AbortController(); s.abort(); seen.length = 0; await assert.rejects(planWith([C], call, { signal: s.signal })); assert.deepEqual(seen, []);
});
test('a whole mission, with a model that is full on the first step and one that is gone on the second', async (t) => {
  const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'roamies-mb-'))); t.after(() => fs.rmSync(home, { recursive: true, force: true })); const ran = []; let mgr = null;
  const fork = () => { const c = new EventEmitter(); Object.assign(c, { connected: true, kill() { setImmediate(() => c.emit('close', null, 'SIGTERM')); }, send(m) {
    if (m.t !== 'start') return; ran.push(m.model.model); setImmediate(() => {
      if (m.model.model === 'bad') c.emit('message', { t: 'end', ok: false, error: ran.length < 2 ? 'Gemini API error (429): { "error": { "code": 429, "message": "You exceeded your current quota" } }' : 'The provider returned an empty error response (HTTP 404), with no further detail.' });
      else { c.emit('message', { t: 'finish', result: { outcome: 'Done.', report: 'Three facts.', files: [] } }); c.emit('message', { t: 'end', ok: true }); }
      c.emit('close', 0, null); }); } }); return c; };
  mgr = createAgents({ fork, ui() {}, root: path.join(home, 'Roamies'), userName: 'Inbal', runner: '/x', safety: { checkRead, checkWrite, checkOpen }, home, log() {},
    config: { model: async () => ({ provider: 'x', model: 'bad', route: 'api' }), canHop: () => true, nextModel: async () => ({ provider: 'x', model: 'good', route: 'api' }), creds: async () => ({}), allowActions: () => true, image: () => null, open: async () => {}, reveal: async () => {} } });
  const plan = JSON.stringify({ summary: 'Two steps', direct: false, steps: [{ id: 's1', title: 'Find facts', agent: 'scout', brief: 'Find three facts about the Eiffel Tower.', needs: [], returns: 'answer', criteria: ['three facts'], review: false }, { id: 's2', title: 'Write them', agent: 'writer', brief: 'Write the three facts as a short text.', needs: ['s1'], returns: 'answer', criteria: ['a text'], review: false }] });
  const out = await createOrchestrator({ agents: mgr, plan: async () => plan }).run('Three facts about the Eiffel Tower, written down.');
  assert.equal(out.status, 'done', out.summary + JSON.stringify(out.problems)); assert.deepEqual(ran, ['bad', 'good', 'bad', 'good']);
});
