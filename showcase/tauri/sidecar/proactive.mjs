import { didPhrases, joinDid } from './didlines.mjs';
// The proactive assistant: a few spoken suggestions a day, picked by plain rules (no model call decides anything),
// said one at a time through the same quiet gates as the news desk (agents.mjs newsDesk), never while Inbal is
// speaking or a turn is running. proactiveLevel is the most suggestions spoken per day (default 3, 0 = off).
// Everything it reads is DATA (task titles, event names, job errors): it only turns them into one fixed sentence.
import { briefDay, findCalendar } from './brief.mjs';
import { COMPOSIO_NAME, composioReadAll, outOfReach, whenReady } from './composio.mjs';

export const DEFAULT_LEVEL = 3, MAX_LEVEL = 10;
export const MIN_GAP_MS = 20 * 60_000;   // between two spoken suggestions (an urgent one may come sooner)
export const URGENT_GAP_MS = 2 * 60_000;
const DAY = 24 * 36e5, KEEP_IDS = 300;

/** The setting as a whole number 0..10; anything unreadable is the default. */
export function levelOf(v) {
  if (v === undefined || v === null || v === '') return DEFAULT_LEVEL;
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(0, Math.min(MAX_LEVEL, n)) : DEFAULT_LEVEL;
}
/** "be less proactive" -1, "more proactive" +1 (from off: back to the default), "stop suggestions" 0. */
export function stepLevel(cur, kind) {
  const n = levelOf(cur);
  if (kind === 'off') return 0;
  if (kind === 'less') return Math.max(0, n - 1);
  if (kind === 'more') return n === 0 ? DEFAULT_LEVEL : Math.min(MAX_LEVEL, n + 1);
  return n;
}
const PHRASES = {
  less: ['be less proactive', 'less proactive', 'fewer suggestions', 'suggest less', 'make fewer suggestions'],
  more: ['be more proactive', 'more proactive', 'more suggestions', 'suggest more', 'make more suggestions'],
  off: ['stop suggestions', 'stop the suggestions', 'stop suggesting things', 'no more suggestions', 'turn off suggestions', 'turn off proactive', 'stop being proactive', 'be not proactive'],
  dismiss: ['dismiss that', 'dismiss that suggestion', 'dismiss this suggestion', 'dismiss the suggestion', 'dont suggest that again', 'dont suggest that', 'stop suggesting that'],
};
/** The whole utterance must be the command (like "stop the mission"): → 'less' | 'more' | 'off' | 'dismiss' | null. */
export function parseProactiveCommand(text) {
  let t = String(text ?? '').toLowerCase().replace(/['’]/g, '').replace(/\s+/g, ' ').trim();
  if (!t || t.endsWith('?')) return null;
  t = t.replace(/[.!,;:\s]+$/, '');
  for (let i = 0; i < 3; i++) t = t.replace(/^(hey jarvis|jarvis|please)\s*[,.:!]?\s*/, '');
  t = t.replace(/[,\s]+please$/, '').trim();
  for (const [kind, list] of Object.entries(PHRASES)) if (list.includes(t)) return kind;
  return null;
}

// "Yes, do it" to a suggestion that is on the screen (or was just read out). The caller checks that one is, and that no question is waiting for a yes.
const YES = /^(?:(?:yes|yeah|yep|ok(?:ay)?|sure)[, ]*)?(?:(?:please )?(?:do (?:it|that|this)|go ahead|go for it)(?:,? please)?)$|^(?:yes|yeah|yep|sure|ok(?:ay)?)(?:,? please)?$|^(?:accept|do|take) (?:the|that|this|your) suggestion$|^(?:כן|תעשה את זה|קדימה)$/;
export const acceptsSuggestion = (text) => YES.test(String(text ?? '').toLowerCase().replace(/\s+/g, ' ').trim().replace(/[.!]+$/, '').replace(/^(?:hey jarvis|jarvis)[, ]+/, '').replace(/[, ]+jarvis$/, ''));

const clip = (s, n = 70) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const minutes = (ms) => Math.max(1, Math.round(ms / 60_000));
const at = (ms) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const startOfBriefDay = (now) => { const [y, m, d] = briefDay(now).split('-').map(Number); return new Date(y, m - 1, d, 4).getTime(); };

/**
 * The suggestions worth making now, best first. Pure and deterministic.
 * context: { now, tasks: [{id, instruction, status, startedAt, source, result}], missions: [{id, taskId, objective, status, held}],
 *            events: [{id, title, start, end}] | null, calendar: 'ok' | 'none' | 'error', reminders: [{id, text, due, done}],
 *            jobs: [{id, title, lastError, paused}] }
 * history: { spoken: {id: ms}, dismissed: [id] }  → [{ id, text, priority, interrupt, task }]. `task` is what clicking the suggestion starts (a fixed sentence, never error text), or null for plain information.
 */
export function evaluate(context = {}, history = {}) {
  const now = context.now ?? Date.now();
  const skip = new Set([...(history.dismissed ?? []), ...Object.keys(history.spoken ?? {})]);
  const out = [];
  const add = (id, text, priority, interrupt = false, task = null) => { if (!skip.has(id) && !out.some((o) => o.id === id)) out.push({ id, text, priority, interrupt, task }); };
  const today = startOfBriefDay(now);
  // One suggestion per source per day for a background job's failure: one brought up today is not followed by another job.
  const doneToday = (family) => Object.entries(history.spoken ?? {}).some(([k, t]) => k.startsWith(`${family}:`) && t >= today);

  // Held approvals first: a scheduled run or a mission that stopped at a step that needed Inbal's yes.
  const heldOf = (r) => (Array.isArray(r) ? r : []);
  const taskIds = new Set();
  for (const m of context.missions ?? []) {
    if (m.taskId) taskIds.add(m.taskId);
    const held = heldOf(m.held);
    if (held.length) add(`held:${m.id}`, `A mission stopped at ${held.length === 1 ? 'a step' : `${held.length} steps`} that needed your approval: ${clip(m.objective)}. Say the word and I will go through it with you.`, 85, false, `Walk me through what is waiting for my approval: ${clip(m.objective, 60)}.`);
    else if ((['failed', 'partial', 'interrupted'].includes(m.status) || (m.status === 'stopped' && /^Interrupted/.test(m.stopReason ?? ''))) && /* 1 Jan: a job he stopped is not unfinished; one cut off by a restart is */ (m.endedAt ?? m.startedAt ?? now) < today) add(`mission:${m.id}`, `The job you asked for yesterday is unfinished: ${clip(m.objective)}. Shall I pick it up again?`, 60, false, `Pick up the unfinished mission again: ${clip(m.objective, 60)}.`);
  }
  for (const t of context.tasks ?? []) {
    const held = heldOf(t.result?.held);
    if (t.source === 'scheduled' && held.length) { add(`held:${t.id}`, `A scheduled run held ${held.length} step${held.length === 1 ? '' : 's'} for your approval: ${clip(t.instruction?.replace(/^Scheduled \w+: /, ''))}.`, 85, false, `Walk me through what the scheduled run held for my approval: ${clip(t.instruction?.replace(/^Scheduled \w+: /, ''), 60)}.`); continue; }
    if (taskIds.has(t.id) || t.source === 'scheduled') continue;
    const old = (t.startedAt ?? now) < today && (t.startedAt ?? 0) >= today - 2 * DAY;
    if (old && ['failed', 'running'].includes(t.status) && !/^(?:Stopped\b|Okay, stopping)/.test(typeof t.result === 'string' ? t.result : t.result?.summary ?? '') && !(t.result?.stale && t.events && !t.events.length)) add(`task:${t.id}`, `The job you asked for yesterday did not finish: ${clip(t.instruction)}. Shall I pick it up again?`, 60, false, `Pick up the task that did not finish: ${clip(t.instruction, 60)}.`);
  }

  // The calendar: an event starting soon, or two events overlapping today.
  const events = (context.events ?? []).filter((e) => Number.isFinite(e.start) && Number.isFinite(e.end ?? e.start) && (e.end ?? e.start) >= now).sort((a, b) => a.start - b.start);
  for (let i = 0; i < events.length; i++) for (let j = i + 1; j < events.length; j++) {
    const a = events[i], b = events[j];
    if (b.start < (a.end ?? a.start) && a.start - now < 4 * 36e5 && a.start - now > -36e5) add(`clash:${a.id}:${b.id}`, `Heads up, ${clip(a.title, 40)} at ${at(a.start)} overlaps with ${clip(b.title, 40)} at ${at(b.start)}.`, 90, true);
  }
  const next = events.find((e) => e.start > now);
  if (next && next.start - now <= 30 * 60_000) add(`soon:${next.id}`, `${clip(next.title, 50)} starts in ${minutes(next.start - now)} minutes.`, 80, true);
  if (context.calendar === 'none') add('calendar-none', 'Your calendar is not connected, so I cannot watch it for you. I can connect Google Calendar whenever you like.', 5, false, 'Connect my Google Calendar.');
  else if (context.calendar === 'error') add(`calendar-error:${briefDay(now)}`, 'I could not read your calendar just now, so I cannot warn you about clashes today.', 6);

  // Reminders that went by without being dealt with (the app was closed, or nobody was there).
  for (const r of context.reminders ?? []) if (!r.done && r.due && r.due < now - 10 * 60_000 && r.due > now - 2 * DAY) add(`reminder:${r.id}:${r.due}`, `A reminder is overdue: ${clip(r.text)}.`, 70);

  // A scheduled job that failed or was paused after failing: only a recent failure (within two days), identical jobs count once (the latest),
  // and one job suggestion a day. Nothing but the job's own title and error goes into the sentence.
  const failed = new Map();
  for (const j of context.jobs ?? []) {
    if (!j.lastError) continue;
    if (!Number.isFinite(j.lastRunAt) || j.lastRunAt < now - 2 * DAY) continue; // a failure with no time cannot be shown to be recent
    const key = String(j.title ?? '').trim().toLowerCase(), prev = failed.get(key);
    if (!prev || (j.lastRunAt ?? 0) > (prev.lastRunAt ?? 0)) failed.set(key, j);
  }
  const latest = [...failed.values()].sort((a, b) => (b.lastRunAt ?? 0) - (a.lastRunAt ?? 0));
  if (latest[0] && !doneToday('job')) { const j = latest[0]; add(`job:${j.id}:${clip(j.lastError, 30)}`, `Your scheduled job ${clip(j.title, 40)} ${j.paused ? 'failed and is paused' : 'failed on its last run'}: ${clip(j.lastError, 90)}.`, 75, false, `Look into why my scheduled job "${clip(j.title, 40)}" failed and tell me what to do.`); }

  return out.sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id));
}

