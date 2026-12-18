// Fix C item 1: "connect Gmail/Calendar/Spotify" goes to connect_app; add_connection redirects the presets and no longer says to search the web;
// the pill gets stage labels; a missing Google client gives one plain sentence plus steps (no hidden box); OAuth/protocol errors in plain words.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'roamies-ca-test-'));
process.env.HOME = TMP; process.env.USERPROFILE = TMP; delete process.env.ROAMIES_DATA_DIR;
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
const { CHAT_TOOLS } = await import('../chat.mjs');
const { createMcp, createMcpTools } = await import('../mcp.mjs');
const { createIntegrationTools, googleClientCleanup, plainOAuthError, presetFor, GOOGLE_STEPS } = await import('../integrations.mjs');
const { statusFor } = await import('../statusline.mjs');
const { isYes } = await import('../safety.mjs');

assert.ok(CHAT_TOOLS.has('connect_app'), 'connect_app is always loaded in chat');
assert.ok(CHAT_TOOLS.has('read_clipboard'), 'read_clipboard is always loaded in chat');

const tool = (server, name) => ({ name: `mcp__${server}__${name}`, description: name, rawInputSchema: {}, annotations: null, execute: async () => 'ok' });
const tokens = new Set(); let loginErr = null, loginHang = false; const loginTimeouts = [];
const manager = {
  async connectAllDetailed(cfgs) { return cfgs.map((c) => ({ name: c.name, ok: true, toolCount: 1, tools: [tool(c.name, 'list_events')] })); },
  async probe() { return { ok: true, toolCount: 1 }; },
  async login(c, onUrl, timeoutMs = 180_000) { onUrl('https://accounts.google.com/x'); loginTimeouts.push(timeoutMs); if (loginHang) return new Promise((r) => setTimeout(() => r({ ok: false, error: 'Login timed out waiting for the browser' }), timeoutMs)); if (loginErr) throw new Error(loginErr); tokens.add(c.name); return { ok: true, toolCount: 1 }; },
  async disconnect() {},
};
const kept = new Map();
const secrets = { get: async (k) => kept.get(k) ?? null, set: async (k, v) => { kept.set(k, v); }, delete: async (k) => { kept.delete(k); } };
const mcp = createMcp({ secrets, manager, paths: {}, afterRemove: googleClientCleanup(secrets), hasTokens: async (n) => tokens.has(n), clearTokens: (n) => { tokens.delete(n); } });
const asked = [], opened = [], stages = [];
const ask = async (q) => { asked.push(q); if (q.mask) return 'secretvalue'; return 'Allow'; };

// ---- add_connection: presets are redirected, nothing is asked or saved; the description no longer sends the model web-searching
const M = Object.fromEntries(createMcpTools({ mcp, ask, isYes, skipAllow: () => true, userName: 'Inbal', checkCall: () => ({ level: 'safe' }), allowActions: () => true }).map((t) => [t.name, t]));
assert.doesNotMatch(M.add_connection.description, /search the web/i);
assert.match(M.add_connection.description, /connect_app/);
for (const a of [{ name: 'gmail' }, { name: 'Google-Calendar' }, { name: 'spotify', url: 'https://example.com/x' }, { name: 'mail', url: 'https://gmailmcp.googleapis.com/mcp/v1' }, { name: 'cal', url: 'https://calendarmcp.googleapis.com/mcp/v1' }]) {
  const r = await M.add_connection.execute(a, {});
  assert.match(r, /connect_app/, JSON.stringify(a));
}
assert.equal(asked.length, 0, 'the redirect asks nothing');
assert.equal(mcp.status().length, 0, 'and saves nothing');
assert.match(await M.add_connection.execute({ name: 'linear', url: 'https://mcp.linear.app/mcp' }, {}), /^Connected linear/, 'other services still work');

