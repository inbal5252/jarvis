// connect_app through Composio, with a stubbed MCP server: the key goes through the masked box to the secret store, the sign-in link
// is opened (Composio's own addresses only), the wait is honest, and add_connection sends "composio" to connect_app.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'roamies-cc-test-'));
process.env.HOME = TMP; process.env.USERPROFILE = TMP; delete process.env.ROAMIES_DATA_DIR;
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
const { createMcp, createMcpTools, SECRET_MARK } = await import('../mcp.mjs');
const { createIntegrationTools } = await import('../integrations.mjs');
const { DIR, flushWrites } = await import('../store.mjs');
const { isYes } = await import('../safety.mjs');

const KEY = 'ck_test_NOT_A_REAL_KEY_987654';
const ALL = ['COMPOSIO_SEARCH_TOOLS', 'COMPOSIO_GET_TOOL_SCHEMAS', 'COMPOSIO_MULTI_EXECUTE_TOOL', 'COMPOSIO_MANAGE_CONNECTIONS', 'COMPOSIO_WAIT_FOR_CONNECTIONS', 'COMPOSIO_REMOTE_BASH_TOOL'];
const seen = []; let manage, wait, probeFail = null, waitHang = false; const logs = [];
const mkTool = (n) => ({ name: `mcp__composio__${n}`, description: n, rawInputSchema: {}, annotations: null, execute: async (a) => { seen.push([n, a]); return n === 'COMPOSIO_MANAGE_CONNECTIONS' ? manage(a) : n === 'COMPOSIO_WAIT_FOR_CONNECTIONS' ? wait(a) : 'ok'; } });
const manager = {
  async connectAllDetailed(cfgs) { return cfgs.map((c) => ({ name: c.name, ok: true, toolCount: ALL.length, tools: ALL.map(mkTool) })); },
  async probe(c) { seen.push(['probe', c.url, c.headers?.['x-consumer-api-key']]); return probeFail ? { ok: false, toolCount: 0, error: probeFail } : { ok: true, toolCount: ALL.length }; },
  async login() { throw new Error('composio has no OAuth login'); },
  async disconnect() {},
};
const kept = new Map();
const secrets = { get: async (k) => kept.get(k) ?? null, set: async (k, v) => { kept.set(k, v); }, delete: async (k) => { kept.delete(k); } };
const mcp = createMcp({ secrets, manager, paths: {}, log: (k, d) => logs.push([k, d]) });
const asked = [], opened = [], stages = [], added = [];
let giveKey = KEY;
const ask = async (q) => { asked.push(q); if (q.mask) return giveKey; return 'Allow'; };
const mk = (extra = {}) => Object.fromEntries(createIntegrationTools({ z, mcp, ask, isYes, secrets, userName: 'Inbal', openUrl: (u) => opened.push(u), onStage: (l) => stages.push(l), onAdded: (n, e) => added.push([n, e.url]), ...extra }).map((t) => [t.name, t]));
const link = (u) => JSON.stringify({ successful: true, data: { results: { gmail: { toolkit: 'gmail', status: 'initiated', redirect_url: u } }, summary: { initiated: 1, active: 0 } } });
const active = JSON.stringify({ successful: true, data: { results: { gmail: { toolkit: 'gmail', status: 'ACTIVE' } }, summary: { active: 1 } } });
const activeFor = (tk) => JSON.stringify({ successful: true, data: { results: { [tk]: { toolkit: tk, status: 'ACTIVE' } } } });
const noKeyAnywhere = (label) => { for (const [n, v] of [['asks', asked.map((a) => a.placeholder + a.prompt)], ['logs', logs], ['opened', opened], ['stages', stages]]) assert.ok(!JSON.stringify(v).includes(KEY), `${label}: the key is not in ${n}`); };

