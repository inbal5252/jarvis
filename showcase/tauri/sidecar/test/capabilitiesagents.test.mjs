// Per-agent availability end to end: an agent from the crew is told only its granted connections and skills, and cannot read or call
// a disabled or ungranted one even by asking the sidecar directly. Also: install_skill / forget_skill keep capabilities.json complete.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'roamies-capagents-test-'));
process.env.HOME = TMP; process.env.USERPROFILE = TMP; delete process.env.ROAMIES_DATA_DIR;
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
const K = await import('../skills.mjs');
const { createCapabilities } = await import('../capabilities.mjs');
const { createAgents, agentSystem } = await import('../agents.mjs');
const { checkLink, checkOpen, checkRead, checkWrite } = await import('../safety.mjs');
const { flushWrites } = await import('../store.mjs');

const rows = [{ name: 'mail', enabled: true, state: 'connected' }, { name: 'notes', enabled: true, state: 'connected' }];
const mcp = { status: () => rows, setEnabled: async () => null, add: async () => ({ ok: true }), remove: async () => true };
const caps = createCapabilities({ file: path.join(TMP, 'caps.json'), mcp, approve: async () => true });
await K.saveSkill({ name: 'Research sources', description: 'Cross-check sources.', steps: '1. Search.' });
await K.saveSkill({ name: 'Tidy desktop', description: 'Sort the desktop.', steps: '1. Sort.' });
await K.saveSkill({ name: 'Old way', description: 'Retired.', steps: '1. No.' });
await caps.disable('old-way');
for (const a of ['builder', 'writer', 'reviewer', 'tidier']) await caps.grantToAgent('research-sources', a, false);
for (const a of ['builder', 'writer', 'reviewer', 'tidier']) await caps.grantToAgent('connection:mail', a, false);

// The same wiring sidekick.mjs uses.
const config = {
  model: async () => ({ provider: 'anthropic', model: 'm1', route: 'api' }), creds: async () => ({}), allowActions: () => true, skipAllow: () => true, image: () => null,
  subagents: true, subagent: (n) => ['scout', 'builder'].includes(n) ? { id: n, label: n, type: n === 'scout' ? 'researcher' : 'maker', role: 'r', spec: 'x', slot: 's' } : null,
  connections: {
    names: (agent) => rows.filter((r) => r.enabled && caps.connectionAllowed(r.name, agent)).map((r) => r.name),
    allowed: (server, agent) => caps.connectionAllowed(server, agent),
    tools: async (s) => [{ name: `${s}_tool` }], tool: async (s, n) => ({ annotations: null, execute: async () => `ran ${s}.${n}` }), trusted: () => false,
  },
  skills: { list: (agent) => K.listSkills({ agent }).map((s) => ({ slug: s.slug, description: s.description })), read: (name, agent, file) => K.skillForAgent(name, agent, file) },
};
const children = [];
const fork = () => { const c = new EventEmitter(); Object.assign(c, { sent: [], connected: true, send(m) { c.sent.push(m); }, kill() {} }); children.push(c); return c; };
const mgr = createAgents({ fork, ui: () => {}, config, root: path.join(TMP, 'Roamies'), userName: 'Inbal', runner: '/x/agentrun.mjs', safety: { checkRead, checkWrite, checkOpen, checkLink }, home: TMP });
const ask = async (c, m) => { c.emit('message', m); for (let i = 0; i < 30 && !c.sent.some((s) => s.id === m.id); i++) await new Promise((r) => setTimeout(r, 10)); return c.sent.find((s) => s.id === m.id)?.value; };

await mgr.start({ type: 'researcher', title: 'Scout job', brief: 'Look.', subagent: 'scout' });
await mgr.start({ type: 'maker', title: 'Builder job', brief: 'Build.', subagent: 'builder' });
const [scout, builder] = children;
assert.deepEqual(scout.sent[0].agent.connections, ['mail', 'notes']);
assert.deepEqual(builder.sent[0].agent.connections, ['notes'], 'builder is not told about mail');
assert.deepEqual(scout.sent[0].agent.skills.map((s) => s.slug).sort(), ['research-sources', 'tidy-desktop']);
assert.deepEqual(builder.sent[0].agent.skills.map((s) => s.slug), ['tidy-desktop'], 'builder does not see research-sources; nobody sees the disabled one');