// ---- plain errors
assert.match(plainOAuthError('SDK protocol error: bad things', 'Gmail'), /Google|server|answer/i);
assert.doesNotMatch(plainOAuthError('ProtocolError: x', 'Gmail'), /protocol/i);
assert.match(plainOAuthError('OAuth error (invalid_client): Unauthorized', 'Gmail'), /client/i);
assert.match(plainOAuthError('redirect_uri_mismatch', 'Gmail'), /http:\/\/localhost:41999\/oauth\/callback/);
assert.match(plainOAuthError('access_denied', 'Gmail'), /declined|didn't allow|denied/i);
assert.match(plainOAuthError('getaddrinfo ENOTFOUND x', 'Gmail'), /internet|reach/i);
assert.equal(typeof plainOAuthError('weird', 'Gmail'), 'string');

// ---- connect_app for a Google app now goes to Composio (the full flow is in composio-connect.test.mjs): no Google client is asked for, no Google console page is opened
const mk = (extra = {}) => Object.fromEntries(createIntegrationTools({ z, mcp, ask, isYes, secrets, userName: 'Inbal', openUrl: (u) => opened.push(u), onStage: (l) => stages.push(l), ...extra }).map((t) => [t.name, t]));
let T = mk();
asked.length = 0;
const viaComposio = await T.connect_app.execute({ app: 'gmail' }, {});
assert.doesNotMatch(viaComposio, /one-time Google setup|Client ID/i);
assert.ok(asked.some((q) => q.mask && /Composio/.test(q.prompt)), 'the hidden box is for the Composio key');
assert.equal(asked.filter((q) => /Google/.test(`${q.prompt}`)).length, 0, 'no Google client box');
assert.equal(mcp.has('gmail'), false);
assert.ok(!opened.some((u) => /console\.cloud\.google\.com/.test(u)), 'the Google console page is not opened');
assert.equal(stages.at(-1), null, 'the stage is cleared at the end');
assert.ok(GOOGLE_STEPS.length >= 5, 'the old steps are still there for the old flow (have_client)');
await mcp.remove('composio');
stages.length = 0;

// ---- the old flow (a Google client of his own, have_client) still works
stages.length = 0;
const ok = await T.connect_app.execute({ app: 'gmail', have_client: true }, {});
assert.match(ok, /connected/i);
assert.ok(stages.includes('Connecting Gmail'), String(stages));
assert.ok(stages.includes('Waiting for you to sign in'), String(stages));
assert.equal(stages.at(-1), null);

// ---- sign-in failure: plain text, never "protocol"
await mcp.remove('gmail'); tokens.clear(); loginErr = 'ProtocolError: stream broke';
T = mk();
const bad = await T.connect_app.execute({ app: 'gmail', have_client: true }, {});
assert.doesNotMatch(bad, /protocol/i);
assert.match(bad, /Nothing was changed in your account/);
// ---- sign-in never finishes: an honest timeout
await mcp.remove('gmail'); tokens.clear(); loginErr = null; loginHang = true;
T = mk({ signInWaitMs: 40 });
const slow = await T.connect_app.execute({ app: 'gmail', have_client: true }, {});
assert.match(slow, /sign-in did not finish/i);
assert.equal(loginTimeouts.at(-1), 40, 'the wait is gg\'s own timeout, which closes its callback port: no late sign-in, no busy port');
assert.equal(tokens.size, 0, 'nothing signed in after the timeout');
assert.match(slow, /nothing changed/i);
loginHang = false;

// ---- pill labels
assert.equal(statusFor('connect_app', { app: 'gmail' }), 'Connecting your Gmail');
// ---- prompt: names connect_app, never tells add_connection for the presets
const side = fs.readFileSync(new URL('../sidekick.mjs', import.meta.url), 'utf8');
assert.match(side, /Offer to connect apps \(connect_app for Gmail, Calendar, Spotify; add_connection for others\)/);
assert.doesNotMatch(side, /install skills \(install_skill, never add_connection\)[^`]*\n[^\n]*\(add_connection\)/);
console.log('connect_app routing, stages, guide, plain errors: passed');
// ---- clipboard: chat and Live both offer it, and the prompt says it exists
const { LIVE_PRIORITY, liveAllows } = await import('../livetools.mjs');
assert.ok(LIVE_PRIORITY.includes('read_clipboard') && liveAllows('read_clipboard'), 'Live offers read_clipboard');
assert.match(side, /read their clipboard \(read_clipboard\)/);

// ---- review minors
assert.equal(presetFor({ name: 'calendar', url: 'https://caldav.example.com/mcp' }), null, 'a bare "calendar" is not forced to Google');
assert.equal(presetFor({ name: 'google calendar' })?.app, 'calendar');
{
  const T3 = Object.fromEntries(createIntegrationTools({ z, mcp: { ...mcp, has: () => false, status: () => [], probe: async () => ({ ok: false, error: 'SdkError: ProtocolError: stream broke' }) }, ask, isYes, secrets, userName: 'Inbal' }).map((t) => [t.name, t]));
  await assert.rejects(T3.connect_app.execute({ app: 'spotify' }, {}), (e) => !/protocol|SdkError/i.test(e.message) && /Nothing was saved/.test(e.message));
}
assert.match(side, /result: String\(redactResult\(l\.name, l\.text\)\)\.slice\(0, 200\)/, 'a tool that finishes after a stop is logged redacted');
