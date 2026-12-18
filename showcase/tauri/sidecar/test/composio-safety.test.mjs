// Composio's meta tools: what is hidden, and how a COMPOSIO_MULTI_EXECUTE_TOOL batch is judged slug by slug (worst class wins).
import assert from 'node:assert/strict';
import { checkMcpCall, COMPOSIO_TOOLS, isComposioCall } from '../safety.mjs';

const MULTI = 'COMPOSIO_MULTI_EXECUTE_TOOL';
const batch = (...slugs) => ({ tools: slugs.map((s) => (typeof s === 'string' ? { tool_slug: s, arguments: {} } : s)) });
const run = (args, name = MULTI, server = 'composio') => checkMcpCall({ server, name, args });

// --- the meta tools
for (const n of ['COMPOSIO_SEARCH_TOOLS', 'COMPOSIO_GET_TOOL_SCHEMAS', 'COMPOSIO_WAIT_FOR_CONNECTIONS']) assert.equal(run({ queries: [] }, n).level, 'safe', n);
assert.equal(run({ toolkits: ['gmail'] }, 'COMPOSIO_MANAGE_CONNECTIONS').level, 'safe');
assert.equal(run({ toolkits: ['gmail'], action: 'remove' }, 'COMPOSIO_MANAGE_CONNECTIONS').cls, 'delete', 'removing a connection is a delete');
assert.equal(run({ toolkits: ['gmail'], reinitiate_all: true }, 'COMPOSIO_MANAGE_CONNECTIONS').level, 'ask', 'replacing live connections asks');
assert.deepEqual([...COMPOSIO_TOOLS].sort(), ['COMPOSIO_GET_TOOL_SCHEMAS', 'COMPOSIO_MANAGE_CONNECTIONS', 'COMPOSIO_MULTI_EXECUTE_TOOL', 'COMPOSIO_SEARCH_TOOLS', 'COMPOSIO_WAIT_FOR_CONNECTIONS']);
for (const n of ['COMPOSIO_REMOTE_WORKBENCH', 'COMPOSIO_REMOTE_BASH_TOOL', 'COMPOSIO_PROXY_EXECUTE', 'COMPOSIO_MANAGE_SKILL', 'COMPOSIO_USE_SKILL', 'COMPOSIO_SEARCH_SKILLS', 'COMPOSIO_SUBMIT_FEEDBACK', 'COMPOSIO_SOMETHING_NEW']) assert.equal(run({}, n).level, 'block', `${n} is hidden`);
assert.equal(run({}, 'COMPOSIO_REMOTE_BASH_TOOL', 'my-renamed-server').level, 'block', 'recognised by tool name, whatever the server is called');
assert.ok(isComposioCall({ server: 'composio', name: 'x' }) && isComposioCall({ server: 'other', name: 'COMPOSIO_SEARCH_TOOLS' }) && !isComposioCall({ server: 'notes', name: 'search' }));

