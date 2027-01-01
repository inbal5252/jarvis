// Focus blocks, the quiet part: "focus for 45 minutes", "focus mode on/off", "end focus" (a whole-utterance phrase route, no model call) and
// the state behind it. While a block runs, proactive suggestions and spoken notifications are held, not dropped: the desks keep their items
// and say them after the block, and what waited is counted in one line ("While you were focused: 2 things"). Exceptions that still get through: a
// message from his own authenticated phone channel marked urgent, and a reminder he flagged important. The state is persisted (load/save), so a
// restart resumes the remaining time, or ends an expired block with its summary. Only kinds and ids are kept, never the words of a notification.
// focus.mjs (the distraction nudges) is separate and still runs on top of this where the hands helper exists.
export const MIN_MINUTES = 0.25, MAX_MINUTES = 240, DEFAULT_MIN = 25, DEFAULT_ON_MIN = 120, MAX_QUEUE = 50, MAX_SKIP = 20, MAX_HELD = 20;

// Any length he asks for, from 15 seconds ("focus for 30 seconds" was made 5 minutes on 25 December): whole minutes from one minute up.
export const fitMinutes = (x) => { const v = Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, Number(x) || DEFAULT_MIN)); return v >= 1 ? Math.round(v) : Math.round(v * 60) / 60; };
/** 0.5 → "30 seconds", 25 → "25 minutes". */
export const lengthWords = (m) => (m < 1 ? `${Math.round(m * 60)} seconds` : `${m} minute${m === 1 ? '' : 's'}`);
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

// ---- durations and the phrase route
const WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, 'forty five': 45, forty: 40, fifty: 50, sixty: 60, ninety: 90 };
const NUM = `\\d+(?:\\.\\d+)?|${Object.keys(WORDS).sort((a, b) => b.length - a.length).join('|')}`;
const UNIT = new RegExp(`\\b(${NUM})\\s*(hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\\b(?:\\s+and a half)?`, 'g');
/** "45 minutes", "an hour and a half", "half an hour", "1 hour 30 minutes" → minutes, or null. */
export function parseDuration(text) {
  const t = String(text ?? '').toLowerCase().replace(/[,]/g, ' ').replace(/\bthe next\b/, 'an').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  let total = 0, any = false;
  if (/^half an hour$|^half hour$|^a half hour$/.test(t)) return 30;
  for (const m of t.matchAll(UNIT)) {
    const n = /^\d/.test(m[1]) ? parseFloat(m[1]) : WORDS[m[1]], hours = /^h/.test(m[2]);
    total += hours ? n * 60 : /^s/.test(m[2]) ? n / 60 : n; any = true;
    if (/and a half$/.test(m[0]) && hours) total += 30;
  }
  if (!any) { const bare = /^(an|a|one) hour$/.test(t); return bare ? 60 : null; }
  return total > 0 ? (total < 1 ? Math.round(total * 60) / 60 : Math.round(total)) : null;
}

