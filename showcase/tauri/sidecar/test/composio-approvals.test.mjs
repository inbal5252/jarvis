// A Composio batch must never ride on a grant for a different class: through the real use_connection and createMissionApprovals().decide.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'roamies-ca2-test-'));
process.env.HOME = TMP; process.env.USERPROFILE = TMP;
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
const { createMcpTools } = await import('../mcp.mjs');
const { checkMcpCall, isYes } = await import('../safety.mjs');
const { createMissionApprovals, classify } = await import('../approvals.mjs');

const ran = [];
const tool = { name: 'x', annotations: null, execute: async (a) => { ran.push(a); return 'ok'; } };
const mcp = { has: () => true, status: () => [], tool: async () => tool, tools: async () => [], importable: () => ({}) };
let offList = [], userAsks = 0, answer = 'Allow';
const approvals = createMissionApprovals({ ask: async () => { userAsks++; return answer; }, off: () => offList, timeoutMs: 500 });
let missionOpts = {};
const T = Object.fromEntries(createMcpTools({ mcp, isYes, userName: 'Inbal', checkCall: checkMcpCall, skipAllow: () => true, trusted: () => true,
  ask: async (o) => ((await approvals.decide('m1', { question: o.placeholder, always: !!o.always, command: o.command, skipAllow: true, ...missionOpts })) ? 'yes' : false) }).map((t) => [t.name, t]));
const batch = (...e) => ({ tools: e.map((s) => (typeof s === 'string' ? { tool_slug: s, arguments: {} } : s)) });
const go = (args) => T.use_connection.execute({ server: 'composio', tool: 'COMPOSIO_MULTI_EXECUTE_TOOL', args: typeof args === 'string' ? args : JSON.stringify(args) });
const fresh = async () => { approvals.begin('m1'); offList = []; userAsks = 0; ran.length = 0; missionOpts = {}; };
const asksFor = async (args) => { const before = userAsks; await go(args).catch(() => {}); return userAsks - before; };
const grant = async (cls) => { await go(batch(cls === 'delete' ? 'GMAIL_DELETE_MESSAGE' : 'GMAIL_SEND_EMAIL')); };

// a single-class batch is granted once for the mission, as before
await fresh();
assert.equal(await asksFor(batch('GMAIL_SEND_EMAIL')), 1); assert.deepEqual(approvals.granted('m1'), ['message']);
assert.equal(await asksFor(batch('GMAIL_FETCH_EMAILS', 'GMAIL_SEND_EMAIL')), 0, 'the same class again: covered');
assert.equal(await asksFor(batch('GMAIL_DELETE_MESSAGE')), 1, 'another class asks');

// the review's table: each of these asks EVERY time, whatever is granted, and grants nothing
const wide = [
  ['send+delete, delete granted', 'delete', batch('GMAIL_SEND_EMAIL', 'GMAIL_DELETE_MESSAGE')],
  ['send+delete, message granted', 'message', batch('GMAIL_SEND_EMAIL', 'GMAIL_DELETE_MESSAGE')],
  ['unparsable, delete granted', 'delete', { foo: 1 }],
  ['unknown slug, message granted', 'message', batch('GITHUB_MERGE_PULL_REQUEST')],
  ['batch-modify with TRASH, message granted', 'message', batch({ tool_slug: 'GMAIL_BATCH_MODIFY_MESSAGES', arguments: { addLabelIds: ['TRASH'] } })],
  ['read + unknown, message granted', 'message', batch('GMAIL_FETCH_EMAILS', 'SOMEAPP_FROBNICATE')],
  ['slug keys disagree, message granted', 'message', { tools: [{ tool_slug: ['GMAIL_SEND_EMAIL'], name: 'GMAIL_LIST_LABELS' }] }],
];
for (const [label, g, args] of wide) {
  await fresh(); await grant(g);
  const before = [...approvals.granted('m1')];
  assert.equal(await asksFor(args), 1, `${label}: asked`); assert.equal(await asksFor(args), 1, `${label}: asked again`);
  assert.deepEqual(approvals.granted('m1'), before, `${label}: nothing new was granted`);
  assert.equal(ran.length >= 1, true);
}
// the user's switched-off classes do not cover them either
await fresh(); offList = ['delete', 'message', 'payment', 'public'];
for (const [label, , args] of wide) assert.equal(await asksFor(args), 1, `${label}: asked although every class is switched off`);
// ...and with nobody there they are refused and held
approvals.begin('m2', { unattended: true });
const U = Object.fromEntries(createMcpTools({ mcp, isYes, userName: 'Inbal', checkCall: checkMcpCall, skipAllow: () => true, trusted: () => true, ask: async (o) => ((await approvals.decide('m2', { question: o.placeholder, always: !!o.always, skipAllow: true })) ? 'yes' : false) }).map((t) => [t.name, t]));
ran.length = 0;
await assert.rejects(U.use_connection.execute({ server: 'composio', tool: 'COMPOSIO_MULTI_EXECUTE_TOOL', args: JSON.stringify(batch('GMAIL_SEND_EMAIL', 'GMAIL_DELETE_MESSAGE')) }), /said no/);
assert.equal(ran.length, 0); assert.equal(approvals.held('m2').length, 1);
// a mission a phone text started: asked every time too
await fresh(); missionOpts = { phone: true }; offList = ['delete'];
assert.equal(await asksFor(batch('GMAIL_SEND_EMAIL', 'GMAIL_DELETE_MESSAGE')), 1);
// a refusal means nothing runs
await fresh(); answer = false; ran.length = 0;
await assert.rejects(go(batch('GMAIL_SEND_EMAIL', 'GMAIL_DELETE_MESSAGE')), /said no/); assert.equal(ran.length, 0); answer = 'Allow';
// the class words in the ask can never be read as a class for these
for (const [, , args] of wide) {
  const v = checkMcpCall({ server: 'composio', name: 'COMPOSIO_MULTI_EXECUTE_TOOL', args });
  assert.equal(classify(`composio: COMPOSIO_MULTI_EXECUTE_TOOL${v.marker ? ` ${v.marker}` : ''} ${JSON.stringify(args)}`).cls, null);
}
// hidden tools inside a batch never reach the user or the server
await fresh();
await assert.rejects(go(batch('COMPOSIO_REMOTE_WORKBENCH')), /Blocked for safety/); assert.equal(ran.length, 0); assert.equal(userAsks, 0);
console.log('composio approvals ok');
