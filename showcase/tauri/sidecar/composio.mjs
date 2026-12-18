// Composio as the connection layer (https://connect.composio.dev/mcp): the address, the app → toolkit names, how its answers are read,
// and the helper the briefing / proactive / deadline code uses to find "the Gmail" or "the Calendar" whether that is a Google connection
// of its own or Composio. Nothing here talks to the network: calls go through mcp.mjs, which keeps the key in the secret store.
import { COMPOSIO_SERVER, checkMcpCall } from './safety.mjs';

export const COMPOSIO_NAME = COMPOSIO_SERVER;
export const COMPOSIO_URL = 'https://connect.composio.dev/mcp';
export const COMPOSIO_KEY_HEADER = 'x-consumer-api-key';
/** App (as connect_app names it) → Composio toolkit. */
export const TOOLKITS = { gmail: 'gmail', calendar: 'googlecalendar', drive: 'googledrive' };
export const APP_TITLES = { gmail: 'Gmail', calendar: 'Google Calendar', drive: 'Google Drive' };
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
