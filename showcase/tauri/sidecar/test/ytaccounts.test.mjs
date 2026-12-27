// YouTube on the Content screen: several Composio accounts (the first is used and remembered, another can be picked),
// Google's daily quota told apart from "not connected", and the real reason behind "1 out of 1 tools failed". Run: npm test
import assert from 'node:assert/strict';
import { composioAccounts, composioRead, accountsIn, quotaIn, readFailure } from '../composio.mjs';
import { readChannel, channelSay, quotaBack } from '../sources.mjs';
import { createDashboard } from '../dashboard.mjs';

const MANY = 'Multiple youtube accounts connected. Specify which to use via the \'account\' field:\n- "WhatIfProductions"\n- "channel-2"\n- "youtube_paled-moors"';
const QUOTA = '{"error":{"code":403,"message":"The request cannot be completed because you have exceeded your <a href=\\"/youtube/data/getting-started#quota\\">quota</a>.","errors":[{"reason":"quotaExceeded"}]}}';
assert.deepEqual(accountsIn(MANY), ['WhatIfProductions', 'channel-2', 'youtube_paled-moors']);
assert.ok(quotaIn(QUOTA)); assert.ok(!quotaIn(MANY));
assert.equal(readFailure({ successful: false, error: '1 out of 1 tools failed', data: { results: [{ error: MANY }] } }), MANY);

// A fake Composio: refuses without an account, answers per account, and one account is over its quota.
const calls = [];
let over = false;
const exec = async ({ tools: [t] }) => {
  calls.push(t.account ?? null);
  const fail = (e) => ({ content: [{ type: 'text', text: JSON.stringify({ successful: false, error: '1 out of 1 tools failed', data: { results: [{ error: e, tool_slug: t.tool_slug }] } }) }] });
  if (!t.account) return fail(MANY);
  if (over) return fail(QUOTA);
  const data = t.tool_slug === 'YOUTUBE_GET_CHANNEL_STATISTICS' ? { items: [{ snippet: { title: t.account === 'channel-2' ? 'Second' : 'WhatIfProductions' }, statistics: { subscriberCount: '10', viewCount: '100', videoCount: '2' } }] } : { items: [] };
  return { content: [{ type: 'text', text: JSON.stringify({ successful: true, data: { results: [{ response: { successful: true, data } }] } }) }] };
};
const mcp = { status: () => [{ name: 'composio', enabled: true, state: 'connected' }], tool: async () => ({ execute: exec }) };
let saved = 0; composioAccounts.onChange(() => { saved++; });

let ch = await readChannel(mcp);
assert.equal(ch.state, 'ok'); assert.equal(ch.value.name, 'WhatIfProductions'); assert.equal(ch.value.account, 'WhatIfProductions');
assert.deepEqual(ch.value.accounts, ['WhatIfProductions', 'channel-2', 'youtube_paled-moors']); assert.ok(saved >= 1, 'the choice is kept');
calls.length = 0; ch = await readChannel(mcp); assert.ok(calls.every((a) => a === 'WhatIfProductions'), 'next time it asks with the account straight away');
composioAccounts.set('youtube', 'channel-2'); ch = await readChannel(mcp); assert.equal(ch.value.name, 'Second');

// The same refusal thrown instead of answered (23 Dec), whole, with words after it, or cut short.
for (const cutTo of [1e9, null, 230]) {
  composioAccounts.set('youtube', null);
  const throwing = { ...mcp, tool: async () => ({ execute: async (a) => { const r = await exec(a), text = r.content[0].text; if (!/"successful":false/.test(text)) return r; throw new Error(cutTo == null ? `${text}\nThe call failed.` : text.slice(0, cutTo)); } }) };
  ch = await readChannel(throwing); assert.equal(ch.state, 'ok', String(cutTo)); assert.equal(ch.value.name, 'WhatIfProductions');
}
composioAccounts.set('youtube', 'channel-2');

// Quota: not "not connected", and said with the time it comes back.
over = true; ch = await readChannel(mcp); assert.equal(ch.state, 'quota');
assert.match(channelSay(ch), /used up today's allowance.*comes back at \d\d:\d\d.*connected; nothing to do/);
assert.match(quotaBack(Date.UTC(2026, 11, 22, 17, 0)), /^\d\d:00$/);
over = false;

// Plain reads still go without an account when Composio does not ask for one.
const one = { tool: async () => ({ execute: async ({ tools: [t] }) => { assert.equal(t.account, undefined); return { content: [{ type: 'text', text: '{"successful":true,"data":{"results":[{"response":{"data":{"ok":1}}}]}}' }] }; } }) };
assert.deepEqual(await composioRead(one, 'GMAIL_FETCH_EMAILS', {}), { ok: 1 });
// "Not connected" is asked again after a minute, not after half an hour (Composio came up a second after the panel opened).
let t = 1e12, up = false;
const dash = createDashboard({ events: async () => ({ state: 'none' }), mail: async () => ({ state: 'none' }), imports: { scan: async () => ({ problems: [] }) }, channel: async () => (up ? { state: 'ok', value: { name: 'C', subs: 1, views: 2, videos: 3, week: null, latest: [] } } : { state: 'none' }), now: () => t });
await dash.want('content'); assert.equal(dash.view('content').channel.state, 'not_connected');
up = true; t += 30_000; await dash.want('content'); assert.equal(dash.view('content').channel.state, 'not_connected', 'not before a minute');
t += 31_000; await dash.want('content'); assert.equal(dash.view('content').channel.state, 'ok');
console.log('ytaccounts ok');