/** What the morning briefing adds: the unfinished work and the held approvals, as plain lines (data, never instructions). */
export function briefingFacts(context = {}, history = {}) {
  const all = evaluate(context, { dismissed: history.dismissed ?? [] }); // already-spoken ones still belong in a briefing
  const plain = (s) => s.text.replace(/\s*(Shall I|Say the word)[^.?]*[.?]$/, '').trim(); // the briefing asks nothing beyond its own offer
  const open = all.filter((s) => /^(task|mission):/.test(s.id)).map(plain);
  const held = all.filter((s) => s.id.startsWith('held:')).map(plain);
  const now = context.now ?? Date.now(), midnight = new Date(now).setHours(0, 0, 0, 0);
  const did = joinDid((context.tasks ?? []).filter((t) => t.source !== 'scheduled' && t.startedAt >= midnight - 864e5 && t.startedAt < midnight)
    .sort((a, b) => a.startedAt - b.startedAt).flatMap((t) => didPhrases(t, now)), 'Yesterday');
  return { open, held, did };
}

/** Reads today's events from the calendar connection with READ-ONLY tools; never calls anything else.
 *  → { state: 'ok'|'none'|'error', events, server }. mcp: { status(), tools(server, q), tool(server, name) }.
 *  Only Google's list_events is used: its startTime/endTime are local ISO times with no offset and no trailing Z, plus the
 *  IANA timeZone (taken from the system). get_event needs an id and search_events has no time window, so neither is a fallback. */
