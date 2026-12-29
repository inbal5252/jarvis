// Jarvis rings his iPhone. An iPhone web app cannot ring like a phone call (Apple keeps that for App Store apps), so ringing is: a notification
// every 12 seconds for 48 seconds, or a ringing screen when the app is open. Pressing it opens the app, "Answer" starts a call, and Jarvis speaks first.
// Nobody answered: one line stays on Home ("You missed my call"), and Instinct, which can make real calls, is asked once to phone him.
// By himself he rings only when Inbal is away from the Mac, for a question that is waiting for his yes, between 8:00 and 22:00, a few times a day.
import { DURATION, parseSpan } from './timers.mjs';
import { clip, tidy } from './phrases.mjs';

export const RING = { every: 12_000, times: 4, wait: 25_000, away: 4 * 60_000, gap: 15 * 60_000, perDay: 6, from: 8, to: 22, bell: 31_000, bells: 2 }; // bell: his ringtone lasts 30 seconds, and nothing else may make a sound over it
const CALL = /\b(?:call|ring|phone) me\b|\bgive me a (?:call|ring)\b/i;
const DONE = /\b(?:when|once|as soon as|after) (?:(.+?) (?:is|are|has|have|gets?|[’']s|[’']re)(?: been)? (?:done|finished|ready|complete[d]?|over)|(.+?) (?:finish(?:es)?|ends?|completes?)|you(?: are|[’']re)? (?:done|finished))\b/i;
const CLOCK = /\b(?:at|every(?: ?day| morning| evening)? at|by) (\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.|o'?clock)?\b/i;
const NEED = /\b(?:if|when|whenever) (?:you|jarvis) (?:need|want|have a question for|have something for) ?(?:me|my (?:ok|okay|yes|help))?\b|\bif (?:there is|there[’']s|something is|anything is) .*(?:important|urgent|wrong)\b/i;

/** The next time a clock time comes round. A bare "at 8" is the next 8 o'clock that makes sense: morning words, evening words, else whichever comes first from 7 to 22. */
export function nextClock(h, m, ap, { now = Date.now(), text = '' } = {}) {
  let hour = h; const a = String(ap ?? '').toLowerCase().replace(/\./g, ''); if (hour > 23 || m > 59) return null;
  const pm = a === 'pm' || (!a.startsWith('a') && /\b(?:evening|tonight|afternoon)\b/i.test(text)), am = a === 'am' || /\bmorning\b/i.test(text);
  if (pm && hour < 12) hour += 12; if (am && hour === 12) hour = 0;
  const at = (hh, plus = 0) => { const d = new Date(now); d.setDate(d.getDate() + plus); d.setHours(hh, m, 0, 0); return d.getTime(); };
  const day = /\btomorrow\b/i.test(text) ? 1 : 0; if (day) return { at: at(hour, 1), hour };
  if (!pm && !am && hour < 12 && hour > 0) { const c = [at(hour), at(hour + 12), at(hour, 1)].filter((t) => t > now && new Date(t).getHours() >= 7 && new Date(t).getHours() <= 22)[0]; if (c) return { at: c, hour: new Date(c).getHours() }; }
  const t = at(hour); return { at: t > now ? t : at(hour, 1), hour };
}
// A call that comes back every day, however he asks for it: "call me every morning", "set up a daily call at 8", "I want a daily call briefing".
const DAILY = /\b(?:daily|every ?(?:single )?day|each day|(?:every|each) (?:morning|evening|night)|every weekday|on weekdays|(?:morning|evening) call)\b/i;
const NOUN = /^(?:i (?:want|need|would like|[’']?d like)(?: (?:you|jarvis) to)?|(?:can|could) i (?:have|get)|give|get|set(?: ?up)?|schedule|make|start|turn on|add|create|do|change|move|let[’']?s (?:do|have|set up)|put|switch)\b.*\bcalls?\b/i;
const OTHER = /\bcalls? (?:with|to|for|from) (?!me\b|my (?:daily |morning )?brief|the brief|a brief|\d|\w+ing\b)/i; // "a daily call with Erez" is his calendar's business
const TEST = /^(?:(?:make|do|start|try|run|give me|place) )?(?:me )?(?:a |the |your )?test (?:phone )?call(?: (?:me|to me|to my i?phone|now))?$|^(?:call|ring|phone) my (?:i?phone|cell|mobile)(?: (?:now|right now))?$|^test (?:the |your |my )?(?:phone )?(?:calls?|calling|ringtone|ringing|ring)$/i;
const DAILY_OFF = /^(?:stop|cancel|turn off|delete|remove|end) (?:my |the |that |your )?(?:daily|morning|evening|every ?day)(?: briefing| phone)? calls?(?: briefing)?$/i;
const ASKED = /^(?:when|what time)\b.*\b(?:call(?:ing)? me|(?:daily|next|morning) call)\b/i;
/** Sunday to Thursday in Israel, Monday to Friday elsewhere. */
export const weekdays = () => { try { return /Jerusalem|Tel_Aviv|Israel/.test(new Intl.DateTimeFormat().resolvedOptions().timeZone) ? [0, 1, 2, 3, 4] : [1, 2, 3, 4, 5]; } catch { return [1, 2, 3, 4, 5]; } };
/** The next time it is hh:mm on one of `days` (none: every day). */
export function nextDaily(time, days = null, now = Date.now()) { const [h, m] = String(time).split(':').map(Number), d = new Date(now); d.setHours(h, m, 0, 0); for (let i = 0; i < 9 && (d.getTime() <= now || (days?.length && !days.includes(d.getDay()))); i++) { d.setDate(d.getDate() + 1); d.setHours(h, m, 0, 0); } return d.getTime(); }
function daily(t, { now, brief, about }) {
  const c = CLOCK.exec(t) ?? /\b(?:to |for )?(\d{1,2})(?::(\d{2}))? ?(am|pm|a\.m\.|p\.m\.|o'?clock)\b/i.exec(t) ?? /\b(?:to|for) (\d{1,2})(?::(\d{2}))?()$/i.exec(t) ?? /\b(\d{1,2}):(\d{2})()\b/.exec(t), late = /\b(?:evening|night|tonight)\b/i.test(t);
  let h = c ? Number(c[1]) : late ? 19 : 8; const m = c ? Number(c[2] ?? 0) : 0, ap = String(c?.[3] ?? '').toLowerCase().replace(/\./g, ''); if (h > 23 || m > 59) return null;
  // A bare "at 8" for something daily is the morning, unless he says evening; "at 3" is the afternoon.
  if (ap === 'pm' || (!ap.startsWith('a') && (late || (h > 0 && h < 5)))) { if (h < 12) h += 12; } else if (ap === 'am' && h === 12) h = 0;
  const time = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`, days = /\bweekdays?\b/i.test(t) ? weekdays() : null;
  return { kind: 'at', at: nextDaily(time, days, now), daily: time, days, brief: brief || !about, about, ...(c ? {} : { guess: true }) };
}
/** "call me …" → { kind: 'now' | 'at' | 'done' | 'needOn' | 'needOff' | 'cancel', … } or null (also for "call me Inbal"). */
export function parseCallMe(said, { now = Date.now() } = {}) {
  const t = tidy(said); if (!t || t.length > 200) return null;
  if (/^(?:don[’']?t|do not|stop|never) (?:call(?:ing)?|ring(?:ing)?|phon(?:e|ing)) me\b/i.test(t)) return { kind: 'needOff' };
  if (/^(?:cancel|forget|delete|remove) (?:the|my|that|all(?: the| my)?) (?:phone )?calls?(?: you (?:planned|were going to make))?$/i.test(t)) return { kind: 'cancel' };
  if (DAILY_OFF.test(t)) return { kind: 'dailyOff' }; if (ASKED.test(t)) return { kind: 'when' };
  if (TEST.test(t)) return { kind: 'now', brief: false, about: 'This is the test call you asked for' };
  if (!CALL.test(t)) return NOUN.test(t) && DAILY.test(t) && !OTHER.test(t) ? daily(t, { now, brief: true, about: null }) : null;
  const brief = /\bbrief(?:ing)?\b|\bmorning (?:update|report)\b/i.test(t), rest = t.replace(CALL, ' ').replace(/\s+/g, ' ').trim();
  const about = /\b(?:about|to (?:tell|remind) me(?: to| about| that)?|and (?:say|tell me|remind me(?: to)?)) (.+?)(?= (?:at|in|every|tomorrow|tonight|when|once)\b|$)/i.exec(t)?.[1]?.trim() || null;
  // "Open Google Docs and call me when you're done": the job is the first half, and it still has to be done (25 December: only "I will call you" was said).
  if (DONE.test(t)) { const task = t.split(/\s*,?\s*(?:and then |then |and )?(?:call|ring|phone) me\b/i)[0].trim(); return { kind: 'done', what: clip((DONE.exec(t)[1] ?? DONE.exec(t)[2] ?? '').replace(/^(?:the|my|that|this|it)\b ?/i, ''), 60) || null, ...(task.split(' ').length >= 2 ? { task } : {}) }; }
  if (NEED.test(t)) return { kind: 'needOn' };
  if (DAILY.test(t)) { const said = about && /^(?:my |the |a )?(?:daily |morning )?brief/i.test(about) ? null : about, d = daily(t, { now, brief: brief || !said, about: said }); if (d) return d; }
  const c = CLOCK.exec(t);
  if (c) { const n = nextClock(Number(c[1]), Number(c[2] ?? 0), c[3], { now, text: t }); if (n) return { kind: 'at', at: n.at, daily: /\bevery ?(?:day|morning|evening|night)\b|\bdaily\b/i.test(t) ? `${String(n.hour).padStart(2, '0')}:${String(Number(c[2] ?? 0)).padStart(2, '0')}` : null, brief, about }; }
  const inn = new RegExp(`\\bin (${DURATION})`, 'i').exec(t); if (inn) { const ms = parseSpan(inn[1]); if (ms) return { kind: 'at', at: now + ms, daily: null, brief, about }; }
  if (!rest || brief || about || /^(?:now|right now|on my (?:i?phone|cell|mobile)|back|please|with (?:the|my) .+)$/i.test(rest)) return { kind: 'now', brief, about };
  return null;
}
const hm = (t) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const dayOf = (t) => new Date(t).toLocaleDateString('en-CA');

/**
 * createCallMe({ config, save(), push({ title, body, ring }) -> how many phones took it, speak(prompt) (his iPhone hears it, in a call), brief() -> the briefing's prompt,
 *   asks() -> [{ id, text, choices, at }], choose(id, value) -> bool, waiting() -> [{ id, title }], idle() -> ms since he touched the Mac, quiet() -> bool, backup(line) -> asks Instinct, who(), changed(), log, now })
 */
export function createCallMe({ config, save = () => {}, push, speak, brief = async () => null, answered = () => {}, active = () => true, asks = () => [], choose = () => false, waiting = () => [], idle = async () => 0, quiet = () => false, away = () => false, still0 = () => null, backup = async () => {}, tone = async () => false, hasTone = () => false, hush = async () => {}, tel = null, onCall = () => false, tellCall = () => {}, held = () => [], taken = () => {}, who = () => 'the user', changed = () => {}, log = () => {}, now = Date.now, limits = RING }) {
  let ring = null, missed = null, timer = null, seq = 0, done = [], lastWork = 0; const told = new Map(); let fresh = []; // fresh: big news he has not heard yet
  // told: what he was already rung about
  const plans = () => (Array.isArray(config.callPlans) ? config.callPlans : []);
  const view = () => ({ ring: ring?.state === 'ringing' && !ring.linphone ? { id: ring.id, why: ring.why } : null, missed: missed ? { why: missed.why, at: missed.at } : null });
  const over = (state) => { clearTimeout(timer); timer = null; if (ring) { if (ring.bell && state !== 'missed') void Promise.resolve(hush()).catch(() => {}); ring.phone?.cancel();  log('call_me', { event: state, kind: ring.kind }); ring = state === 'answered' ? { ...ring, state } : null; } changed(); };

  /** Starts ringing. kind: 'asked' | 'plan' | 'done' | 'need'. line: what he says when it is answered. */
  async function start({ kind, why, line = null, briefing = false, askId = null }) {
    if (ring?.state === 'ringing') return { ok: false, say: 'I am already calling your phone.' };
    const me = ring = { id: `r${++seq}-${now().toString(36)}`, kind, why: clip(why, 90), line, briefing, askId, state: 'ringing' }; missed = null; changed();
    // Gather the briefing while the phone rings. Answering must never wait for weather or a connected calendar.
    if (briefing) me.brief = Promise.resolve().then(brief).catch(() => null).then((value) => { me.briefReady = true; return value; });
    const miss = (title = 'You missed a call from Jarvis') => { const m = { why: me.why, line: me.line, briefing: me.briefing, kind: me.kind, at: now() }; over('missed'); missed = m; changed(); void push({ title, body: me.why }).catch(() => {}); if (kind !== 'done' && config.callBackup !== false) void backup(me.why).catch(() => {}); };
    // With the phone line switched on (phoneline.mjs) he rings there and nowhere else: the app shows no ringing of its own (it once rang in both, and answering in the
    // app hung up the phone). A line that is just coming back gets a few seconds; when it can't ring at all, one notification says what it was about.
    if (tel?.on) {
      me.linphone = true; changed(); for (const t0 = Date.now(); !tel.ready && Date.now() - t0 < (limits.lineBack ?? 8000) && ring === me;) await new Promise((r) => { setTimeout(r, 200).unref?.(); });
      if (ring !== me) return { ok: true, sent: 1 }; if (!tel.ready) { log('call_me', { event: 'no_line', kind }); miss('I could not ring you'); return { ok: false, sent: 0, say: 'The phone line has no connection right now, so I can’t ring you. Look at Phone line under Calls.' }; }
      const c = me.phone = tel.ring({ onAnswer: () => { if (ring === me && me.state === 'ringing') { me.phone = null; void act({ id: me.id, do: 'answer' }); } } }); log('call_me', { event: 'ring', kind, line: true });
      const end = (x) => { if (ring !== me || me.state !== 'ringing') return; me.phone = null; if (x === 'declined') over('declined'); else if (x !== 'answered') miss(x === 'missed' || x === 'busy' ? undefined : 'I could not ring you'); };
      const r = await Promise.race([c.result, new Promise((res) => { setTimeout(res, limits.lineTry ?? 2500, 'rings').unref?.(); })]); if (r === 'rings') void c.result.then(end); else end(r); return { ok: true, sent: 1 };
    }
    return app();
    async function app() {
    // His ringtone when he has one; else a notification every few seconds.
    const knock = (quiet = false) => Promise.resolve(push({ title: 'Incoming call from Jarvis', body: `${me.why}. Tap here to answer.`, ring: me.id, ...(quiet ? { quiet: true } : {}) })).catch(() => 0), chime = () => Promise.resolve(tone()).then((r) => r === true, () => false);
    // With his ringtone: the ringtone (Bark) first, then Jarvis's own notification, without a sound of its own, on top of it. Pressing Jarvis's own opens
    // the Jarvis app at once; Bark's goes through Bark and Shortcuts first, which takes about ten seconds. The newest notification is the one on top.
    const onTop = () => new Promise((r) => { setTimeout(r, limits.lead ?? 1500).unref?.(); }).then(() => (ring === me && me.state === 'ringing' ? knock(true) : 0));
    me.bell = await chime(); const sent = me.bell ? 1 : await knock(); if (me.bell) void onTop();
    log('call_me', { event: 'ring', kind, sent, bell: me.bell }); let n = 1; const times = me.bell ? limits.bells ?? 2 : limits.times, every = me.bell ? limits.bell ?? 31_000 : limits.every;
    if (ring !== me) { if (me.bell) void Promise.resolve(hush()).catch(() => {}); return { ok: true, sent }; }
    const next = () => { timer = setTimeout(() => {
      if (ring !== me || me.state !== 'ringing') return;
      if (n++ >= times) { miss(); return; }
      if (me.bell) void chime().then((ok) => { if (ring === me && me.state === 'ringing') void (ok ? onTop() : knock()); }); else void knock(); next();
    }, every); timer.unref?.(); };
    next(); return { ok: true, sent };
    }
  }
  /** What the phone pressed. */
  async function act({ id, do: what }) {
    if (what === 'pick') { if (ring?.state === 'ringing') { id = ring.id; what = 'answer'; } else if (missed) what = 'back'; else return false; } // he pressed the notification: whichever call it was
    if (what === 'back' && missed) { const m = missed; missed = null; ring = { id: `r${++seq}`, kind: m.kind, why: m.why, line: m.line, briefing: m.briefing, state: 'ringing' }; id = ring.id; what = 'answer'; }
    if (what === 'again' && missed && !ring) { const m = missed; missed = null; changed(); void start({ kind: m.kind, why: m.why, line: m.line, briefing: m.briefing }); return true; } // he pressed Call me again: the same call, on the phone line
    if (what === 'forget') { missed = null; changed(); return true; }
    if (!ring || ring.id !== id || ring.state !== 'ringing') return false;
    if (what === 'decline') { over('declined'); return true; }
    if (what !== 'answer') return false;
    const r = ring; over('answered'); answered({ at: Date.now(), kind: r.kind });
    // What came in while it rang is said now, on the phone, with what he was rung about.
    const more = [...waitingWork().filter((x) => now() - x.at < 12 * 36e5).map(lineOf), ...held()].filter((x) => x && x !== r.line); if (waitingWork().length) { config.workDone = []; save(); }
    if (more.length && !r.briefing) r.line = [r.line, ...more].filter(Boolean).join(' ');
    // If he answers before a slow source returns, start the conversation now and continue with the facts when ready.
    if (r.briefing && !r.briefReady) {
      const hello = `(System, not ${who()}: you rang ${who()}'s iPhone and he answered. Say "Good morning ${who()}." in your own voice now. Do not call tools. The briefing is being gathered and will follow in this call.)`;
      void Promise.resolve(speak(hello)).then(async () => {
        const facts = await r.brief;
        if (facts && active()) await speak(`(System, not ${who()}: continue the phone call with the briefing below. Do not greet again or call tools; these facts have already been gathered.) ${facts}${more.length ? ` Then also tell him: ${JSON.stringify(more.join(' '))}` : ''}`);
      }).catch(() => {});
      return true;
    }
    let prompt = r.briefing ? await (r.brief ?? brief().catch(() => null)) : null;
    prompt = prompt ? `(System, not ${who()}: you rang ${who()}'s iPhone for his briefing and he just answered, so this is a phone call. You are Jarvis; greet him by his own name ("Good morning ${who()}."), never call him Jarvis, then give it. Do not call tools: the facts are already below.) ${prompt}${more.length ? ` Then also tell him: ${JSON.stringify(more.join(' '))}` : ''}`
      : `(System, not ${who()}: you rang ${who()}'s iPhone and he just answered. ${r.line ? `You are Jarvis; greet him by his own name ("Hi ${who()}."), never call him Jarvis, then tell him this in one or two short sentences: ${JSON.stringify(r.line)}` : `You are Jarvis; greet him by his own name ("Hi ${who()}."), never call him Jarvis, and ask what he needs.`} Call no tool, promise nothing, then listen.)`;
    if (ring === r || ring?.id === r.id) ring = null;
    void Promise.resolve(speak(prompt)).catch(() => {}); return true;
  }
  /** Looked at every 20 seconds. */
  async function tick() {
    const t = now(), date = new Date(t), still = still0(t); // still: a quiet time he set, { until }
    if (!still) await work(t);
    for (const p of plans()) {
      if (p.at > t) continue;
      if (still) { config.callPlans = plans().map((x) => (x === p ? { ...x, at: still.until + 60_000 } : x)); save(); log('call_me', { event: 'held', kind: 'plan' }); return; }
      const late = t - p.at; config.callPlans = plans().filter((x) => x !== p);
      if (p.daily) config.callPlans = [...plans(), { ...p, at: nextDaily(p.daily, p.days, t) }];
      save(); if (late < (p.daily ? 2 * 36e5 : 20 * 60_000)) void start({ kind: 'plan', why: p.brief ? 'Your briefing' : p.about ? clip(p.about, 80) : 'You asked me to call', line: p.about, briefing: p.brief }); // the Mac was asleep for longer: the moment has passed
      return;
    }
    if (config.callNeed === false || ring || still || quiet() || date.getHours() < limits.from || date.getHours() >= limits.to) return;
    const day = config.callDay?.day === dayOf(t) ? config.callDay : { day: dayOf(t), n: 0, last: 0 }; if (day.n >= limits.perDay || t - day.last < limits.gap) return;
    for (const [k, at] of told) if (t - at > 864e5) told.delete(k);
    const q = asks().find((a) => t - a.at > limits.wait && !told.has(a.id)), w = q ? null : waiting().find((a) => !told.has(a.id)); fresh = fresh.filter((x) => t - x.at < 2 * 36e5); const x = q || w ? null : fresh[0]; if (!q && !w && !x) return;
    if (!away() && await idle() < limits.away) { fresh = []; return; } // he is at the Mac: he saw the notification there
    if (x) { fresh.shift(); config.callDay = { ...day, n: day.n + 1, last: t }; save(); void start({ kind: 'news', why: clip(x.why, 80), line: x.line }); return; }
    told.set((q ?? w).id, t); config.callDay = { ...day, n: day.n + 1, last: t }; save(); if (w) taken(w.id); // the call tells it, so the Mac doesn't
    void start({ kind: 'need', askId: q?.id ?? null, why: q ? 'I need your OK to go on' : `${clip(w.title, 60)} is waiting for you`, line: q ? `I need his OK for this: ${clip(q.text, 260)} He can press Allow or Don't allow on his phone.` : `The agent working on "${clip(w.title, 80)}" is waiting for an answer from him.` });
  }
  /** What was finished while he is not home, kept until he heard it: one call, also for several things. Never in a quiet time, and at night only a notification. */
  const waitingWork = () => (Array.isArray(config.workDone) ? config.workDone : []);
  const lineOf = (x) => x.line || `${x.title} ${x.failed ? 'did not finish' : 'is done'}.`;
  /** → true: his phone gets it, so the Mac says nothing about it. */
  function worked({ title, line = null, failed = false }) {
    if (config.callDone === false) return false;
    if (onCall()) { tellCall(lineOf({ title: clip(title, 80), line: clip(line ?? '', 400), failed })); return true; }
    if (!away() && !ring) return false; const t = now(), h = new Date(t).getHours();
    if (!still0(t) && (h < limits.from || h >= limits.to)) { void push({ title: failed ? 'Not finished' : 'Done', body: clip(line ?? title, 140) }).catch(() => {}); return true; }
    config.workDone = [...waitingWork(), { title: clip(title, 80), line: clip(line ?? '', 400), failed, at: t }].slice(-10); save(); log('call_me', { event: 'work', n: waitingWork().length, held: !!still0(t) }); if (!still0(t)) void work(t); return true;
  }
  let workT = null;
  async function work(t = now()) {
    const l = waitingWork().filter((x) => t - x.at < 12 * 36e5); if (!l.length) { if (waitingWork().length) { config.workDone = []; save(); } return; }
    if (onCall()) { config.workDone = []; save(); tellCall(l.map(lineOf).join(' ')); return; } // he is on the line: said there
    if (!away()) { config.workDone = []; save(); void push({ title: 'Jarvis', body: `${l.length === 1 ? l[0].title : `${l.length} jobs are done`}. Open Jarvis to read it.` }).catch(() => {}); return; } // he came home first
    // Not two job calls within 45 seconds (it was 3 minutes: on 25 December a call he declined held the next one back for two minutes). One that has to wait
    // is tried again the moment it may ring, not at the next check.
    const h = new Date(t).getHours(); if (h < limits.from || h >= limits.to) return;
    if (ring || t - lastWork < 45_000) { clearTimeout(workT); workT = setTimeout(() => { void work(); }, ring ? 15_000 : Math.max(1000, 45_000 - (t - lastWork))); workT.unref?.(); return; }
    config.workDone = []; lastWork = t; save(); const one = l[0];
    void start({ kind: 'done', why: l.length === 1 ? `${clip(one.title, 60)} ${one.failed ? 'did not finish' : 'is done'}` : `${l.length} jobs are done`, line: l.map(lineOf).join(' ') });
  }
  /** An agent or a mission ended. */
  function finished(title, failed = false) {
    const i = done.findIndex((d) => !d.what || title.toLowerCase().split(/\W+/).some((w) => w.length > 3 && d.what.toLowerCase().includes(w)) || done.length === 1); if (i < 0) return false;
    done.splice(i, 1); if (ring?.state === 'ringing' || onCall()) return false; // worked() passes it on
    void start({ kind: 'done', why: `${clip(title, 60)} ${failed ? 'stopped' : 'is done'}`, line: `"${clip(title, 100)}" ${failed ? 'stopped before it was finished' : 'is done'}.` }); return true;
  }
  /** His own words. → the line he hears. */
  async function run(c, { phones = 1 } = {}) {
    if (!phones && !tel?.on && c.kind !== 'needOff' && c.kind !== 'cancel') return 'I can’t ring your iPhone yet. Open Jarvis on it, then on Home press Turn on next to Notifications.';
    if (c.kind === 'needOff') { config.callNeed = false; config.callPlans = []; done = []; save(); changed(); return 'I will not call you. Say “call me if you need me” to turn it back on.'; }
    if (c.kind === 'needOn') { config.callNeed = true; save(); changed(); return 'I will call your phone when something needs you and you are away from your Mac.'; }
    if (c.kind === 'cancel') { const n = plans().length + done.length; config.callPlans = []; done = []; save(); changed(); return n ? 'Cancelled. I will not make that call.' : 'I had no call planned.'; }
    if (c.kind === 'done') { done = [...done, { what: c.what }].slice(-5); return `I will call you when ${c.what ? `${c.what} is` : 'the work is'} done.`; }
    if (c.kind === 'at') { config.callPlans = [...plans().filter((p) => !(c.daily && p.daily && p.brief === c.brief)), { at: c.at, daily: c.daily, ...(c.days ? { days: c.days } : {}), brief: c.brief, about: c.about }].slice(-10); save(); changed(); return `I will call you ${c.daily ? `${c.days ? 'every weekday' : 'every day'} at ${c.daily}` : dayOf(c.at) === dayOf(now()) ? `at ${hm(c.at)}` : `tomorrow at ${hm(c.at)}`}${c.brief ? ' with your briefing' : c.about ? ` about ${clip(c.about, 60)}` : ''}.${c.guess ? ' Tell me another time if you want one.' : ''}`; }
    if (c.kind === 'dailyOff') { const had = plans().some((p) => p.daily); config.callPlans = plans().filter((p) => !p.daily); save(); changed(); return had ? 'Your daily call is off.' : 'I had no daily call planned.'; }
    if (c.kind === 'when') { const p = [...plans()].sort((a, b) => a.at - b.at)[0]; return p ? `My next call to you is ${dayOf(p.at) === dayOf(now()) ? 'today' : dayOf(p.at) === dayOf(now() + 864e5) ? 'tomorrow' : 'on ' + new Date(p.at).toLocaleDateString('en-GB', { weekday: 'long' })} at ${hm(p.at)}${p.daily ? ', and then every ' + (p.days ? 'weekday' : 'day') : ''}.` : 'I have no call planned. Say “call me every day at 8 am”.'; }
    const r = await start({ kind: 'asked', why: c.brief ? 'Your briefing' : c.about ? clip(c.about, 80) : 'You asked me to call', line: c.about, briefing: c.brief });
    return r.say ?? (r.sent ? 'Calling your phone.' : 'I could not reach your phone. Check that notifications are on in the phone app.');
  }
  /** Something big he should hear about: { why, line }. He is rung when he is away from the Mac. */
  const news = (x) => { fresh = [...fresh, { ...x, at: now() }].slice(-5); };
  /** The Calls page: what is set, and one change at a time. */
  const settings = () => { const p = plans().find((x) => x.daily) ?? null; return { daily: p ? { time: p.daily, weekdays: !!p.days, brief: !!p.brief } : null, next: [...plans()].sort((a, b) => a.at - b.at)[0]?.at ?? null, need: config.callNeed !== false, done: config.callDone !== false, life: config.lifeCalls !== false }; };
  function set(m) {
    if (typeof m.time === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(m.time)) { const days = m.weekdays === true ? weekdays() : null; config.callPlans = [...plans().filter((p) => !p.daily), { at: nextDaily(m.time, days, now()), daily: m.time, ...(days ? { days } : {}), brief: true, about: null }].slice(-10); }
    else if (m.daily === false) config.callPlans = plans().filter((p) => !p.daily);
    if (typeof m.need === 'boolean') config.callNeed = m.need; if (typeof m.done === 'boolean') config.callDone = m.done; if (typeof m.life === 'boolean') config.lifeCalls = m.life; save(); changed(); return settings();
  }
  /** Something with a time on it (leavenow.mjs): rung at once, under the same rules as the rest: only away from the Mac, never in a quiet time, at night or over the day's limit. */
  async function urgent({ why, line }) {
    const t = now(), h = new Date(t).getHours();
    if (config.callNeed === false || ring || still0(t) || quiet() || h < limits.from || h >= limits.to) return false;
    const day = config.callDay?.day === dayOf(t) ? config.callDay : { day: dayOf(t), n: 0, last: 0 }; if (day.n >= limits.perDay || t - day.last < limits.gap) return false;
    if (!away() && await idle() < limits.away) return false;
    config.callDay = { ...day, n: day.n + 1, last: t }; save(); return !!(await start({ kind: 'news', why, line })).ok;
  }
  return { ringing: () => !!ring, urgent, run, settings, set, act, tick, news, start, finished, worked, view, get planned() { return plans(); }, choose: (id, value) => { const a = asks().find((x) => x.id === id); return !!a && a.choices.includes(value) && !!choose(id, value); } };
}
/** ioreg's answer → milliseconds since the last key or mouse move, or 0 when it is not in there. */
export const readIdle = (out) => { const m = /"HIDIdleTime"\s*=\s*(\d+)/.exec(String(out ?? '')); return m ? Math.floor(Number(m[1]) / 1e6) : 0; };
