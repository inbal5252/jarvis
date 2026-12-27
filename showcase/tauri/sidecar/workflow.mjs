// Workflow recording (wave 5, T10): "watch me and learn morning check" … he does it … "stop recording". While recording, the front app,
// window title and page address are noted every few seconds (no screenshots, nothing from private windows, nothing typed); the changes
// become the steps of a voice macro (macros.mjs) of the same name, which he can run by saying it. Stops by itself after MAX_MS.
const LEAD = '^\\s*(?:(?:hey\\s+)?jarvis[,.]?\\s+)?(?:please\\s+)?';
export const START_RE = new RegExp(`${LEAD}(?:watch\\s+me\\s+and\\s+learn|(?:start\\s+)?record(?:ing)?\\s+(?:a\\s+|my\\s+)?(?:workflow|routine|macro))\\s+(?:called\\s+|named\\s+)?["“]?(.{3,40}?)["”]?\\s*[.!]?\\s*$`, 'i');
export const STOP_RE = new RegExp(`${LEAD}(?:stop|end|finish|done)\\s+(?:the\\s+)?(?:recording|watching|learning)(?:\\s+(?:the\\s+)?(?:workflow|routine|macro))?\\s*[.!]?\\s*$|${LEAD}(?:that'?s\\s+it|i'?m\\s+done)\\s*,?\\s*(?:stop\\s+recording)?\\s*[.!]?\\s*$`, 'i');
export const MAX_MS = 10 * 60_000, EVERY_MS = 2500, MAX_SEEN = 60, MAX_STEPS = 8;

/** A page address fit to keep: no fragment, and no query unless it is short and holds nothing that looks like a sign-in or a token. */
export function safeUrl(url) {
  let u;
  try { u = new URL(url); } catch { return String(url).split(/[?#]/)[0].slice(0, 300); }
  const q = u.search, keep = q && q.length <= 80 && !/token|key|auth|code|sess|sig|pass|secret|sso|login|otp|jwt/i.test(q);
  return `${u.origin}${u.pathname}${keep ? q : ''}`.slice(0, 300);
}

/** The noted windows → macro steps: one per change of app or page, repeats folded, at most MAX_STEPS. */
export function stepsFrom(seen) {
  const out = [];
  let last = '';
  for (const s of seen) {
    let host = '';
    try { host = s.url ? new URL(s.url).host.replace(/^www\./, '') : ''; } catch { host = ''; }
    const key = host ? `url:${host}${s.url ? new URL(s.url).pathname : ''}` : `app:${s.app}:${s.title ?? ''}`;
    if (key === last) continue;
    last = key;
    const step = s.url ? `open ${safeUrl(s.url)}${s.app ? ` in ${s.app}` : ''}` : `switch to ${s.app}${s.title ? ` (the window “${String(s.title).slice(0, 60)}”)` : ''}`;
    if (out.at(-1) !== step) out.push(step);
  }
  // Long recordings keep the first steps and the last one (where he ended up).
  return out.length <= MAX_STEPS ? out : [...out.slice(0, MAX_STEPS - 1), out.at(-1)];
}

export function createWorkflowRecorder({ front, isPrivate = () => false, save, note = () => {}, log = () => {}, everyMs = EVERY_MS, maxMs = MAX_MS } = {}) {
  let rec = null; // { name, seen, timer, stopTimer, at }
  const on = () => !!rec;
  async function tick() {
    if (!rec) return;
    const f = await front().catch(() => null);
    if (!f || !f.app || isPrivate(f)) return;
    if (/^(roamies|jarvis)$/i.test(f.app)) return; // Jarvis's own panel is not a step
    const s = { app: f.app, title: f.title ?? '', url: f.url ?? '' }, prev = rec.seen.at(-1);
    if (prev && prev.app === s.app && prev.title === s.title && prev.url === s.url) return;
    if (rec.seen.length < MAX_SEEN) rec.seen.push(s);
  }
  function start(name) {
    if (rec) { note(`I'm already recording “${rec.name}”. Say "stop recording" first.`); return false; }
    rec = { name, seen: [], at: Date.now() };
    rec.timer = setInterval(() => { void tick(); }, everyMs); rec.timer.unref?.();
    rec.stopTimer = setTimeout(() => { stop('time').then((r) => note(r.say), () => note('I could not save that recording.')); }, maxMs); rec.stopTimer.unref?.();
    void tick();
    try { log('workflow_record', { on: true }); } catch { /* best effort */ }
    return true;
  }
  async function stop(why = 'voice') {
    if (!rec) return { say: "I'm not recording anything." };
    const r = rec;
    clearInterval(r.timer); clearTimeout(r.stopTimer);
    await tick().catch(() => {}); // where he ended up, before the recording closes
    if (rec !== r) return { say: "I'm not recording anything." }; // stopped twice at once
    rec = null;
    const steps = stepsFrom(r.seen);
    try { log('workflow_record', { on: false, why, seen: r.seen.length, steps: steps.length }); } catch { /* best effort */ }
    if (!steps.length) return { say: `I didn't see you use any app or page, so I saved nothing for “${r.name}”.` };
    const res = await save(r.name, steps);
    return { say: `${why === 'time' ? 'Recording stopped after 10 minutes. ' : ''}${res}${steps.length ? ` The steps: ${steps.map((s, i) => `${i + 1}. ${s.replace(/https?:\/\/(?:www\.)?([^/\s]+)\S*/, '$1')}`).join(' ')}` : ''}` };
  }
  return { on, start, stop };
}
