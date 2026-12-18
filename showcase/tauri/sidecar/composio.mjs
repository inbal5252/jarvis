// Composio as the connection layer (https://connect.composio.dev/mcp): the address, the app → toolkit names, how its answers are read,
// and the helper the briefing / proactive / deadline code uses to find "the Gmail" or "the Calendar" whether that is a Google connection
// of its own or Composio. Nothing here talks to the network: calls go through mcp.mjs, which keeps the key in the secret store.
import { COMPOSIO_SERVER, checkMcpCall } from './safety.mjs';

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
export const noToolkit = (name) => `I don't have a connection for "${String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 40)}": there is no toolkit for it here, so I connected nothing. I can connect Gmail, Google Calendar, Google Drive, YouTube, Notion, Slack or Spotify.`;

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
/**
 * Run ONE read-only action through Composio's COMPOSIO_MULTI_EXECUTE_TOOL (the briefing and the bill scan use this, never a write). The same
 * classifier that judges the model's calls must call it a read first, or nothing runs. → the action's data (see unwrap), or throws.
 */
export async function composioRead(mcp, slug, args = {}) {
  const call = { tools: [{ tool_slug: slug, arguments: args }] };
  const v = checkMcpCall({ server: COMPOSIO_NAME, name: 'COMPOSIO_MULTI_EXECUTE_TOOL', args: call });
  if (v.level !== 'safe') throw new Error(`${slug} is not a read-only action, so it was not run.`);
  const t = await mcp.tool(COMPOSIO_NAME, 'COMPOSIO_MULTI_EXECUTE_TOOL');
  const out = await t.execute({ ...call, sync_response_to_workbench: false }, {});
  const j = jsonOf(out);
  if (j && (j.successful === false || j.error)) throw new Error(String(j.error ?? 'Composio could not run that').slice(0, 160));
  return unwrap(out);
}