// ---- first connection: approval, masked key, probe, save, link opened, wait, honest result
let T = mk();
manage = async () => link('https://connect.composio.dev/link/lk_abc123'); wait = async (a) => activeFor(a.toolkits[0]);
const r1 = await T.connect_app.execute({ app: 'gmail' }, {});
assert.match(r1, /Gmail is connected/i);
assert.equal(asked.filter((q) => q.mask).length, 1, 'one hidden box, for the key');
assert.ok(asked.find((q) => q.mask).prompt.includes('Composio'), 'it says what the key is for');
assert.ok(asked.some((q) => /^Connect composio\?/.test(q.placeholder) && q.always), 'the install is approved first');
assert.deepEqual(opened, ['https://connect.composio.dev/link/lk_abc123']);
assert.ok(mcp.has('composio'));
await flushWrites();
const file = fs.readFileSync(path.join(DIR, 'mcp.json'), 'utf8');
assert.deepEqual(JSON.parse(file).mcpServers.composio, { url: 'https://connect.composio.dev/mcp', type: 'http', enabled: true, headers: { 'x-consumer-api-key': SECRET_MARK } });
assert.ok(!file.includes(KEY) && !r1.includes(KEY));
assert.equal(seen.find((s) => s[0] === 'probe')[2], KEY, 'probed with the key');
assert.deepEqual(seen.find((s) => s[0] === 'COMPOSIO_MANAGE_CONNECTIONS')[1].toolkits, ['gmail']);
assert.deepEqual(seen.find((s) => s[0] === 'COMPOSIO_WAIT_FOR_CONNECTIONS')[1].toolkits, ['gmail']);
assert.ok(stages.includes('Waiting for you to sign in') && stages.at(-1) === null, String(stages));
assert.deepEqual(added.at(-1), ['composio', 'https://connect.composio.dev/mcp']);
noKeyAnywhere('first run');

// ---- the other apps use the same key and the right toolkit names; no second key box
asked.length = 0; opened.length = 0; seen.length = 0;
manage = async (a) => link(`https://connect.composio.dev/link/${a.toolkits[0]}`); wait = async (a) => activeFor(a.toolkits[0]);
const r2 = await T.connect_app.execute({ app: 'calendar' }, {});
assert.match(r2, /Google Calendar is connected/i);
assert.deepEqual(seen.find((s) => s[0] === 'COMPOSIO_MANAGE_CONNECTIONS')[1].toolkits, ['googlecalendar']);
await T.connect_app.execute({ app: 'drive' }, {});
assert.deepEqual(seen.filter((s) => s[0] === 'COMPOSIO_MANAGE_CONNECTIONS').at(-1)[1].toolkits, ['googledrive']);
assert.equal(asked.length, 0, 'no more questions once Composio is saved');

// ---- already signed in: no link opened
opened.length = 0; manage = async () => active;
assert.match(await T.connect_app.execute({ app: 'gmail' }, {}), /already connected|is connected/i);
assert.equal(opened.length, 0);

