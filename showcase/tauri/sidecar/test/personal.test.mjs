// Inbal's own file (~/Developer/jarvis-personal.json): Instinct's number and a few facts, seeded once and never in source or logs.
import assert from 'node:assert/strict';
import path from 'node:path';
import { loadPersonal, seedPersonal, personalPath } from '../personal.mjs';
import { createInstinct } from '../instinct.mjs';
import { createTools } from '../tools.mjs';

const NUM = '+15550100123';
const file = JSON.stringify({ instinct: { address: '+1 (555) 010-0123' }, facts: ['Inbal likes oat milk.', 'Inbal lives in Haifa.'] });
const rf = (text) => () => text;

// loading: valid, missing, invalid
assert.deepEqual(loadPersonal({ file: '/x', readFile: rf(file) }), { instinct: { address: '+1 (555) 010-0123' }, facts: ['Inbal likes oat milk.', 'Inbal lives in Haifa.'] });
assert.equal(loadPersonal({ file: '/x', readFile: () => { throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); } }), null);
for (const bad of ['', 'not json', '[1,2]', '"x"', 'null', '{}', '{"instinct":5,"facts":"no"}']) assert.equal(loadPersonal({ file: '/x', readFile: rf(bad) }), null, bad);
assert.deepEqual(loadPersonal({ file: '/x', readFile: rf('{"facts":["a fact here",5,null,"b fact here"]}') }), { facts: ['a fact here', 'b fact here'] });
// default path and the env override
assert.equal(personalPath({}, '/Users/i'), path.join('/Users/i', 'Developer', 'jarvis-personal.json'));
assert.equal(personalPath({ JARVIS_PERSONAL: '/tmp/p.json' }, '/Users/i'), '/tmp/p.json');

// seeding
const make = () => {
  const cfg = {}; const added = [], remembered = [], logs = [];
  const instinct = createInstinct({ getConfig: () => cfg, setConfig: (p) => Object.assign(cfg, p), sendIMessage: async () => ({ sent: true }), readMessages: async () => ({ ok: true, messages: [] }) });
  const facts = [];
  return {
    cfg, added, remembered, logs, facts, instinct,
    deps: { instinct, addFact: async (t) => { const f = { id: `f${facts.length}`, text: t }; facts.push(f); added.push(t); return f; }, listFacts: () => facts.slice(), knowledge: { remember: async (i) => { remembered.push(i); } }, log: (...a) => logs.push(a) },
  };
};
{
  const m = make(), p = loadPersonal({ file: '/x', readFile: rf(file) });
  const r1 = await seedPersonal(p, m.deps);
  assert.equal(m.cfg.instinctAddress, NUM); assert.equal(m.cfg.instinctChannel, 'imessage');
  assert.deepEqual(m.added, ['Inbal likes oat milk.', 'Inbal lives in Haifa.']);
  assert.deepEqual(m.remembered.map((x) => x.text), m.added); assert.ok(m.remembered.every((x) => x.source === 'fact' && x.id));
  assert.deepEqual(r1, { instinct: true, facts: 2 });
  const r2 = await seedPersonal(p, m.deps); // idempotent
  assert.equal(m.added.length, 2); assert.equal(m.remembered.length, 2); assert.deepEqual(r2, { instinct: false, facts: 0 });
  // an already-configured Instinct is not overwritten by the file
  m.cfg.instinctAddress = '+972501234567';
  await seedPersonal(p, m.deps); assert.equal(m.cfg.instinctAddress, '+972501234567');
  assert.ok(!JSON.stringify(m.logs).includes('0100123'), 'no number in the log output');
}
// an invalid number is ignored; the facts still go in
{
  const m = make();
  await seedPersonal({ instinct: { address: '12345' }, facts: ['Inbal has a cat named Miso.'] }, m.deps);
  assert.equal(m.cfg.instinctAddress, undefined); assert.deepEqual(m.added, ['Inbal has a cat named Miso.']);
}
// null (no file / invalid file): nothing happens
{ const m = make(); assert.deepEqual(await seedPersonal(null, m.deps), { instinct: false, facts: 0 }); assert.equal(m.added.length, 0); }
// checkFact still applies: a secret-looking value is rejected, and at most 10 facts are read
{
  const m = make();
  const many = Array.from({ length: 14 }, (_, i) => `Inbal fact number ${i + 1} is fine.`);
  const r = await seedPersonal({ facts: ['Inbal\'s password is hunter2', 'Inbal card 4242 4242 4242 4242 here', ...many] }, m.deps);
  assert.ok(!m.added.some((t) => /hunter2|4242/.test(t)));
  assert.equal(m.added.length, 8, 'the first 10 entries are considered; the 2 secret ones are skipped'); assert.equal(r.facts, 8);
}
// the tool says the number is normally already saved
{
  const noop = () => {};
  const m = make();
  const { tools } = createTools({ allowActions: () => false, ui: noop, ask: async () => false, openUrl: noop, onCommitments: noop, showList: noop, fmtWhen: String, commitmentsText: () => '', userName: 'Test', instinct: m.instinct });
  const d = tools.find((t) => t.name === 'configure_instinct').description;
  assert.match(d, /already saved/); assert.match(d, /instinct_status first/); assert.match(d, /never ask Inbal to dictate/);
}
console.log('personal ok');
