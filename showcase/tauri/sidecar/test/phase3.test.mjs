import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveApp, noToolkit, calendarWriteVerdict, capabilityOf, resetCapabilities, noteReconnected, needsWriteReconnect } from '../composio.mjs';

test('resolveApp: exact names and aliases, never a fallback', () => {
  assert.equal(resolveApp('YouTube').app, 'youtube');
  assert.equal(resolveApp(' Google Calendar ').app, 'calendar');
  assert.equal(resolveApp('gdrive').app, 'drive');
  assert.equal(resolveApp('spotify').app, 'spotify');
  assert.equal(resolveApp('tiktok'), null);
  assert.equal(resolveApp('google'), null);
  assert.equal(resolveApp(''), null);
});
test('noToolkit says exactly that and names nothing connected', () => {
  const t = noToolkit('TikTok');
  assert.match(t, /no toolkit for it/); assert.match(t, /connected nothing/);
});
const fail = (error) => JSON.stringify({ successful: false, data: { results: [{ response: { successful: false, error } }] } });
const args = { tools: [{ tool_slug: 'GOOGLECALENDAR_CREATE_EVENT', arguments: {} }] };
test('calendar create refused → read-only, then not_possible_via_api after a reconnect, with a screenFallback marker', () => {
  resetCapabilities();
  const a = calendarWriteVerdict(fail('403 Insufficient Permission: request had insufficient authentication scopes'), args);
  assert.equal(a.status, 'read_only'); assert.match(a.say, /read-only/); assert.match(a.say, /write access/);
  assert.equal(needsWriteReconnect('calendar'), true);
  noteReconnected('calendar');
  const b = calendarWriteVerdict(fail('403 forbidden'), args);
  assert.equal(b.status, 'not_possible_via_api'); assert.equal(b.screenFallback, true);
  assert.equal(capabilityOf('calendar.create').status, 'not_possible_via_api');
});
test('reads and unrelated failures are untouched; success clears the mark', () => {
  resetCapabilities();
  assert.equal(calendarWriteVerdict(fail('403'), { tools: [{ tool_slug: 'GOOGLECALENDAR_EVENTS_LIST' }] }), null);
  assert.equal(calendarWriteVerdict(fail('timeout talking to server'), args), null);
  calendarWriteVerdict(fail('insufficient scope'), args);
  assert.equal(calendarWriteVerdict(JSON.stringify({ successful: true, data: {} }), args), null);
  assert.equal(capabilityOf('calendar.create'), null);
});