// Asking the sidecar directly does not get around it.
assert.deepEqual(await ask(builder, { t: 'mcp', id: 1, op: 'tools', server: 'mail', query: '' }), { error: 'mail is not available to this agent.' });
assert.deepEqual(await ask(builder, { t: 'mcp', id: 2, op: 'call', server: 'mail', tool: 'x', args: {} }), { error: 'mail is not available to this agent.' });
assert.deepEqual(await ask(builder, { t: 'mcp', id: 3, op: 'call', server: 'notes', tool: 'x', args: {} }), { value: 'ran notes.x' });
assert.deepEqual(await ask(scout, { t: 'mcp', id: 4, op: 'call', server: 'mail', tool: 'x', args: {} }), { value: 'ran mail.x' });
assert.match((await ask(scout, { t: 'skill', id: 5, name: 'research-sources' })).value, /Cross-check sources/);
assert.match((await ask(builder, { t: 'skill', id: 6, name: 'research-sources' })).error, /No skill called/);
assert.match((await ask(scout, { t: 'skill', id: 7, name: 'old-way' })).error, /No skill called/, 'disabled for everyone');
assert.match((await ask(builder, { t: 'skill', id: 8, name: 'tidy-desktop' })).value, /Sort the desktop/);
// Disabling a connection mid-run closes the door at once.
await caps.disable('connection:notes'); rows[1].enabled = false;
assert.match((await ask(builder, { t: 'mcp', id: 9, op: 'call', server: 'notes', tool: 'x', args: {} })).error, /not available/);

// The agent's own text lists its skills.
assert.match(agentSystem('maker', { dir: '/x', userName: 'Inbal', skills: [{ slug: 'tidy-desktop', description: 'Sort the desktop.' }] }), /use_skill[^]*tidy-desktop: Sort the desktop\./);
assert.ok(!/use_skill/.test(agentSystem('maker', { dir: '/x' })));

// A plain agent (not from the crew) sees every enabled skill.
await mgr.start({ type: 'maker', title: 'Plain', brief: 'Do.' });
assert.deepEqual(children[2].sent[0].agent.skills.map((s) => s.slug).sort(), ['research-sources', 'tidy-desktop']);

// install_skill / forget_skill (tools.mjs) record into capabilities.json through the hooks.
const { createTools } = await import('../tools.mjs');
const sk = (name) => ({ slug: K.slugOf(name), name, description: `Use for ${name}.`, text: `---\nname: "${name}"\ndescription: "Use for ${name}."\n---\n\n1. Go.\n`, files: [], skipped: 0, from: 'github.com/a/b' });
const { tools } = createTools({
  allowActions: () => true, ui: () => {}, ask: async () => 'yes', isYes: (v) => v === 'yes', openUrl: () => {}, onCommitments: () => {}, showList: () => {}, fmtWhen: String, commitmentsText: () => '', userName: 'Inbal',
  skills: { fetch: async () => ({ skills: [sk('Fresh skill')] }), installed: (list) => caps.recordInstalled(list.map((k) => ({ slug: k.slug, source: k.from }))), removed: (slug) => caps.recordRemoved(`skill:${slug}`), changed: () => {} },
});
const byName = (n) => tools.find((t) => t.name === n);
const asked = [];
await byName('install_skill').execute({ source: 'a/b' }, {});
await flushWrites();
let j = JSON.parse(fs.readFileSync(path.join(TMP, 'caps.json'), 'utf8'));
assert.equal(j.skills['fresh-skill'].enabled, true); assert.equal(j.skills['fresh-skill'].source, 'github.com/a/b'); assert.ok(j.skills['fresh-skill'].installedAt);
await byName('forget_skill').execute({ name: 'fresh-skill' }, {});
await flushWrites();
j = JSON.parse(fs.readFileSync(path.join(TMP, 'caps.json'), 'utf8'));
assert.ok(!j.skills['fresh-skill'], 'removal drops the record'); void asked;