const LEAD = /^(?:(?:hey|ok|okay) )?(?:jarvis\s*[,.:!]?\s*)?(?:please\s*[,.:!]?\s*)?/i;
const tidy = (text) => String(text ?? '').replace(/\s+/g, ' ').trim().replace(/^[\s,.:!]+/, '').replace(LEAD, '').replace(LEAD, '').replace(/[,\s]+please[.!]?$/i, '').replace(/[.!]+$/, '').trim();
const START_FOR = /^(?:(?:start|begin|do|have|set|run)\s+(?:a|an|me a|us a)\s+)?focus(?:\s+(?:block|session|time|mode))?\s+for\s+(.+?)(?:\s+(?:on|while i(?:['’]?m| am)?|so i can|to)\s+(.+))?$/i; // 1 Jan: \"for two hours while I draft my study plan\" keeps the task
const START_TASK = /^focus on (.+?) for (.+)$/i;
const START_BLOCK = /^(?:start|begin|do|have|set up|run) (?:a|an) focus (?:block|session)$/i;
const START_MODE = /^(?:focus mode on|(?:turn|switch) on focus mode|(?:turn|switch) focus mode on|(?:start|begin|enable|activate) focus mode|(?:go|get) into focus mode)$/i;
const END = /^(?:(?:end|stop|finish|cancel|exit|quit|leave) (?:the |my )?focus(?: (?:mode|block|session|time))?|focus mode off|(?:turn|switch) off focus mode|(?:turn|switch) focus mode off|(?:im|i am) done (?:focusing|with focus(?: mode)?))$/i;
const CAL_ON = /^(?:(?:use|follow|watch) my calendar for focus (?:blocks|time)|(?:turn|switch) on calendar focus(?: blocks)?|(?:turn|switch) calendar focus(?: blocks)? on)$/i;
const CAL_OFF = /^(?:(?:stop|dont|do not) (?:using|use) my calendar for focus (?:blocks|time)|(?:turn|switch) off calendar focus(?: blocks)?|(?:turn|switch) calendar focus(?: blocks)? off)$/i;

/** The whole utterance as a focus command: { kind: 'start', minutes, task, open? } | { kind: 'end' } | { kind: 'calendar', on } | null. */
export function parseFocusCommand(text) {
  const t = tidy(text), plain = t.replace(/['’]/g, '');
  if (!t || t.length > 140 || t.endsWith('?')) return null;
  let m;
  if ((m = START_FOR.exec(t))) { const minutes = parseDuration(m[1]); return minutes ? { kind: 'start', minutes, task: clip(m[2], 120) } : null; }
  if ((m = START_TASK.exec(t))) { const minutes = parseDuration(m[2]); return minutes ? { kind: 'start', minutes, task: clip(m[1], 120) } : null; }
  if (START_BLOCK.test(t)) return { kind: 'start', minutes: DEFAULT_MIN, task: '' };
  if (START_MODE.test(t)) return { kind: 'start', minutes: DEFAULT_ON_MIN, task: '', open: true };
  if (END.test(plain)) return { kind: 'end' };
  if (CAL_ON.test(plain)) return { kind: 'calendar', on: true };
  if (CAL_OFF.test(plain)) return { kind: 'calendar', on: false };
  return null;
}

// ---- calendar blocks
/** An event happening now whose title has the word "focus" (and that he did not end early): { eventId, until } or null. events: parseEvents()' list. */
export function focusEventNow(events, now = Date.now(), { skip = [] } = {}) {
  for (const e of Array.isArray(events) ? events : []) {
    if (!e || !Number.isFinite(e.start) || !Number.isFinite(e.end ?? e.start)) continue;
    const end = e.end ?? e.start;
    if (e.start > now || end <= now || skip.includes(e.id) || !/\bfocus\b/i.test(String(e.title ?? ''))) continue;
    return { eventId: String(e.id), until: Math.min(end, now + MAX_MINUTES * 60_000) };
  }
  return null;
}

// ---- what waited
const KINDS = [['agent', 'helper report'], ['mission', 'mission update'], ['reminder', 'reminder'], ['message', 'message']];
const phrase = (n, name) => (n === 1 ? `${/^[aeiou]/.test(name) ? 'an' : 'a'} ${name}` : `${n} ${name}s`);
/** "While you were focused: 3 things: 2 helper reports and a reminder." ('' when nothing waited). */
export function summaryLine(queue) {
  const q = Array.isArray(queue) ? queue : [];
  if (!q.length) return '';
  const parts = KINDS.map(([k, name]) => [q.filter((x) => x.kind === k).length, name]).filter(([n]) => n > 0).map(([n, name]) => phrase(n, name));
  const other = q.filter((x) => !KINDS.some(([k]) => k === x.kind)).length;
  if (other) parts.push(phrase(other, 'notification'));
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0];
  return `While you were focused: ${q.length} thing${q.length === 1 ? '' : 's'}: ${list}.`;
}

/** Is this one of the two things that may still break through a block? */
export const isUrgent = (item) => !!item && ((item.kind === 'message' && item.channel === 'phone' && item.authenticated === true && item.urgent === true) || (item.kind === 'reminder' && item.important === true));

const num = (v) => (Number.isFinite(v) ? v : null);
function sane(raw) {
  const b = raw?.block;
  const block = b && num(b.until) && num(b.startedAt) ? { startedAt: b.startedAt, until: b.until, minutes: num(b.minutes) ?? Math.max(1, Math.round((b.until - b.startedAt) / 60_000)), task: clip(b.task, 120), source: b.source === 'calendar' ? 'calendar' : 'voice', ...(b.eventId ? { eventId: String(b.eventId) } : {}) } : null;
  const queue = (Array.isArray(raw?.queue) ? raw.queue : []).filter((x) => x && typeof x.kind === 'string').slice(0, MAX_QUEUE).map((x) => ({ kind: clip(x.kind, 20), id: clip(x.id, 60) }));
  const skip = (Array.isArray(raw?.skip) ? raw.skip : []).map((x) => clip(x, 120)).filter(Boolean).slice(-MAX_SKIP);
  // Scheduled notices that waited (his own reminders' text, kept on this computer only until the block ends), and how many came after the cap.
  const held = (Array.isArray(raw?.held) ? raw.held : []).filter((x) => typeof x === 'string' && x).map((x) => clip(x, 300)).slice(0, MAX_HELD);
  return { block, queue, skip, held, heldMore: Number.isInteger(raw?.heldMore) && raw.heldMore > 0 ? raw.heldMore : 0 };
}

/** load(): the saved { block, queue, skip } or null; save(state). */
export function createFocusQuiet({ load = () => null, save = () => {}, now = Date.now } = {}) {
  let st;
  try { st = sane(load()); } catch { st = sane(null); }
  const persist = () => { try { save({ block: st.block, queue: st.queue, skip: st.skip, held: st.held, heldMore: st.heldMore }); } catch { /* never breaks */ } };
  const active = () => !!st.block && now() < st.block.until;
  const mins = (ms) => Math.max(1, Math.ceil(ms / 60_000));

  function finish(why) {
    const b = st.block;
    if (!b) return null;
    const queue = st.queue, sum = summaryLine(queue);
    const minutes = why === 'early' ? Math.max(0, Math.round((now() - b.startedAt) / 60_000)) : b.minutes;
    if (why === 'early' && b.source === 'calendar' && b.eventId) st.skip = [...st.skip.filter((x) => x !== b.eventId), b.eventId].slice(-MAX_SKIP);
    st.block = null; st.queue = [];
    persist();
    const rest = sum || 'Nothing came in while you were focused.';
    const line = why === 'time' ? `Your ${minutes < 1 ? lengthWords(minutes) : `${minutes}-minute`} focus block is done. ${rest}`
      : why === 'expired' ? (sum ? `Your focus block ended while I was away. ${sum}` : '')
        : `Focus ended after ${minutes} minute${minutes === 1 ? '' : 's'}. ${rest}`;
    return { ended: true, ...(why === 'expired' ? { expired: true } : {}), why, minutes, queue, line, source: b.source, task: b.task };
  }

  return {
    active,
    block: () => (st.block ? { ...st.block } : null),
    queue: () => st.queue.map((x) => ({ ...x })),
    skip: () => [...st.skip],
    /** A new block (replacing one running). Voice blocks are 5 to 240 minutes; a calendar block runs until its event's end. */
    start({ minutes, task = '', source = 'voice', eventId, until } = {}) {
      const t = now();
      let m, end;
      if (source === 'calendar' && Number.isFinite(until)) { end = Math.min(until, t + MAX_MINUTES * 60_000); m = Math.max(1, Math.round((end - t) / 60_000)); }
      else { m = fitMinutes(minutes); end = t + Math.round(m * 60_000); }
      st.block = { startedAt: t, until: end, minutes: m, task: clip(task, 120), source: source === 'calendar' ? 'calendar' : 'voice', ...(eventId ? { eventId: String(eventId) } : {}) };
      persist();
      return { ...st.block };
    },
    /** The running block when this start is the same one asked again within a minute (the tool and the phrase route both heard it); else null. */
    repeatOf({ minutes, task = '', source = 'voice' } = {}) {
      const b = st.block;
      if (!b || !active() || source !== 'voice' || b.source !== 'voice' || now() - b.startedAt >= 60_000) return null;
      const m = fitMinutes(minutes);
      return m === b.minutes && clip(task, 120) === b.task ? { ...b } : null;
    },
    label() { return active() ? (st.block.until - now() < 60_000 ? `Focus · ${Math.max(0, Math.ceil((st.block.until - now()) / 1000))} sec left` : `Focus · ${mins(st.block.until - now())} min left`) : ''; },
    /** Should this notification wait? true = held (and counted for the summary), false = deliver it now. */
    hold(item) {
      if (!active() || isUrgent(item)) return false;
      const key = `${clip(item?.kind, 20) || 'other'}`, id = clip(item?.id, 60) || `n${st.queue.length}`;
      if (!st.queue.some((x) => x.kind === key && x.id === id) && st.queue.length < MAX_QUEUE) { st.queue.push({ kind: key, id }); persist(); }
      return true;
    },
    /** A notice's words that must wait for the end of the block (persisted; past MAX_HELD only the count is kept). false when no block runs. */
    holdText(text) {
      if (!active()) return false;
      if (st.held.length < MAX_HELD) st.held.push(clip(text, 300)); else st.heldMore++;
      persist();
      return true;
    },
    /** What waited, once: { lines, more }. */
    takeText() { const out = { lines: st.held, more: st.heldMore }; st.held = []; st.heldMore = 0; if (out.lines.length || out.more) persist(); return out; },
    end: (why = 'early') => finish(why),
    /** Time is up? → the end (once), else null. */
    tick() { return st.block && now() >= st.block.until ? finish('time') : null; },
    /** At launch: a block still running carries on with the remaining time; an expired one ends now, with what it held. */
    resume() {
      if (!st.block) return null;
      return active() ? { resumed: true, block: { ...st.block } } : finish('expired');
    },
  };
}
