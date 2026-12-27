import assert from 'node:assert/strict';
import { test } from 'node:test';
import { screenOffer } from '../composio.mjs';
const said = (error) => ({ content: [{ type: 'text', text: JSON.stringify({ successful: false, error }) }] });
const call = (...slugs) => ({ tools: slugs.map((tool_slug) => ({ tool_slug })) });

test('a write the connection cannot do offers the screen, after a yes', () => {
  for (const why of ['403 Forbidden: insufficient permission', 'This action is not supported', 'Tool not found', 'Spotify Premium required: premium']) assert.match(screenOffer(said(why), call('SPOTIFY_START_PLAYBACK')) ?? '', /approve\?/, why);
});
test('no offer when it worked, needs a sign-in, is busy, had bad details, only reads, or touches money', () => {
  assert.equal(screenOffer({ content: [{ type: 'text', text: '{"successful":true}' }] }, call('NOTION_CREATE_PAGE')), null);
  for (const why of ['No active connection found', '401 token expired', '429 rate limit', 'Missing field: parent_id']) assert.equal(screenOffer(said(why), call('NOTION_CREATE_PAGE')), null, why);
  assert.equal(screenOffer(said('403 forbidden'), call('GMAIL_FETCH_EMAILS')), null);
  assert.equal(screenOffer(said('403 forbidden'), call('PAYPAL_CREATE_PAYOUT')), null);
  assert.equal(screenOffer(said('403 forbidden'), {}), null);
});