// I-1 / I-2 through the real connection tools: a missing or disabled connection makes Jarvis name it; add/remove keep the record.
{
  const { createMcpTools } = await import('../mcp.mjs');
  const { z } = await import('zod');
  const seen = [];
  const m2 = {
    has: (n) => n === 'mail', status: () => [{ name: 'mail', enabled: true }],
    tools: async (s) => { if (s !== 'mail') throw new Error(`No connection called ${s}.`); return []; },
    tool: async (s) => { if (s !== 'mail') throw new Error(`No connection called ${s}.`); return { annotations: null, execute: async () => 'ok' }; },
    probe: async () => ({ ok: true }), add: async () => ({ ok: true, tools: [] }), remove: async () => true, importable: () => ({}),
  };
  const tools2 = createMcpTools({ mcp: m2, ask: async () => 'yes', isYes: (v) => v === 'yes', userName: 'Inbal', checkCall: () => ({ level: 'safe' }), allowActions: () => true,
    onMissing: (server) => caps.recommend(`${server}`).say, onAdded: (n, e) => caps.recordInstalled([{ kind: 'connection', name: n, fingerprint: JSON.stringify(e).length }]), onRemoved: (n) => caps.recordRemoved(`connection:${n}`) });
  const use = tools2.find((t) => t.name === 'use_connection');
  await assert.rejects(use.execute({ server: 'calendar', tool: 'list_events' }, {}), /No connection called calendar\..*I cannot do that yet, Inbal\. I would need a Google Calendar connection/);
  assert.equal(await use.execute({ server: 'mail', tool: 'x' }, {}), 'ok', 'a working connection is untouched');
  const ct = tools2.find((t) => t.name === 'connection_tools');
  await assert.rejects(ct.execute({ server: 'calendar' }, {}), /Google Calendar/);
  await caps.recordInstalled([{ kind: 'connection', name: 'docs', fingerprint: 'x' }]);
  await caps.disable('mail'); rows[0].enabled = false; // switched off but still saved
  m2.status = () => [{ name: 'mail', enabled: false }];
  m2.tool = async () => { throw new Error('mail is not connected.'); };
  await assert.rejects(use.execute({ server: 'mail', tool: 'x' }, {}), /switched off/);
  // add_connection / remove_connection write to the record
  await tools2.find((t) => t.name === 'add_connection').execute({ name: 'linear', url: 'https://mcp.linear.app/mcp' }, {});
  await flushWrites();
  assert.equal(caps.record.connections.linear.enabled, true);
  assert.ok(!/mcp\.linear\.app/.test(JSON.stringify(caps.record)));
  m2.has = () => true;
  await tools2.find((t) => t.name === 'remove_connection').execute({ name: 'linear' }, {});
  assert.ok(!caps.record.connections.linear, 'removal drops the record');
}
// use_skill's "no such skill" says what is missing.
{
  const { tools: t3 } = createTools({
    allowActions: () => true, ui: () => {}, ask: async () => 'yes', openUrl: () => {}, onCommitments: () => {}, showList: () => {}, fmtWhen: String, commitmentsText: () => '', userName: 'Inbal',
    skills: { missing: (n) => caps.recommend(n).say, used: () => {}, changed: () => {} },
  });
  await assert.rejects(t3.find((t) => t.name === 'use_skill').execute({ name: 'old-way' }, {}), /No skill called "old-way"[^]*switched off/);
}

// Not tied to one global instance: bind:false builds a view without touching the gate others use.
const other = createCapabilities({ file: path.join(TMP, 'other.json'), mcp, bind: false });
assert.equal(K.readSkill('old-way'), null, 'the first instance still gates');
assert.equal(other.allowed('old-way', null), true);
console.log('capabilities agents tests: passed');
