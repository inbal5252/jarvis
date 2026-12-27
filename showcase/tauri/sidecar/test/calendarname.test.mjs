import test from 'node:test'; import assert from 'node:assert/strict';
import { createMcpTools } from '../mcp.mjs';

test('a made-up "list calendar events" name runs the real listing', async () => {
  const ran = [];
  const mcp = { has: () => true, status: () => [], tool: async (_s, name) => ({ name, annotations: { readOnlyHint: true }, execute: async (a) => { ran.push({ name, a }); return '{"successful":true}'; } }) };
  const use = createMcpTools({ mcp, userName: 'Alex', ask: async () => 'Allow', isYes: () => true, allowActions: () => true, checkCall: () => ({ level: 'safe' }) }).find((t) => t.name === 'use_connection');
  await use.execute({ server: 'composio', tool: 'google_calendar_list_events', args: '{"time_min":"2026-12-26T00:00:00Z"}' }, {});
  assert.equal(ran[0].name, 'COMPOSIO_MULTI_EXECUTE_TOOL');
  assert.equal(ran[0].a.tools[0].tool_slug, 'GOOGLECALENDAR_EVENTS_LIST');
  assert.equal(ran[0].a.tools[0].arguments.timeMin, '2026-12-26T00:00:00Z');
});
