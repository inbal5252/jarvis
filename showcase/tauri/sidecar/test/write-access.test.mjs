// write_access: connect_app through Composio, with a stubbed MCP server: the key goes through the masked box to the secret store, the sign-in link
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


// ---- write_access: list active apps, one yes, re-sign-in each one at a time with reinitiate_all, honest wording
const state = (tk, st, u) => ({ toolkit: tk, status: st, ...(u ? { redirect_url: u } : {}) });
let T = mk();
manage = async (a) => {
  if (a.reinitiate_all) { const tk = a.toolkits[0]; return JSON.stringify({ successful: true, data: { results: { [tk]: state(tk, 'initiated', `https://connect.composio.dev/link/${tk}`) } } }); }
  return JSON.stringify({ successful: true, data: { results: { gmail: state('gmail', 'ACTIVE'), googlecalendar: state('googlecalendar', 'ACTIVE'), googledrive: state('googledrive', 'initiated', 'https://connect.composio.dev/x') } } });
};
wait = async (a) => activeFor(a.toolkits[0]);
await T.connect_app.execute({ app: 'gmail' }, {}); // sets Composio up
asked.length = 0; opened.length = 0; seen.length = 0;
const r = await T.connect_app.execute({ write_access: true }, {});
const manages = seen.filter((s) => s[0] === 'COMPOSIO_MANAGE_CONNECTIONS').map((s) => s[1]);
assert.equal(manages.filter((a) => a.reinitiate_all).length, 2, 'only the two active apps are re-signed in');
assert.deepEqual(manages.filter((a) => a.reinitiate_all).map((a) => a.toolkits), [['gmail'], ['googlecalendar']], 'one at a time, active ones only');
assert.deepEqual(opened, ['https://connect.composio.dev/link/gmail', 'https://connect.composio.dev/link/googlecalendar']);
assert.equal(asked.filter((q) => /write access/i.test(q.placeholder ?? '')).length, 1, 'one approval for all');
assert.match(r, /not verified/i); assert.ok(!/has write access|now has/i.test(r), 'never claims it');
noKeyAnywhere('write access');
// declined: nothing replaced
seen.length = 0; opened.length = 0;
const ask0 = ask; T = mk({ ask: async (q) => (/write access/i.test(q.placeholder ?? '') ? "Don't allow" : ask0(q)) });
assert.match(await T.connect_app.execute({ write_access: true }, {}), /changed nothing/);
assert.equal(opened.length, 0);
assert.ok(!seen.some((s) => s[1]?.reinitiate_all));
console.log('ok');
