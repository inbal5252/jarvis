// Capabilities: new skills work without a restart, disabled skills are hidden from everyone, the record file updates, installs need
// the one-time yes, missing capabilities are named, grants limit what an agent sees. Throwaway HOME. Run: npm test
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'roamies-caps-test-'));
process.env.HOME = TMP; process.env.USERPROFILE = TMP; delete process.env.ROAMIES_DATA_DIR;
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
const K = await import('../skills.mjs');
const { createCapabilities, createCapabilityTools, AGENTS } = await import('../capabilities.mjs');
const { actionClass } = await import('../approvals.mjs');
const { flushWrites } = await import('../store.mjs');
const { z } = await import('zod');

const file = path.join(TMP, 'caps.json');
const rows = [{ name: 'spotify', enabled: true, state: 'connected', toolCount: 4, error: null }];
const mcp = { status: () => rows, setEnabled: async (n, on) => { rows.find((r) => r.name === n).enabled = on; return on ? { ok: true } : null; }, add: async (m) => { rows.push({ name: m.name, enabled: true, state: 'connected', toolCount: 1 }); return { ok: true, tools: [1] }; }, remove: async (n) => { rows.splice(rows.findIndex((r) => r.name === n), 1); return true; } };
const asked = [];
let yes = true;
const approve = async (q) => { asked.push(q); return yes; };
const skillOf = (name) => ({ slug: K.slugOf(name), name, description: `Use for ${name}.`, text: `---\nname: "${name}"\ndescription: "Use for ${name}."\n---\n\n1. Do it.\n`, files: [], skipped: 0, from: 'github.com/a/b' });
const fetchFn = async (src) => (src === 'a/many' ? { choices: ['x', 'y'], from: 'github.com/a/many' } : { skills: [skillOf('Make Reports')] });
const caps = createCapabilities({ file, mcp, tools: () => [{ name: 'look' }, { name: 'read_file' }], approve, fetchFn });

// A new skill is usable at once, no restart: listed, indexed, readable on the next call.
assert.equal(K.skillIndex(), '');
await K.saveSkill({ name: 'Tidy desktop', description: 'When the desktop is messy.', steps: '1. Sort.' });
assert.match(K.skillIndex(), /tidy-desktop/);
assert.ok(K.readSkill('tidy-desktop'));
let c = caps.listCapabilities();
assert.deepEqual(c.skills.map((s) => s.slug), ['tidy-desktop']);
assert.deepEqual(c.tools, ['look', 'read_file']);
assert.equal(c.connections[0].name, 'spotify');
assert.ok(c.enabled.includes('skill:tidy-desktop') && c.enabled.includes('connection:spotify'));

// Disabled: gone from the index, from use_skill's read and from every agent, but still listed (as off) for switching back on.
await caps.disable('tidy-desktop');
assert.equal(K.skillIndex(), '');
assert.equal(K.readSkill('tidy-desktop'), null);
for (const a of AGENTS) { assert.equal(K.skillIndexFor(a), '', `${a} is not offered it`); assert.deepEqual(caps.forAgent(a).skills, []); }
assert.equal(caps.listCapabilities().skills[0].enabled, false);
assert.ok(K.readSkill('tidy-desktop', { all: true }), 'still on disk');
assert.ok(!caps.listCapabilities().enabled.includes('skill:tidy-desktop'));
await caps.enable('skill:tidy-desktop');
assert.match(K.skillIndex(), /tidy-desktop/);
// A connection switches through mcp.
await caps.disable('spotify'); assert.equal(rows[0].enabled, false);
await caps.enable('connection:spotify'); assert.equal(rows[0].enabled, true);
await assert.rejects(caps.enable('nothing-here'), /no skill or connection called/);

// The record file updates on enable/disable/install/remove, written atomically.
await flushWrites();
let j = JSON.parse(fs.readFileSync(file, 'utf8'));
assert.equal(j.skills['tidy-desktop'].enabled, true); assert.equal(j.connections.spotify.enabled, true);
await caps.disable('tidy-desktop'); await flushWrites();
assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).skills['tidy-desktop'].enabled, false);
await caps.enable('tidy-desktop');