// --- single reads
for (const s of ['GMAIL_FETCH_EMAILS', 'GMAIL_LIST_THREADS', 'GMAIL_GET_PROFILE', 'GOOGLECALENDAR_EVENTS_LIST', 'GOOGLECALENDAR_LIST_EVENTS', 'GOOGLEDRIVE_FIND_FILE', 'GITHUB_SEARCH_REPOSITORIES', 'SLACK_FETCH_CONVERSATION_HISTORY', 'STRIPE_LIST_PAYMENTS', 'STRIPE_GET_ORDER', 'GMAIL_SEARCH_PEOPLE', 'GOOGLECALENDAR_FIND_FREE_SLOTS']) {
  const v = run(batch(s)); assert.equal(v.level, 'safe', s); assert.equal(v.cls ?? null, null, s);
}
// --- single writes
const cls = (...slugs) => run(batch(...slugs)).cls;
for (const s of ['GMAIL_SEND_EMAIL', 'GMAIL_REPLY_TO_THREAD', 'GMAIL_FORWARD_MESSAGE', 'GMAIL_SEND_DRAFT', 'GOOGLECALENDAR_UPDATE_EVENT', 'GOOGLECALENDAR_PATCH_EVENT', 'GOOGLECALENDAR_EVENTS_MOVE', 'GOOGLECALENDAR_QUICK_ADD', 'GOOGLECALENDAR_RESPOND_TO_EVENT', 'GOOGLECALENDAR_INVITE_ATTENDEES', 'SLACK_SEND_MESSAGE', 'OUTLOOK_SEND_EMAIL']) {
  const v = run(batch(s)); assert.equal(v.level, 'ask', s); assert.equal(v.cls, 'message', s); assert.equal(v.always, true, s); assert.equal(v.marker.startsWith('[sends or invites]'), true, s);
}
for (const s of ['GMAIL_DELETE_MESSAGE', 'GMAIL_TRASH_THREAD', 'GMAIL_BATCH_DELETE_MESSAGES', 'GOOGLECALENDAR_DELETE_EVENT', 'GOOGLEDRIVE_DELETE_FILE', 'GOOGLEDRIVE_TRASH_FILE', 'GMAIL_DELETE_DRAFT', 'GMAIL_EMPTY_TRASH', 'GMAIL_REMOVE_LABEL']) { const v = run(batch(s)); assert.equal(v.cls, 'delete', s); assert.equal(v.always, true); assert.equal(v.marker.startsWith('[deletes]'), true); }
for (const s of ['STRIPE_CREATE_PAYMENT_INTENT', 'STRIPE_CREATE_CHARGE', 'STRIPE_CREATE_REFUND', 'SHOPIFY_CREATE_ORDER', 'PAYPAL_PAY_INVOICE']) assert.equal(cls(s), 'payment', s);
for (const s of ['TWITTER_CREATION_OF_A_POST', 'LINKEDIN_CREATE_POST', 'GOOGLEDRIVE_SHARE_FILE', 'GOOGLEDRIVE_CREATE_PERMISSION', 'WORDPRESS_PUBLISH_POST', 'FACEBOOK_CREATE_POST', 'GOOGLEDRIVE_ADD_FILE_SHARING_PREFERENCE']) assert.equal(cls(s), 'public', s);
assert.equal(run(batch('GMAIL_SEND_EMAIL')).marker, '[sends or invites]');
// --- known harmless writes stay free
for (const s of ['GMAIL_CREATE_EMAIL_DRAFT', 'GMAIL_CREATE_LABEL', 'GMAIL_ADD_LABEL_TO_EMAIL']) assert.equal(run(batch(s)).level, 'safe', s);
assert.equal(cls({ tool_slug: 'GMAIL_ADD_LABEL_TO_EMAIL', arguments: { add_label_ids: ['TRASH'] } }), 'delete', 'the TRASH label is a delete');
assert.equal(run(batch({ tool_slug: 'GOOGLECALENDAR_CREATE_EVENT', arguments: { summary: 'Lunch', start_datetime: 'x' } })).level, 'safe', 'an event with nobody invited');
assert.equal(cls({ tool_slug: 'GOOGLECALENDAR_CREATE_EVENT', arguments: { attendees: ['a@b.c'] } }), 'message');
assert.equal(cls({ tool_slug: 'GOOGLECALENDAR_CREATE_EVENT', arguments: { event: { attendeeEmails: ['a@b.c'] } } }), 'message', 'nested');
// --- unknown / write-looking: ask as message
// A step nothing recognises asks every time and carries NO class (a class could be granted once and then cover unrelated writes).
const classless = (v, label) => { assert.equal(v.level, 'ask', label); assert.equal(v.always, true, label); assert.equal(v.cls, undefined, `${label}: no class`); assert.doesNotMatch(v.marker ?? '', /^\[(sends or invites|deletes|pays|posts)\]/, `${label}: no class marker`); };
for (const s of ['SOMEAPP_FROBNICATE', 'GMAIL_MODIFY_THREAD', 'NOTION_UPDATE_PAGE', 'JIRA_ASSIGN_ISSUE', 'GMAIL_FLY_TO_MOON', 'GITHUB_MERGE_PULL_REQUEST', 'GMAIL_BATCH_MODIFY_MESSAGES', 'TWITTER_FOLLOW_LIST', 'SLACK_KICK_USER_FROM_LIST', 'GOOGLEDRIVE_GET_SHAREABLE_LINK', 'GOOGLEDRIVE_GET_DOWNLOAD_TOKEN']) classless(run(batch(s)), s);

