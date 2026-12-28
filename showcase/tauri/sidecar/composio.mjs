// Composio as the connection layer (https://connect.composio.dev/mcp): the address, the app → toolkit names, how its answers are read,
// and the helper the briefing / proactive / deadline code uses to find "the Gmail" or "the Calendar" whether that is a Google connection
// of its own or Composio. Nothing here talks to the network: calls go through mcp.mjs, which keeps the key in the secret store.
import { jsonIn } from './phrases.mjs';
import { COMPOSIO_SERVER, checkMcpCall } from './safety.mjs';
import { routeFor } from './routes.mjs';

export const COMPOSIO_NAME = COMPOSIO_SERVER;
export const COMPOSIO_URL = 'https://connect.composio.dev/mcp';
export const COMPOSIO_KEY_HEADER = 'x-consumer-api-key';
/** App (as connect_app names it) → Composio toolkit. */
export const TOOLKITS = { gmail: 'gmail', calendar: 'googlecalendar', drive: 'googledrive', youtube: 'youtube', notion: 'notion', slack: 'slack' };
export const APP_TITLES = { gmail: 'Gmail', calendar: 'Google Calendar', drive: 'Google Drive', youtube: 'YouTube', notion: 'Notion', slack: 'Slack' };
// What people say → the app key. An exact name (after trimming) or one of these; there is NO fuzzy or fallback match, so "YouTube" can never become Drive.
const ALIASES = {
  gmail: 'gmail', 'google mail': 'gmail', email: 'gmail', mail: 'gmail',
  calendar: 'calendar', 'google calendar': 'calendar', gcal: 'calendar',
  drive: 'drive', 'google drive': 'drive', gdrive: 'drive',
  youtube: 'youtube', 'you tube': 'youtube', yt: 'youtube',
  notion: 'notion', slack: 'slack', spotify: 'spotify',
};
/** The app a spoken name means: { app, title } or null (no toolkit for it). Never another app's. */
export function resolveApp(name) {
  const k = String(name ?? '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const app = Object.prototype.hasOwnProperty.call(ALIASES, k) ? ALIASES[k] : null;
  return app ? { app, title: app === 'spotify' ? 'Spotify' : APP_TITLES[app] } : null;
}
/** The plain answer when a name has no toolkit. Nothing is connected. */
export const noToolkit = (name) => `I don't have a connection for "${String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 40)}": there is no toolkit for it here, so I connected nothing. I can connect Gmail, Google Calendar, Google Drive, YouTube, Notion, Slack or Spotify. ${routeFor(name)}`;

// Calendar write access. A Composio write that fails for want of access is reported plainly, once as "read-only" (offer a reconnect that asks for write access),
// and, if it fails again after a reconnect, as 'not_possible_via_api' (the screen fallback may be offered later: Phase 6; nothing here builds it).
const caps = new Map();
export const capabilityOf = (key) => caps.get(key) ?? null;
export const resetCapabilities = () => caps.clear();
/** Remember that the user re-signed in to this app (so a repeated refusal is final). */
export function noteReconnected(app) { const c = caps.get(`${app}.create`); if (c) caps.set(`${app}.create`, { ...c, reconnected: true }); }
/** Does a read-only mark stand for this app (so connect_app must start a fresh sign-in even though the app looks active)? */
export const needsWriteReconnect = (app) => caps.get(`${app}.create`)?.status === 'read_only';
const WRITE_SLUG = /CALENDAR[A-Z_]*(CREATE|INSERT|UPDATE|PATCH|DELETE|QUICK_?ADD)|(CREATE|INSERT|UPDATE|QUICK_?ADD)[A-Z_]*(EVENT)/i;
const REFUSED = /insufficient|scope|forbidden|\b403\b|permission|access[_ ]denied|not authori[sz]ed|read[- ]?only|unauthori[sz]ed/i;
/**
 * Judge the result of a use_connection call on Composio. Returns null when there is nothing to say, else
 * { status: 'read_only' | 'not_possible_via_api', screenFallback: boolean, say }. Records the mark.
 */
export function calendarWriteVerdict(out, args) {
  const slugs = (Array.isArray(args?.tools) ? args.tools : []).map((t) => String(t?.tool_slug ?? ''));
  if (!slugs.some((x) => WRITE_SLUG.test(x))) return null;
  const j = jsonOf(out);
  let failed = j && (j.successful === false || !!j.error), why = String(j?.error ?? '');
  walk(j, (o) => { if (o.successful === false || (o.error && typeof o.error === 'string')) { failed = true; why += ` ${o.error ?? ''} ${o.message ?? ''}`; } });
  if (!failed) { if (j) caps.delete('calendar.create'); return null; }
  if (!REFUSED.test(why || textOf(out))) return null;
  const prev = caps.get('calendar.create');
  if (prev?.reconnected) {
    caps.set('calendar.create', { status: 'not_possible_via_api', screenFallback: true, reconnected: true });
    return { status: 'not_possible_via_api', screenFallback: true, say: "Google still refuses to let me create events, even after reconnecting, so it isn't possible through the Calendar connection. I can try doing it on the screen in the Calendar app or website instead, if you'd like." };
  }
  caps.set('calendar.create', { status: 'read_only', screenFallback: false, reconnected: false });
  return { status: 'read_only', screenFallback: false, say: "Calendar is connected read-only: I can read your events but Google didn't allow me to create one. Want me to reconnect Google Calendar and ask for write access?" };
}
const LINK_HOST = /(^|\.)composio\.(dev|io)$/i;

/** Is this a link Composio itself serves (https, its own domain)? Only these are ever opened: a result is data, and may be forged. */
export function isComposioLink(u) {
  try { const x = new URL(String(u)); return x.protocol === 'https:' && !x.username && !x.password && LINK_HOST.test(x.hostname); } catch { return false; }
}
/** Does this name or address mean Composio? (add_connection redirects it to connect_app.) */
export const looksLikeComposio = ({ name, url } = {}) => /composio/i.test(String(name ?? '')) || /^https?:\/\/[^/]*composio\.(dev|io)(\/|$)/i.test(String(url ?? ''));

/** The text of a tool result (a string, { text }, or { content: [{ text }] }). */
export function textOf(out) {
  if (typeof out === 'string') return out;
  if (out && Array.isArray(out.content)) return out.content.map((c) => (typeof c?.text === 'string' ? c.text : '')).filter(Boolean).join('\n');
  if (out && typeof out.text === 'string') return out.text;
  try { return out == null ? '' : JSON.stringify(out); } catch { return ''; }
}
/** The JSON inside a tool result, or null. */
export function jsonOf(out) {
  const t = textOf(out), i = t.search(/[[{]/);
  if (i < 0) return null;
  try { return JSON.parse(t.slice(i)); } catch { return null; }
}
const walk = (v, fn, depth = 0) => { if (depth > 8 || v == null) return; if (typeof v === 'object') { fn(v); for (const x of Object.values(v)) walk(x, fn, depth + 1); } };
/** The sign-in link in a MANAGE_CONNECTIONS answer (any of the usual keys, else the first https address in the text), or null. */
export function linkIn(out) {
  let found = null;
  walk(jsonOf(out), (o) => { for (const k of ['redirect_url', 'redirectUrl', 'auth_url', 'authUrl', 'connect_url', 'connect_link', 'link', 'url', 'redirect_link']) if (!found && typeof o[k] === 'string' && /^https?:/i.test(o[k])) found = o[k]; });
  return found ?? /https?:\/\/[^\s"'<>)\]]+/i.exec(textOf(out))?.[0] ?? null;
}
/** The state Composio reports for a toolkit: 'active', 'failed' (expired, failed, error), 'pending' (initiated, initializing, …) or null when nothing is said. */
export function stateIn(out, toolkit) {
  let state = null;
  walk(jsonOf(out), (o) => {
    for (const k of ['status', 'connection_status', 'connectionStatus', 'state']) {
      if (typeof o[k] !== 'string') continue;
      const tk = String(o.toolkit ?? o.toolkit_slug ?? o.app ?? '').toLowerCase();
      if (tk && toolkit && tk !== toolkit) continue;
      const s = o[k].toLowerCase();
      const v = /^active$|^connected$/.test(s) ? 'active' : /fail|expired|error|invalid|revoked/.test(s) ? 'failed' : /initiat|pending|initializ|waiting/.test(s) ? 'pending' : null;
      if (v && (state === null || v === 'active')) state = v;
    }
  });
  return state;
}
/** Composio wraps an executed tool's data as { data: { results: [{ tool_slug, response: { data } }] } }; this returns the first response's data (or the best match). */
export function unwrap(out) {
  const j = jsonOf(out);
  if (!j || typeof j !== 'object') return null;
  const first = (a) => (Array.isArray(a) ? a[0] : a);
  const r = first(j.data?.results) ?? first(j.results) ?? null;
  return r?.response?.data ?? r?.response ?? r?.data ?? j.data ?? j;
}

/** Composio's own row in mcp.status(), when it is switched on and working; else null. */
export function composioRow(mcp) {
  try { return mcp.status().find((s) => s.name === COMPOSIO_NAME && s.enabled && s.state === 'connected') ?? null; } catch { return null; }
}
const NAMED = { gmail: /gmail|google-?mail/i, calendar: /calendar|gcal/i };
/**
 * The connection to use for an app ('gmail' | 'calendar'): { server, composio } or null. A Google connection of its own (found by its name or address)
 * comes first; otherwise Composio when it is connected. Whether the user has signed in to that app inside Composio is only known by asking it.
 */
export function serverFor(mcp, app) {
  let rows = [];
  try { rows = mcp.status().filter((s) => s.enabled); } catch { return null; }
  const own = rows.find((s) => s.name !== COMPOSIO_NAME && NAMED[app]?.test(`${s.name} ${s.url ?? s.where ?? ''}`)); // as before: a name or address that says Gmail / Calendar
  if (own) return { server: own.name, composio: false };
  return rows.some((s) => s.name === COMPOSIO_NAME && s.state === 'connected') ? { server: COMPOSIO_NAME, composio: true } : null;
}
/** Right after a start the connections are still coming up: wait for them, instead of saying that his calendar is not connected. */
export async function whenReady(mcp, ms = 9000) {
  try { if (!(mcp?.status?.() ?? []).some((s) => s.enabled && ['idle', 'connecting'].includes(s.state))) return; } catch { return; }
  let t; try { await Promise.race([Promise.resolve(mcp.ready?.()), new Promise((r) => { t = setTimeout(r, ms); })]); } catch { /* what is there is used */ } finally { clearTimeout(t); }
}
/** Set up, but not there right now (no internet, or the service is down). */
export const outOfReach = (mcp) => { try { return mcp.status().some((s) => s.enabled && /composio|calendar|gcal|gmail/i.test(s.name) && ['idle', 'connecting', 'error'].includes(s.state)); } catch { return false; } };
/**
 * Run ONE read-only action through Composio's COMPOSIO_MULTI_EXECUTE_TOOL (the briefing and the bill scan use this, never a write). The same
 * classifier that judges the model's calls must call it a read first, or nothing runs. → the action's data (see unwrap), or throws.
 */
export async function composioRead(mcp, slug, args = {}, { account } = {}) {
  const toolkit = String(slug).split('_')[0].toLowerCase(), use = account ?? accounts.get(toolkit) ?? null;
  const call = { tools: [{ tool_slug: slug, arguments: args, ...(use ? { account: use } : {}) }] };
  const v = checkMcpCall({ server: COMPOSIO_NAME, name: 'COMPOSIO_MULTI_EXECUTE_TOOL', args: call });
  if (v.level !== 'safe') throw new Error(`${slug} is not a read-only action, so it was not run.`);
  const t = await mcp.tool(COMPOSIO_NAME, 'COMPOSIO_MULTI_EXECUTE_TOOL');
  // A failed call comes back as an answer, or thrown with that same answer as its text: both are read the same way.
  let out; try { out = await t.execute({ ...call, sync_response_to_workbench: false }, {}); } catch (e) { const m = String(e?.message ?? ''); let f = jsonIn(m); if (!f) { const flat = m.replace(/\\+n/g, '\n').replace(/\\+"/g, '"'); if (accountsIn(flat).length) f = { error: flat }; } if (!f || typeof f !== 'object' || !(f.successful === false || f.error || f.data)) throw e; out = JSON.stringify({ ...f, successful: false }); }
  const j = jsonOf(out);
  if (j && (j.successful === false || j.error)) {
    const why = readFailure(j);
    // Several accounts for this app and none chosen: the first one Composio lists, and the list is kept so he can pick another.
    const names = accountsIn(why);
    // The saved account is gone from Composio: forget it and let it choose again.
    if (use && account === undefined && accounts.get(toolkit) === use && /account/i.test(why) && !names.length && !quotaIn(why)) { accounts.delete(toolkit); onAccounts(toolkit); return composioRead(mcp, slug, args); }
    if (names.length && !use && account === undefined) { known.set(toolkit, names); accounts.set(toolkit, names[0]); onAccounts(toolkit); return composioRead(mcp, slug, args, { account: names[0] }); }
    throw new Error(why.slice(0, 300));
  }
  return unwrap(out);
}
// The account chosen per app ('youtube' → 'WhatIfProductions') when Composio has several; set from the settings at start.
const accounts = new Map(), known = new Map();
let onAccounts = () => {};
export const composioAccounts = { set(toolkit, name) { if (name) accounts.set(toolkit, name); else accounts.delete(toolkit); }, get: (toolkit) => accounts.get(toolkit) ?? null, list: (toolkit) => known.get(toolkit) ?? [], setList(toolkit, names) { if (Array.isArray(names) && names.length) known.set(toolkit, names.map(String).slice(0, 10)); }, onChange(fn) { onAccounts = fn; } };
/** The real reason a run failed: the first tool's own error, not "1 out of 1 tools failed". */
export function readFailure(j) {
  const r = (Array.isArray(j?.data?.results) ? j.data.results : Array.isArray(j?.results) ? j.results : [])[0];
  const msg = r?.error ?? r?.response?.error ?? r?.response?.data?.message ?? j?.error ?? 'Composio could not run that';
  return typeof msg === 'string' ? msg : JSON.stringify(msg);
}
/** "Multiple youtube accounts connected ... - \"A\"\n- \"B\"" → ['A', 'B']. */
export const accountsIn = (why) => (/multiple \w+ accounts connected/i.test(String(why)) ? [...String(why).matchAll(/^\s*-\s*"([^"]{1,80})"/gm)].map((m) => m[1]) : []);
/** An app linked more than once ("Multiple googlecalendar accounts connected"), from an answer or an error: nothing ran. → { toolkit, names } or null */
export function manyAccounts(x) {
  const flat = (x instanceof Error ? x.message : textOf(x)).replace(/\\+n/g, '\n').replace(/\\+"/g, '"'), names = accountsIn(flat); if (names.length < 2) return null;
  const toolkit = /multiple (\w+) accounts connected/i.exec(flat)[1].toLowerCase(); known.set(toolkit, names); if (!names.includes(accounts.get(toolkit))) accounts.set(toolkit, names[0]); onAccounts(toolkit); return { toolkit, names };
}
/** The same call, with the account filled in for that app wherever none was given: one name, or every name (a read of all of them at once). */
export const withAccounts = (call, toolkit, names) => ({ ...call, tools: (call.tools ?? []).flatMap((t) => (t.account || String(t.tool_slug).split('_')[0].toLowerCase() !== toolkit ? [t] : names.map((account) => ({ ...t, account })))) });
/** composioRead from every linked account of that app: a list with each one's data. One that fails is left out; only when all do it throws. */
export async function composioReadAll(mcp, slug, args = {}) {
  const first = await composioRead(mcp, slug, args), toolkit = String(slug).split('_')[0].toLowerCase(), used = accounts.get(toolkit), rest = used ? (known.get(toolkit) ?? []).filter((n) => n !== used).slice(0, 5) : [];
  return [first, ...(await Promise.all(rest.map((account) => composioRead(mcp, slug, args, { account }).catch(() => null)))).filter((x) => x != null)];
}
/** Google's daily allowance for this app is used up (YouTube's comes back at midnight California time). */
export const quotaIn = (why) => /quotaExceeded|exceeded your\s+(?:<a[^>]*>)?\s*quota|request cannot be completed because you have exceeded|dailyLimitExceeded/i.test(String(why));

// ---------------------------------------------------------------- calendar_create (a virtual tool of use_connection on Composio)
// Composio shows only meta-tools; the real Google Calendar slug is found once with COMPOSIO_SEARCH_TOOLS, run through
// COMPOSIO_MULTI_EXECUTE_TOOL (arguments as in docs.composio.dev/toolkits/googlecalendar: summary, start_datetime ISO,
// end_datetime or event_duration_*, timezone IANA, location, description), then read back before anything is reported.
export const CALENDAR_CREATE = 'calendar_create';
const slugs = { create: null, read: null };
export const resetSlugCache = () => { slugs.create = null; slugs.read = null; };
const ISO_LOCAL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:?\d{2})?$/;
/** The Composio tools a call may name; anything else does not exist there. */
/** What COMPOSIO_SEARCH_TOOLS would have found, for when it is not offered: the usual actions, by the names Composio uses (checked 23 December 2026). */
export const KNOWN_ACTIONS = `COMPOSIO_SEARCH_TOOLS is not offered on this connection. Do not call it again. Call COMPOSIO_MULTI_EXECUTE_TOOL with args {"tools":[{"tool_slug":"...","arguments":{...}}]} and one of these:
- GOOGLECALENDAR_EVENTS_LIST {"calendarId":"primary","timeMin":"(start, ISO, in his time zone)","timeMax":"(end, ISO)","singleEvents":true,"orderBy":"startTime"}
- GOOGLECALENDAR_UPDATE_EVENT {"event_id","start_datetime"}; GOOGLECALENDAR_DELETE_EVENT {"event_id"}. To add an event use the tool calendar_create with {title,start,end}.
- GMAIL_FETCH_EMAILS {"query":"in:inbox newer_than:1d","max_results":10}; GMAIL_CREATE_EMAIL_DRAFT {"recipient_email","subject","body"}; GMAIL_SEND_EMAIL {"recipient_email","subject","body"}
- GOOGLEDRIVE_FIND_FILE {"q":"name contains 'report'"}
- YOUTUBE_GET_CHANNEL_STATISTICS {"mine":true,"part":"snippet,statistics"}
For another app: COMPOSIO_GET_TOOL_SCHEMAS {"tool_slugs":["APP_ACTION"]} shows whether a name exists.`;
export const NO_SUCH_COMPOSIO_TOOL = (tool) => `Composio has no tool called "${String(tool).slice(0, 60)}", so nothing ran and nothing was done. It has only COMPOSIO_SEARCH_TOOLS (finds the real action slug), COMPOSIO_GET_TOOL_SCHEMAS, COMPOSIO_MULTI_EXECUTE_TOOL (the slug goes inside tools[]), COMPOSIO_MANAGE_CONNECTIONS and COMPOSIO_WAIT_FOR_CONNECTIONS. Search first; never guess a slug. For a calendar event use tool "${CALENDAR_CREATE}" with args {"title":"…","start":"2026-12-20T15:00:00","end":"…","location":"…"}.`;
/** "Sat 20 Dec 2026, 15:00" from an ISO local time, with no time-zone arithmetic. */
export function whenText(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(iso));
  if (!m) return String(iso);
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return `${d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}, ${m[4]}:${m[5]}`;
}
const slugsIn = (out) => [...new Set(textOf(out).match(/\bGOOGLECALENDAR_[A-Z0-9_]+\b/g) ?? [])];
/** The create and read-back slugs among those a search returned: { create, read } (either may be null). */
export function pickSlugs(found) {
  const f = (found ?? []).filter((s) => !/CALENDARS?_(LIST|GET|INSERT|DELETE|UPDATE)/.test(s));
  const create = f.find((s) => /CREATE_EVENT$/.test(s)) ?? f.find((s) => /CREATE/.test(s) && /EVENT/.test(s)) ?? null;
  const read = f.find((s) => /(EVENTS_GET|GET_EVENT)$/.test(s)) ?? f.find((s) => /(FIND_EVENT|EVENTS_LIST|LIST_EVENTS)$/.test(s)) ?? null;
  return { create, read };
}
export const failureOf = (out) => {
  const j = jsonOf(out); let why = null;
  if (j && (j.successful === false || (typeof j.error === 'string' && j.error))) why = String(j.error ?? 'it did not work');
  walk(j, (o) => { if (!why && (o.successful === false || (typeof o.error === 'string' && o.error))) why = String(o.error ?? o.message ?? 'it did not work'); });
  return why;
};
/** Money apps are never done through the screen for him. */
const MONEY = /PAYPAL|STRIPE|BANK|PAYMENT|PAYOUT|INVOICE|TRANSFER|WALLET|COINBASE|PLAID|WISE|REVOLUT|VENMO/i;
/**
 * The screen fallback: a write the connection cannot do (refused, or not offered at all) can still be done in the app or its website. The note asks for
 * his one yes first. null when the call worked, when it only failed on its details or its sign-in, for a read, or for a money app.
 */
export function screenOffer(out, args) {
  const names = (Array.isArray(args?.tools) ? args.tools : []).map((t) => String(t?.tool_slug ?? '')).filter(Boolean);
  if (!names.length || names.some((n) => MONEY.test(n)) || names.every((n) => /(?:^|_)(GET|LIST|FETCH|SEARCH|FIND|READ)(?:_|$)/.test(n))) return null;
  const why = failureOf(out);
  if (!why || /no (?:active )?connect|not connected|sign[- ]?in|expired|token|\b401\b|rate limit|\b429\b|quota|timed? ?out/i.test(why)) return null;
  if (!REFUSED.test(why) && !/not (?:supported|available|possible|implemented|allowed)|unsupported|premium|no such (?:tool|action)|(?:tool|action) not found/i.test(why)) return null;
  return 'The connection cannot do this. Say so in one sentence, then ask him: "I can try through your screen instead, approve?" Only after his yes: open the app or its website, take_screenshot, do it step by step, and take_screenshot again to check it before you say it is done. Without a yes, do nothing.';
}
const eventIdIn = (out) => { let id = null; walk(unwrap(out), (o) => { if (!id && typeof o.id === 'string' && o.id.length > 5) id = o.id; }); return id; };
/**
 * Plan a calendar event: validates the arguments and finds (once, cached) the real slugs. run(metaToolName, args) → the tool's answer.
 * → { call: { tools: [{ tool_slug, arguments }] }, create, read, title, start }. Throws plain messages.
 */
export async function calendarPlan({ run, args }) {
  const title = String(args?.title ?? args?.summary ?? '').trim();
  const start = String(args?.start ?? args?.start_datetime ?? '').trim();
  if (!title) throw new Error('calendar_create needs a title. Nothing was added.');
  if (!ISO_LOCAL.test(start)) throw new Error('calendar_create needs start as an exact date and time like 2026-12-20T15:00:00 (work out "tomorrow at 3" yourself, in his time zone). Nothing was added.');
  const end = String(args?.end ?? args?.end_datetime ?? '').trim();
  if (end && !ISO_LOCAL.test(end)) throw new Error('calendar_create needs end in the same form as start, like 2026-12-20T16:00:00. Nothing was added.');
  if (!slugs.create) {
    // The search is gone from some accounts' tool list (his, since 18 December): then the names Composio uses today are taken as they are.
    let p; try { p = pickSlugs(slugsIn(await run('COMPOSIO_SEARCH_TOOLS', { queries: [{ use_case: 'create an event in Google Calendar' }, { use_case: 'get a Google Calendar event by id' }], session: { generate_id: true } }))); } catch (e) { if (!/no tool called/i.test(String(e?.message))) throw e; p = { create: 'GOOGLECALENDAR_CREATE_EVENT', read: 'GOOGLECALENDAR_EVENTS_GET' }; }
    if (!p.create) throw new Error("Composio's search found no Google Calendar action to create an event (Google Calendar may not be connected: call connect_app with app calendar). Nothing was added.");
    slugs.create = p.create; slugs.read = p.read;
  }
  const arguments_ = { summary: title, start_datetime: start, timezone: String(args?.timezone ?? '').trim() || (Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'), create_meeting_room: false };
  if (end) arguments_.end_datetime = end;
  else { const m = Math.max(1, Math.round(Number(args?.minutes) || 60)); if (m >= 60) arguments_.event_duration_hour = Math.floor(m / 60); if (m % 60) arguments_.event_duration_minutes = m % 60; }
  if (args?.location) arguments_.location = String(args.location).slice(0, 200);
  if (args?.description) arguments_.description = String(args.description).slice(0, 1000);
  return { call: { tools: [{ tool_slug: slugs.create, arguments: arguments_, ...(accounts.get('googlecalendar') ? { account: accounts.get('googlecalendar') } : {}) }] }, create: slugs.create, read: slugs.read, title, start };
}
/** Run the planned create, read the event back, and say only what was verified. */
export async function calendarFinish({ run, plan }) {
  const out = await run('COMPOSIO_MULTI_EXECUTE_TOOL', { ...plan.call, sync_response_to_workbench: false });
  const cv = calendarWriteVerdict(out, plan.call);
  if (cv) throw new Error(`${cv.say} (capability calendar.create: ${cv.status})`);
  const why = failureOf(out);
  if (why) throw new Error(`The calendar event was NOT created: ${why.replace(/\s+/g, ' ').slice(0, 200)}`);
  const id = eventIdIn(out);
  // The answer to "create" is the saved event itself: an id with its own link or "confirmed" is Google saying that it is there.
  let made = false; walk(unwrap(out), (o) => { if (typeof o.id === 'string' && o.id === id && (/^confirmed$/i.test(String(o.status ?? '')) || /google\.com\/calendar/i.test(String(o.htmlLink ?? '')))) made = true; });
  let seen = made;
  if (!seen && plan.read) {
    try {
      const day = plan.start.slice(0, 10);
      const rargs = /EVENTS_GET$|GET_EVENT$/.test(plan.read) && id ? { calendar_id: 'primary', event_id: id } : { calendar_id: 'primary', timeMin: `${day}T00:00:00Z`, timeMax: `${day}T23:59:59Z`, q: plan.title };
      const back = await run('COMPOSIO_MULTI_EXECUTE_TOOL', { tools: [{ tool_slug: plan.read, arguments: rargs }], sync_response_to_workbench: false });
      seen = !failureOf(back) && (id ? textOf(back).includes(id) : false) || (!failureOf(back) && textOf(back).toLowerCase().includes(plan.title.toLowerCase()));
    } catch { seen = false; }
  }
  if (!seen) { // looked for in the list of that day
    try {
      const d = new Date(plan.start.slice(0, 19)), back = await run('COMPOSIO_MULTI_EXECUTE_TOOL', { tools: [{ tool_slug: 'GOOGLECALENDAR_EVENTS_LIST', arguments: { calendarId: 'primary', timeMin: new Date(d.getTime() - 864e5).toISOString(), timeMax: new Date(d.getTime() + 864e5).toISOString(), singleEvents: true, orderBy: 'startTime' } }], sync_response_to_workbench: false });
      seen = !failureOf(back) && ((!!id && textOf(back).includes(id)) || textOf(back).toLowerCase().includes(plan.title.toLowerCase()));
    } catch { seen = false; }
  }
  const when = whenText(plan.start);
  if (seen) return `Added to your Google Calendar on ${when}: "${plan.title}" (checked: I read the event back from Google Calendar).`;
  return `Google Calendar accepted "${plan.title}" for ${when}, but I could not read it back to check, so it is NOT confirmed. Say that, and do not say it was added.`;
}