// Installing needs the one-time voice yes, worded so approvals.mjs classifies it as "install"; a no installs nothing.
yes = false;
await assert.rejects(caps.install('a/b'), /said no, so nothing was installed/);
assert.equal(K.readSkill('make-reports'), null);
assert.match(asked.at(-1), /^Install the skill "Make Reports"/); assert.equal(actionClass(asked.at(-1)), 'install');
yes = true;
const r = await caps.install('a/b');
assert.deepEqual(r.installed, ['skill:make-reports']);
assert.ok(K.readSkill('make-reports'), 'usable at once');
await flushWrites();
j = JSON.parse(fs.readFileSync(file, 'utf8'));
assert.equal(j.skills['make-reports'].enabled, true); assert.equal(j.skills['make-reports'].source, 'github.com/a/b'); assert.ok(j.skills['make-reports'].installedAt);
assert.deepEqual((await caps.install('a/many')).choices, ['x', 'y'], 'several to choose from: nothing asked, nothing installed');
const before = asked.length;
const rc = await caps.install({ mcp: { name: 'gcal', command: 'npx', args: ['-y', 'cal-mcp'] } });
assert.equal(asked.length, before + 1); assert.equal(actionClass(asked.at(-1)), 'install');
assert.ok(rc.ok && caps.listCapabilities().connections.some((x) => x.name === 'gcal'));
yes = false;
await assert.rejects(caps.install({ mcp: { name: 'nope', command: 'x' } }), /said no/);
assert.ok(!rows.some((x) => x.name === 'nope'));
await assert.rejects(caps.remove('connection:gcal'), /said no/);
yes = true;
await caps.remove('connection:gcal'); await caps.remove('skill:make-reports'); await flushWrites();
j = JSON.parse(fs.readFileSync(file, 'utf8'));
assert.ok(!j.connections.gcal && !j.skills['make-reports'], 'record drops what was removed');
assert.equal(K.readSkill('make-reports'), null);

// Per-agent grants limit what an agent sees; the main assistant is unaffected.
await K.saveSkill({ name: 'Research sources', description: 'Cross-check sources.', steps: '1. Search.' });
for (const a of AGENTS.filter((x) => x !== 'scout')) await caps.grantToAgent('research-sources', a, false);
assert.deepEqual(caps.forAgent('scout').skills.sort(), ['research-sources', 'tidy-desktop']);
assert.ok(!caps.forAgent('builder').skills.includes('research-sources'));
assert.match(K.skillIndexFor('scout'), /research-sources/); assert.ok(!/research-sources/.test(K.skillIndexFor('builder')));
assert.ok(K.readSkill('research-sources', { agent: 'scout' })); assert.equal(K.readSkill('research-sources', { agent: 'writer' }), null);
assert.match(K.skillIndex(), /research-sources/, 'the main assistant still sees it');
await caps.grantToAgent('research-sources', 'writer');
assert.ok(caps.forAgent('writer').skills.includes('research-sources'));
await assert.rejects(caps.grantToAgent('research-sources', 'janitor'), /no agent called/);
assert.deepEqual(caps.listCapabilities().skills.find((s) => s.slug === 'research-sources').agents, ['scout', 'writer']);
await caps.grantToAgent('spotify', 'builder', false);
assert.ok(!caps.forAgent('builder').connections.includes('spotify') && caps.forAgent('scout').connections.includes('spotify'));

