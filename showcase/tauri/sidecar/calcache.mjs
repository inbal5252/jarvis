// His calendar kept ready: today to eight days ahead, read in the background, so "what's on my calendar" on a call is answered at once. Only a copy:
// every write goes to Google, and a write empties it (mcp.mjs tells us). Older than 15 minutes, or outside the window: read live, as before.
export const FRESH_MS = 15 * 60_000, EVERY_MS = 10 * 60_000, DAYS_AHEAD = 8;

/** read(fromMs, toMs) → { state, events, server } with whole-day events included (readEventsBetween with allDay). */
export function createCalCache({ read, now = Date.now }) {
  let kept = null, going = null, gen = 0;
  const window = () => { const d = new Date(now()); d.setHours(0, 0, 0, 0); const to = new Date(d); to.setDate(to.getDate() + DAYS_AHEAD); return { from: d.getTime(), to: to.getTime() }; };
  function refresh() {
    if (going && going.gen === gen) return going.p;
    const mine = { gen }, w = window(), at = now();
    mine.p = Promise.resolve().then(() => read(w.from, w.to)).catch(() => ({ state: 'error', events: null, server: null }))
      .then((r) => { if (mine.gen === gen && r.state === 'ok') kept = { ...w, at, r }; if (going === mine) going = null; return r; });
    going = mine; return mine.p;
  }
  const slice = (r, from, to, allDay) => ({ ...r, events: r.events.filter((e) => (allDay || !e.allDay) && e.start < to && (e.end > from || e.start >= from)) });
  async function events(from, to, { allDay = false } = {}) {
    if (kept && from >= kept.from && to <= kept.to && now() - kept.at < FRESH_MS) return slice(kept.r, from, to, allDay);
    const w = window();
    if (from < w.from || to > w.to) { const r = await read(from, to); return r.state === 'ok' ? slice(r, from, to, allDay) : r; }
    let r, asked; do { asked = gen; r = await refresh(); } while (asked !== gen); // something was written while it was being read: read once more
    return r.state === 'ok' ? slice(r, from, to, allDay) : r;
  }
  return { events, refresh, invalidate() { gen++; kept = null; } };
}

const WRITES = /^GOOGLECALENDAR_\w*(?:CREATE|UPDATE|DELETE|PATCH|INSERT|QUICK_?ADD|MOVE|IMPORT|REMOVE|CLEAR)/i;
/** Does this connection call change his calendar? (Composio's runner, or a calendar connection's own tools.) */
export function isCalendarWrite(server, name, args) {
  const n = String(name ?? '');
  if (/COMPOSIO_MULTI_EXECUTE_TOOL$/.test(n)) return Array.isArray(args?.tools) && args.tools.some((t) => WRITES.test(String(t?.tool_slug ?? '')));
  if (/COMPOSIO_(?:REMOTE|PROXY)/.test(n)) return /GOOGLECALENDAR_|calendar\/v3/i.test(JSON.stringify(args ?? {}));
  return WRITES.test(n) || /(?:^|_)(?:create|update|delete|respond_to)_event$/i.test(n) || (/calendar/i.test(`${server} ${n}`) && /create|update|delete|insert|patch|add|move|remove/i.test(n));
}