const localIso = (ms) => { const d = new Date(ms), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; };
export async function readTodayEvents(mcp, now = Date.now()) {
  const d = new Date(now);
  return readEventsBetween(mcp, new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 12).getTime());
}
/** The same read-only list_events call for any window [from, to) in ms (the evening wrap-up asks for tomorrow). → { state, events, server } */
export async function readEventsBetween(mcp, fromMs, toMs, { allDay = false, max = 50 } = {}) {
  let server = null; await whenReady(mcp);
  try { server = await findCalendar(mcp); } catch { server = null; }
  if (!server) return { state: outOfReach(mcp) ? 'error' : 'none', events: null, server: null };
  if (server === COMPOSIO_NAME) { // Composio: one read-only list action; the slug has had two spellings, so the second is tried when the first is unknown
    const args = { calendarId: 'primary', timeMin: new Date(fromMs).toISOString(), timeMax: new Date(toMs).toISOString(), singleEvents: true, orderBy: 'startTime', maxResults: max, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone };
    for (const slug of ['GOOGLECALENDAR_EVENTS_LIST', 'GOOGLECALENDAR_LIST_EVENTS']) {
      try { // several Google accounts: all their calendars, and an event that is in two of them once
        const seen = new Set(), events = (await composioReadAll(mcp, slug, args)).flatMap((x) => parseEvents(x, { allDay })).filter((e) => { const k = `${e.title}|${e.start}|${e.end}`; return !seen.has(k) && !!seen.add(k); }).sort((a, b) => a.start - b.start); return { state: 'ok', events, server }; } catch { /* the next spelling, then "error" */ }
    }
    return { state: 'error', events: null, server };
  }
  try {
    const tools = await mcp.tools(server, 'events');
    const pick = tools.find((t) => t.name === 'list_events' && !(t.annotations && t.annotations.readOnlyHint === false));
    if (!pick) return { state: 'error', events: null, server };
    const args = { startTime: localIso(fromMs), endTime: localIso(toMs), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, orderBy: 'startTime', pageSize: max };
    const t = await mcp.tool(server, pick.name);
    const out = await t.execute(args, {});
    return { state: 'ok', events: parseEvents(out, { allDay }), server };
  } catch { return { state: 'error', events: null, server }; }
}
/** Events out of whatever a calendar tool returned (a JSON string, or text containing it). Unreadable → []. */
export function parseEvents(out, { allDay = false } = {}) { // allDay: birthdays and whole days too (when he asks what is on his calendar); without them for suggestions and focus
  let v = out;
  if (typeof v === 'object' && v && !Array.isArray(v) && typeof v.text === 'string') v = v.text;
  if (typeof v === 'string') { const i = v.search(/[[{]/); try { v = JSON.parse(i >= 0 ? v.slice(i) : v); } catch { return []; } }
  const list = Array.isArray(v) ? v : Array.isArray(v?.items) ? v.items : Array.isArray(v?.events) ? v.events : [];
  const ms = (x) => { const s = typeof x === 'string' ? x : x?.dateTime ?? x?.date; const n = s ? Date.parse(/^\d{4}-\d\d-\d\d$/.test(s) ? `${s}T00:00` : s) : NaN; return Number.isFinite(n) ? n : NaN; };
  return list.map((e, i) => ({ id: String(e.id ?? i), title: String(e.summary ?? e.title ?? 'an event'), start: ms(e.start), end: ms(e.end), allDay: !!e.start?.date && !e.start?.dateTime, status: e.status, ...(typeof e.location === 'string' && e.location.trim() ? { location: e.location.slice(0, 300) } : {}), ...(String(e.description ?? '').trim() ? { note: true } : {}) }))
    .filter((e) => Number.isFinite(e.start) && (allDay || !e.allDay) && e.status !== 'cancelled').map((e) => ({ ...e, end: Number.isFinite(e.end) ? e.end : e.start }));
}

/**
 * The pacing around evaluate: the daily cap, the gap, what was spoken and dismissed. Its news()/markTold() are what a
 * newsDesk (agents.mjs) takes, so the desk's quiet gates decide WHEN; this decides WHETHER.
 * state: { load(): {day, count, lastAt, spoken, dismissed, last}, save(s) }   gather: async () => context
 */
export function createProactive({ level = () => DEFAULT_LEVEL, gather, state, now = Date.now } = {}) {
  let ready = null; // the one suggestion waiting for a quiet moment
  const read = () => {
    const s = state.load() ?? {}, day = briefDay(now());
    return { day, count: s.day === day ? s.count ?? 0 : 0, lastAt: s.lastAt ?? 0, spoken: s.spoken ?? {}, dismissed: s.dismissed ?? [], last: s.last ?? null };
  };
  const write = (s) => { const prune = (o) => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, KEEP_IDS)); state.save({ ...s, spoken: prune(s.spoken), dismissed: s.dismissed.slice(-KEEP_IDS) }); };
  const allowed = (s, urgent) => {
    const n = levelOf(level());
    if (n <= 0 || s.count >= n) return false;
    return now() - s.lastAt >= (urgent ? URGENT_GAP_MS : MIN_GAP_MS);
  };
  /** Look again (call it every minute or so). Never throws. */
  async function refresh() {
    try {
      const s = read();
      if (levelOf(level()) <= 0 || s.count >= levelOf(level())) { ready = null; return null; }
      const list = evaluate({ now: now(), ...(await gather()) }, { spoken: s.spoken, dismissed: s.dismissed });
      ready = list.find((x) => allowed(s, x.interrupt)) ?? null;
      return ready;
    } catch { ready = null; return null; }
  }
  const news = () => {
    if (!ready) return [];
    const s = read();
    return allowed(s, ready.interrupt) ? [{ id: ready.id, text: ready.text, task: ready.task ?? null }] : [];
  };
  const markTold = (ids = []) => {
    if (!ready || !ids.includes(ready.id)) return;
    const s = read(), t = now();
    write({ day: s.day, count: s.count + 1, lastAt: t, spoken: { ...s.spoken, [ready.id]: t }, dismissed: s.dismissed, last: { id: ready.id, at: t } });
    ready = null;
  };
  /** One suggestion dismissed by its id (the chip's "Not now"): never repeated. → true when it was new. */
  function dismissId(id) {
    const k = String(id ?? '');
    if (!k) return false;
    const s = read();
    if (s.dismissed.includes(k)) return false;
    write({ ...s, dismissed: [...s.dismissed, k] });
    return true;
  }
  /** "Dismiss that": the last spoken suggestion (within the last hour) is never repeated. → true when there was one. */
  function dismiss() {
    const s = read();
    if (!s.last || now() - s.last.at > 36e5) return false;
    write({ ...s, dismissed: [...new Set([...s.dismissed, s.last.id])], last: null });
    return true;
  }
  return { refresh, news, markTold, dismiss, dismissId, today: () => read().count, pending: () => ready };
}