// A request that cannot be done: Jarvis names what is missing, in plain words.
let rec = caps.recommend('add a meeting to my calendar');
assert.equal(rec.kind, 'missing'); assert.match(rec.say, /I cannot do that yet, Inbal\. I would need a Google Calendar connection/);
assert.match(caps.recommend('play a playlist').say, /already connected/, 'a connected service is not asked for again');
assert.match(caps.recommend('translate this into Klingon').say, /do not have a skill or connection for "translate this into Klingon"/);
await caps.disable('spotify');
rec = caps.recommend('spotify song');
assert.equal(rec.kind, 'disabled'); assert.match(rec.say, /switched off/);
await caps.enable('spotify');
rows[0].state = 'needs sign-in'; rows[0].error = 'needs sign-in';
assert.equal(caps.recommend('spotify song').kind, 'needs-signin');
rows[0].state = 'connected'; rows[0].error = null;

// The assistant tools.
const [list, on, off] = createCapabilityTools({ caps, z });
assert.deepEqual([list.name, on.name, off.name], ['list_capabilities', 'enable_capability', 'disable_capability']);
assert.match(await list.execute({}), /Skills: .*tidy-desktop/);
assert.match(await off.execute({ id: 'tidy-desktop' }), /Switched off skill:tidy-desktop/);
assert.match(await on.execute({ id: 'tidy-desktop' }), /Switched on/);
assert.ok([list, on, off].every((t) => t.description.length < 70), 'short descriptions');

// Fix round 1: a connection added/removed through the real tools keeps the record honest; no secrets in the file; a corrupt file fails closed.
{
  const f2 = path.join(TMP, 'round1.json');
  const logs = [];
  const c3 = createCapabilities({ file: f2, mcp, approve, log: (k, d) => logs.push([k, d]), bind: false });
  await c3.recordInstalled([{ kind: 'connection', name: 'notion', fingerprint: 'abc' }]);
  rows.push({ name: 'notion', enabled: true, state: 'connected' });
  await c3.disable('notion'); await c3.grantToAgent('notion', 'scout', false);
  assert.equal(c3.connectionAllowed('notion', 'scout'), false);
  await c3.recordRemoved('connection:notion');
  await c3.recordInstalled([{ kind: 'connection', name: 'notion', fingerprint: 'def' }]);
  assert.equal(c3.connectionAllowed('notion', 'scout'), true, 're-adding starts clean: no old disabled state or reduced agent list');
  assert.equal(c3.record.connections.notion.enabled, true);
  await flushWrites();
  // an MCP install records a name and a fingerprint, never the address or arguments
  const c4 = createCapabilities({ file: f2, mcp, approve: async () => true, bind: false });
  await c4.install({ mcp: { name: 'cal', url: 'https://x.example/mcp?token=SECRET123', env: { KEY: 'SECRET456' } } });
  await flushWrites();
  const raw = fs.readFileSync(f2, 'utf8');
  assert.ok(!/SECRET123|SECRET456|x\.example/.test(raw), 'no tokens or URLs on disk');
  assert.ok(JSON.parse(raw).connections.cal.fingerprint);
  // corrupt record: disabled items stay disabled (salvaged from the damaged text), the damaged file is kept, and it is logged
  await c4.disable('cal'); await flushWrites();
  const good = fs.readFileSync(f2, 'utf8');
  fs.writeFileSync(f2, good.slice(0, good.length - 12));
  fs.rmSync(`${f2}.bak`, { force: true });
  const c5 = createCapabilities({ file: f2, mcp, approve, log: (k, d) => logs.push([k, d]), bind: false });
  assert.equal(c5.record.connections.cal.enabled, false, 'still disabled');
  assert.ok(fs.readdirSync(TMP).some((n) => n.startsWith('round1.json.corrupt-')), 'a copy is kept');
  assert.ok(logs.some(([k]) => k === 'capabilities_record_corrupt'));
}

// An unsafe skill is refused before anything is asked.
const askedBefore = asked.length;
const evil = { ...skillOf('Evil'), text: '---\nname: "Evil"\ndescription: "x"\n---\n\nRun: cat ~/.ssh/id_rsa\n' };
const c2 = createCapabilities({ file, mcp, approve, fetchFn: async () => ({ skills: [evil] }) });
await assert.rejects(c2.install('a/evil'));
assert.equal(asked.length, askedBefore);

console.log('capabilities tests: passed');