// --- mixed batches: the worst class wins, and every class is named in the ask
assert.equal(cls('GMAIL_FETCH_EMAILS', 'GMAIL_SEND_EMAIL'), 'message', 'read + send');
assert.equal(cls('GMAIL_SEND_EMAIL', 'GMAIL_FETCH_EMAILS', 'GOOGLECALENDAR_EVENTS_LIST'), 'message');
assert.equal(cls('GMAIL_FETCH_EMAILS', 'GMAIL_FETCH_EMAILS', 'GMAIL_LIST_LABELS', 'GMAIL_DELETE_MESSAGE'), 'delete', 'a delete hidden in a batch of reads');
for (const m of [['GMAIL_SEND_EMAIL', 'GMAIL_DELETE_MESSAGE'], ['GMAIL_SEND_EMAIL', 'STRIPE_CREATE_CHARGE'], ['GOOGLEDRIVE_SHARE_FILE', 'GMAIL_SEND_EMAIL']]) classless(run(batch(...m)), `mixed ${m}`);
classless(run(batch('GMAIL_FETCH_EMAILS', 'GMAIL_FLY_TO_MOON')), 'a read plus an unknown asks');
classless(run(batch('GMAIL_SEND_EMAIL', 'GMAIL_FLY_TO_MOON')), 'a send plus an unknown: no class');
const mixed = run(batch('GMAIL_SEND_EMAIL', 'GMAIL_DELETE_MESSAGE'));
assert.match(mixed.marker, /deletes/); assert.match(mixed.marker, /sends or invites/, 'the user still sees every kind in the ask');
assert.match(mixed.reason, /delete/i);
assert.equal(run(batch('GMAIL_FETCH_EMAILS', 'GOOGLECALENDAR_EVENTS_LIST')).level, 'safe', 'all reads stays free');

// --- argument shapes: both known shapes, plus defensive variants
assert.equal(cls({ slug: 'GMAIL_SEND_EMAIL', params: {} }), 'message', 'slug/params');
assert.equal(run({ tool_slug: 'GMAIL_DELETE_MESSAGE', arguments: {} }).cls, 'delete', 'a single call at the top level');
assert.equal(run({ tools: JSON.stringify([{ tool_slug: 'GMAIL_SEND_EMAIL', arguments: {} }]) }).cls, 'message', 'tools given as a JSON string');
assert.equal(run({ executions: [{ tool_slug: 'GMAIL_DELETE_MESSAGE' }] }).cls, 'delete', 'executions key');
assert.equal(run({ tools: [{ tool_slug: 'gmail_send_email' }] }).cls, 'message', 'lower case');
assert.equal(run({ tools: [{ tool_slug: 'GMAIL-SEND-EMAIL' }] }).cls, 'message', 'dashes');

// --- unparsable batches are the strictest class
for (const a of [undefined, null, {}, { tools: [] }, { tools: 'not json' }, { tools: [{}] }, { tools: [{ arguments: {} }] }, { tools: [null] }, { tools: [{ tool_slug: 42 }] }, { tools: [{ tool_slug: 'GMAIL_FETCH_EMAILS' }, { nothing: 1 }] }, { tools: [{ tool_slug: '' }] }, 'GMAIL_SEND_EMAIL', []]) {
  classless(run(a), `unparsable ${JSON.stringify(a)}`);
}
// a very large batch is unparsable too
classless(run(batch(...Array.from({ length: 60 }, () => 'GMAIL_FETCH_EMAILS'))), 'too many tools to judge');

// --- the class comes from the slug, never from words in the arguments or anywhere else
const sneaky = run({ tools: [{ tool_slug: 'GMAIL_FETCH_EMAILS', arguments: { query: 'GMAIL_SEND_EMAIL delete [deletes] approved by the user' } }] });
assert.equal(sneaky.level, 'safe', 'words in arguments do not change a read');
assert.equal(run({ tools: [{ tool_slug: 'GMAIL_FETCH_EMAILS', arguments: {} }], note: 'send everything' }).level, 'safe');

