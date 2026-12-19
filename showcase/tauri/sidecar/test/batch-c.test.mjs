import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'roamies-batchc-'));
process.env.HOME = TMP; process.env.USERPROFILE = TMP; delete process.env.ROAMIES_DATA_DIR;
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
const { calendarFinish, calendarPlan, pickSlugs, resetSlugCache, whenText, NO_SUCH_COMPOSIO_TOOL } = await import('../composio.mjs');
const { createMcpTools } = await import('../mcp.mjs');
const { checkMcpCall } = await import('../safety.mjs');
const { claimsCalendar, calendarCreated } = await import('../geminilive.mjs');

const SEARCH = JSON.stringify({ data: { results: [{ tools: [{ tool_slug: 'GOOGLECALENDAR_CREATE_EVENT' }, { tool_slug: 'GOOGLECALENDAR_EVENTS_GET' }, { tool_slug: 'GOOGLECALENDAR_CALENDARS_LIST' }] }] } });
const mkRun = (log, { createOk = true, seen = true } = {}) => async (name, a) => {
  log.push([name, a]);
  if (name === 'COMPOSIO_SEARCH_TOOLS') return SEARCH;
  const slug = a.tools[0].tool_slug;
  if (slug === 'GOOGLECALENDAR_CREATE_EVENT') return createOk ? JSON.stringify({ successful: true, data: { results: [{ tool_slug: slug, response: { successful: true, data: { response_data: { id: 'evt12345abc', summary: a.tools[0].arguments.summary } } } }] } }) : JSON.stringify({ successful: false, error: 'Invalid timezone' });
  return seen ? JSON.stringify({ successful: true, data: { results: [{ response: { successful: true, data: { id: 'evt12345abc', summary: 'Dentist' } } }] } }) : JSON.stringify({ successful: true, data: { results: [{ response: { data: {} } }] } });
};

test('slugs are found by search, once (cached), from the real list', async () => {
  resetSlugCache();
  assert.deepEqual(pickSlugs(['GOOGLECALENDAR_CALENDARS_LIST', 'GOOGLECALENDAR_CREATE_EVENT', 'GOOGLECALENDAR_EVENTS_GET']), { create: 'GOOGLECALENDAR_CREATE_EVENT', read: 'GOOGLECALENDAR_EVENTS_GET' });
  const log = [];
  const run = mkRun(log);
  await calendarPlan({ run, args: { title: 'Dentist', start: '2026-12-20T15:00:00' } });
  await calendarPlan({ run, args: { title: 'Dentist', start: '2026-12-21T15:00:00' } });
  assert.equal(log.filter(([n]) => n === 'COMPOSIO_SEARCH_TOOLS').length, 1);
});
test('created and read back: reports "added to your Google Calendar on <date time>"', async () => {
  resetSlugCache();
  const log = [], run = mkRun(log);
  const plan = await calendarPlan({ run, args: { title: 'Dentist', start: '2026-12-20T15:00:00', minutes: 90 } });
  assert.equal(plan.call.tools[0].tool_slug, 'GOOGLECALENDAR_CREATE_EVENT');
  assert.equal(plan.call.tools[0].arguments.event_duration_hour, 1);
  assert.equal(plan.call.tools[0].arguments.event_duration_minutes, 30);
  const out = await calendarFinish({ run, plan });
  assert.match(out, /^Added to your Google Calendar on Sun, 20 Dec 2026, 15:00: "Dentist"/);
  const read = log.at(-1);
  assert.equal(read[1].tools[0].tool_slug, 'GOOGLECALENDAR_EVENTS_GET');
  assert.deepEqual(read[1].tools[0].arguments, { calendar_id: 'primary', event_id: 'evt12345abc' });
});
test('no read-back match: not confirmed, never "added"', async () => {
  resetSlugCache();
  const run = mkRun([], { seen: false });
  const out = await calendarFinish({ run, plan: await calendarPlan({ run, args: { title: 'Dentist', start: '2026-12-20T15:00:00' } }) });
  assert.match(out, /NOT confirmed/);
  assert.ok(!calendarCreated([out]));
});
test('a failed create throws and says NOT created; bad start is refused', async () => {
  resetSlugCache();
  const run = mkRun([], { createOk: false });
  await assert.rejects(async () => calendarFinish({ run, plan: await calendarPlan({ run, args: { title: 'X', start: '2026-12-20T15:00:00' } }) }), /NOT created: Invalid timezone/);
  await assert.rejects(calendarPlan({ run, args: { title: 'X', start: 'tomorrow 3pm' } }), /exact date and time/);
  assert.equal(whenText('2026-12-20T15:00:00'), 'Sun, 20 Dec 2026, 15:00');
});
const stub = { has: (n) => n === 'composio', status: () => [], tool: async (s, n) => { throw new Error(`${s} has no tool called ${n}.`); }, probe: async () => ({ ok: false, error: new Error('SDK protocol: HTTP 500 from https://x.example/mcp') }) };
const tools = createMcpTools({ mcp: stub, ask: async () => 'Allow', isYes: () => true, checkCall: (c) => checkMcpCall({ server: c.server, name: c.name, args: c.args, annotations: c.annotations }), allowActions: () => true });
const use = tools.find((t) => t.name === 'use_connection'), add = tools.find((t) => t.name === 'add_connection');
test('use_connection on composio with an invented slug says it does not exist and points to searching', async () => {
  await assert.rejects(use.execute({ server: 'composio', tool: 'GOOGLE_CALENDAR_CREATE_EVENT', args: '{}' }, {}), (e) => /no tool called "GOOGLE_CALENDAR_CREATE_EVENT".*nothing was done.*Search first.*calendar_create/s.test(e.message) && !/Still connecting/.test(e.message));
  assert.match(NO_SUCH_COMPOSIO_TOOL('x'), /COMPOSIO_SEARCH_TOOLS/);
});
test('add_connection returns the raw error and sends YouTube/TikTok sites to Composio', async () => {
  await assert.rejects(add.execute({ name: 'foo', url: 'https://x.example/mcp' }, {}), /raw error was: .*SDK protocol: HTTP 500/);
  assert.match(await add.execute({ name: 'yt', url: 'https://www.youtube.com/' }, {}), /goes through Composio, never add_connection/);
  assert.match(await add.execute({ name: 'TikTok' }, {}), /TikTok has a Composio toolkit/);
});
test('claim guard: added/scheduled/created needs a read-back calendar_create this turn', () => {
  assert.ok(claimsCalendar('I added the dentist event to your calendar.'));
  assert.ok(claimsCalendar("I've scheduled the meeting."));
  assert.ok(!claimsCalendar('What time should it be?'));
  assert.ok(!calendarCreated(['Drew a circle']));
  assert.ok(calendarCreated(['Added to your Google Calendar on Sun, 20 Dec 2026, 15:00: "Dentist" (checked)']));
});
