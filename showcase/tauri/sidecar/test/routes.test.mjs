import test from 'node:test';
import assert from 'node:assert/strict';
import { routeFor } from '../routes.mjs';
import { noToolkit } from '../composio.mjs';

test('a known app gets its route and the no-password rule', () => {
  const t = routeFor('Strava');
  assert.match(t, /official API/); assert.match(t, /do not ask for a password in chat/);
assert.match(routeFor('Apple Health'), /Jarvis Health shortcut/); assert.doesNotMatch(routeFor('Apple Health'), /Export All Health Data/, '25 December: he was told to export his data although it already comes every day');
  assert.match(routeFor('PayPal'), /never send or move money/);
});
test('a bank is never logged in to', () => {
  assert.match(routeFor('my bank'), /do not log in/);
});
test('an unknown app gets the three-step research route', () => {
  const t = routeFor('Obscure Planner');
  assert.match(t, /COMPOSIO_SEARCH_TOOLS/); assert.match(t, /web_search/); assert.match(t, /one-time approval/);
});
test('noToolkit still says it connected nothing, and now adds the route', () => {
  const t = noToolkit('TikTok');
  assert.match(t, /no toolkit for it/); assert.match(t, /connected nothing/); assert.match(t, /Best known route/);
});
test('matching is exact: a name containing a known app is not that app', () => {
  assert.doesNotMatch(routeFor('strava killer app'), /Strava has an official API/);
});