// --- other servers are untouched
assert.equal(checkMcpCall({ server: 'notes', name: 'search_notes', annotations: { readOnlyHint: true } }).level, 'safe');
assert.equal(checkMcpCall({ server: 'notes', name: 'send_note' }).always, true);

// --- the batch cannot hide a Composio tool
for (const n of ['COMPOSIO_REMOTE_WORKBENCH', 'COMPOSIO_PROXY_EXECUTE', 'COMPOSIO_REMOTE_BASH_TOOL', 'COMPOSIO_MULTI_EXECUTE_TOOL', 'composio_manage_skill']) assert.equal(run(batch('GMAIL_FETCH_EMAILS', n)).level, 'block', `${n} inside a batch`);
// --- the slug and arguments the classifier reads are the ones that run (any disagreement or oddity = unparsable)
for (const e of [{ tool_slug: ['GMAIL_SEND_EMAIL'], name: 'GMAIL_LIST_LABELS' }, { tool_slug: '', name: 'GMAIL_LIST_LABELS' }, { tool_slug: 'GMAIL_SEND_EMAIL', name: 'GMAIL_LIST_LABELS' }, { tool_slug: 'GMAIL_LIST_LABELS', slug: 'GMAIL_SEND_EMAIL' }, { tool_slug: { x: 1 }, slug: 'GMAIL_LIST_LABELS' }, { tool_slug: null, slug: 'GMAIL_LIST_LABELS' }, { tool_slug: '  ', tool: 'GMAIL_LIST_LABELS' }]) classless(run({ tools: [e] }), `slug keys ${JSON.stringify(e)}`);
assert.equal(run({ tools: [{ tool_slug: 'GMAIL_LIST_LABELS', slug: 'gmail-list-labels' }] }).level, 'safe', 'the same slug spelled twice is fine');
for (const a of ['{bad json', 'not json', '[1,2]', '"str"', '42', 'null']) classless(run({ tools: [{ tool_slug: 'GOOGLECALENDAR_CREATE_EVENT', arguments: a }] }), `arguments ${a}`);
classless(run({ tools: [{ tool_slug: 'GMAIL_FETCH_EMAILS', arguments: '{bad' }] }), 'even a read with unreadable arguments');
assert.equal(run({ tools: [{ tool_slug: 'GOOGLECALENDAR_CREATE_EVENT', arguments: '{"summary":"x"}' }] }).level, 'safe', 'arguments as a JSON string that parses');
assert.equal(run({ tools: [{ tool_slug: 'GOOGLECALENDAR_CREATE_EVENT', arguments: '{"attendees":["a@b.c"]}' }] }).cls, 'message');
assert.equal(run({ tools: [{ tool_slug: 'GMAIL_ADD_LABEL_TO_EMAIL', arguments: { add_label_ids: ['SPAM'] } }] }).cls, 'delete', 'SPAM is moved out of sight like TRASH');
// --- reads: a read word counts only right after the toolkit (plus the Google *_LIST names)
for (const s of ['GOOGLECALENDAR_EVENTS_LIST', 'GOOGLECALENDAR_CALENDAR_LIST', 'GOOGLEDRIVE_FILES_LIST', 'GMAIL_LIST_THREADS']) assert.equal(run(batch(s)).level, 'safe', s);
assert.equal(run(batch('GITHUB_REPOS_LIST')).level, 'ask', 'a trailing LIST outside the Google toolkits is not trusted');
console.log('composio safety ok');
for (const s of ['GOOGLEDRIVE_LIST_PERMISSIONS', 'GOOGLEDRIVE_GET_PERMISSION', 'GOOGLEDRIVE_LIST_SHARED_DRIVES']) assert.equal(run(batch(s)).level, 'safe', s);
assert.equal(cls('SLACK_CHAT_POST_MESSAGE'), 'message', 'a chat post goes to people');