// ---- a link to somewhere that is not Composio is never opened
for (const bad of ['https://evil.example.com/composio.dev', 'http://connect.composio.dev/x', 'https://composio.dev.evil.com/x', 'javascript:alert(1)']) {
  opened.length = 0; manage = async () => link(bad); wait = async () => '{"data":{"results":{"gmail":{"status":"initiated"}}}}';
  const r = await T.connect_app.execute({ app: 'gmail' }, {});
  assert.equal(opened.length, 0, bad); assert.match(r, /did not open|not open|didn.t give a sign-in link/i, bad); assert.doesNotMatch(r, /is connected/i);
}
// ---- the wait ends without ACTIVE: honest, nothing claimed
opened.length = 0; manage = async () => link('https://connect.composio.dev/link/x'); wait = async () => JSON.stringify({ data: { results: { gmail: { status: 'initiated' } } } });
let r = await T.connect_app.execute({ app: 'gmail' }, {});
assert.doesNotMatch(r, /is connected/i); assert.match(r, /couldn't confirm|could not confirm|did not finish/i);
T = mk({ signInWaitMs: 40 }); wait = () => new Promise(() => {});
r = await T.connect_app.execute({ app: 'gmail' }, {});
assert.match(r, /did not finish in time|couldn't confirm/i); assert.doesNotMatch(r, /is connected/i);
// ---- a slow sign-in: the model gets an honest "still connecting" at replyMs, not a long silence
T = mk({ signInWaitMs: 400, replyMs: 20 }); manage = async () => link('https://connect.composio.dev/link/x'); wait = () => new Promise((res) => setTimeout(() => res(JSON.stringify({ data: { results: { gmail: { status: 'ACTIVE' } } } })), 150));
{ const t0 = Date.now(); r = await T.connect_app.execute({ app: 'gmail' }, {}); assert.ok(Date.now() - t0 < 120, 'answered at the reply cap');
  assert.match(r, /Still connecting/); assert.match(r, /NOT connected yet/); assert.doesNotMatch(r, /is connected through/i); }
// ---- the tool fails (not signed in to Composio, say): plain text, no stack, no key
T = mk(); manage = async () => { throw new Error(`401 Unauthorized x-consumer-api-key ${KEY}`); };
r = await T.connect_app.execute({ app: 'gmail' }, {});
assert.ok(!r.includes(KEY), 'a failure text never carries the key'); assert.match(r, /Composio/);
noKeyAnywhere('after failures');

// ---- status only: says what is known, never claims a sign-in it did not see
manage = async () => active;
r = await T.connect_app.execute({ status_only: true }, {});
assert.match(r, /Composio/); assert.doesNotMatch(r, /Gmail[^\n]*signed in/i);

// ---- a fresh machine: no key given / probe fails → nothing is saved
await mcp.remove('composio'); assert.equal([...kept.values()].includes(KEY), false);
giveKey = '   '; T = mk(); asked.length = 0;
await assert.rejects(T.connect_app.execute({ app: 'gmail' }, {}), /didn't give|no key/i);
assert.equal(mcp.has('composio'), false);
giveKey = KEY; probeFail = `HTTP 401 Unauthorized for ${KEY}`;
await assert.rejects(T.connect_app.execute({ app: 'gmail' }, {}), (e) => /Nothing was saved/.test(e.message) && !e.message.includes(KEY));
assert.equal(mcp.has('composio'), false); assert.equal([...kept.values()].includes(KEY), false, 'a failed probe stores nothing');
probeFail = null;
// said no to the install
const ask2 = async (q) => (q.mask ? KEY : "Don't allow");
T = Object.fromEntries(createIntegrationTools({ z, mcp, ask: ask2, isYes, secrets, userName: 'Inbal', openUrl: () => {} }).map((t) => [t.name, t]));
await assert.rejects(T.connect_app.execute({ app: 'gmail' }, {}), /said no/); assert.equal(mcp.has('composio'), false);
// connections switched off
T = Object.fromEntries(createIntegrationTools({ z, mcp, ask, isYes, secrets, userName: 'Inbal', allowRemote: false }).map((t) => [t.name, t]));
await assert.rejects(T.connect_app.execute({ app: 'gmail' }, {}), /switched off/);

// ---- add_connection: "composio" (by name or address) goes to connect_app, nothing asked or saved
const M = Object.fromEntries(createMcpTools({ mcp, ask, isYes, skipAllow: () => true, userName: 'Inbal', checkCall: () => ({ level: 'safe' }), allowActions: () => true }).map((t) => [t.name, t]));
asked.length = 0;
for (const a of [{ name: 'composio' }, { name: 'my-composio', url: 'https://connect.composio.dev/mcp' }, { name: 'x', url: 'https://connect.composio.dev/mcp' }, { name: 'Composio Connect' }]) assert.match(await M.add_connection.execute(a, {}), /connect_app/, JSON.stringify(a));
assert.equal(asked.length, 0); assert.equal(mcp.has('composio'), false);
// ---- the tool says what it does now
const D = mk().connect_app.description;
assert.match(D, /Composio/); assert.match(D, /Drive/); assert.doesNotMatch(D, /Cloud client/i);
// ---- review minors: drive has no old flow (have_client must not crash), a Composio error in the reply is scrubbed, "the user's key"
{
  const T4 = Object.fromEntries(createIntegrationTools({ z, mcp: { ...mcp, status: () => [{ name: 'composio', enabled: true, state: 'error', error: `HTTP 401 bad ${KEY}` }] }, ask, isYes, secrets, userName: 'Inbal', openUrl: () => {} }).map((t) => [t.name, t]));
  const rr = await T4.connect_app.execute({ app: 'drive', have_client: true }, {});
  assert.match(rr, /Composio isn't working/); assert.ok(!rr.includes(KEY), 'row.error is scrubbed');
}
assert.doesNotMatch(D, /\bhis\b/); assert.match(D, /the user's key/);
console.log('composio connect ok');

// ---- Phase 3: the exact app, never another's; an unknown name connects nothing
{
  const before = seen.length;
  const T3 = mk();
  const none = await T3.connect_app.execute({ app: 'TikTok' }, {});
  assert.match(none, /no toolkit for it/); assert.equal(seen.length, before, 'nothing was called for an unknown app');
  manage = async () => link('https://connect.composio.dev/link/lk_yt'); wait = async (a) => activeFor(a.toolkits[0]);
  const yt = await T3.connect_app.execute({ app: 'YouTube' }, {});
  assert.match(yt, /YouTube is connected/);
  const asked3 = seen.slice(before).filter(([n]) => n === 'COMPOSIO_MANAGE_CONNECTIONS').map(([, a]) => a.toolkits[0]);
  assert.deepEqual(asked3, ['youtube']);
}
