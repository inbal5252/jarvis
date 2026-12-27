// What he asked Jarvis to remember about his life: people, dates, decisions, plans, preferences and promises. Kept on top of knowledge.mjs (source 'life');
// kind, date, name and topic travel in the item's tags. Saved only when he says so, or after he says yes to "Should I remember that?".
// Nothing here sends anything anywhere, and no words of his are logged.
import { hasSensitiveNumber, redactSensitive } from './sensitive.mjs';

export const SOURCE = 'life';
export const KINDS = { person: 'People', date: 'Dates', decision: 'Decisions', plan: 'Plans', preference: 'Preferences', promise: 'Promises', note: 'Other' };
const OFFERS_A_DAY = 3, ANSWER_MS = 60_000, CANDIDATE_MS = 90_000, CLOSE = 0.65;
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MON = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);
const shortDay = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const has = (text, word) => new RegExp(`(?<![\\p{L}\\p{N}])${esc(word)}(?![\\p{L}\\p{N}])`, 'iu').test(text);
const STOP = new Set('the a an about on of my our we i you that this it is was be to for and what did'.split(' '));
const words = (t) => (String(t).toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? []).filter((w) => !STOP.has(w));

/** A date in his words → { month, day, year? } or null. Numbers are day/month. */
export function findDate(text, now = Date.now()) {
  const t = String(text).toLowerCase(), at = (n) => { const d = new Date(now); d.setDate(d.getDate() + n); return { month: d.getMonth() + 1, day: d.getDate(), year: d.getFullYear() }; };
  const ok = (day, month, year) => (month >= 1 && month <= 12 && day >= 1 && day <= new Date(year ?? 2024, month, 0).getDate() ? { month, day, ...(year ? { year } : {}) } : null);
  const num = (m) => MONTHS.findIndex((x) => x.startsWith(m.slice(0, 3))) + 1;
  let m = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?: of)? ${MON}\\b(?:,? (\\d{4}))?`).exec(t); if (m) return ok(+m[1], num(m[2]), m[3] && +m[3]);
  m = new RegExp(`\\b${MON} (\\d{1,2})(?:st|nd|rd|th)?\\b(?:,? (\\d{4}))?`).exec(t); if (m) return ok(+m[2], num(m[1]), m[3] && +m[3]);
  m = /\b(\d{1,2})[/.](\d{1,2})(?:[/.](\d{4}))?\b/.exec(t); if (m) return ok(+m[1], +m[2], m[3] && +m[3]);
  if (/\bday after tomorrow\b/.test(t)) return at(2);
  if (/\btomorrow\b/.test(t)) return at(1);
  if (/\b(?:today|tonight)\b/.test(t)) return at(0);
  m = new RegExp(`\\b(?:on|by|next|this|until|before) (${DAYS.join('|')})\\b`).exec(t); if (m) return at((DAYS.indexOf(m[1]) - new Date(now).getDay() + 7) % 7 || 7);
  return /\bnext week\b/.test(t) ? at(7) : null;
}

const nameIn = (t) => {
  let m = /\b(?:my )?([\p{L}-]+)(?:'s|’s) (?:birthday|anniversary)\b/iu.exec(t) ?? /\b(?:birthday|anniversary) of ([\p{L}-]+)/iu.exec(t)
    ?? /\bI (?:told|promised) (?:my )?([\p{L}-]+)/iu.exec(t) ?? /^([\p{Lu}][\p{L}-]+) (?:is|was|works|lives|likes|loves|hates|prefers|has|studies)\b/u.exec(t);
  const n = m?.[1]; return n && !/^(?:i|we|he|she|it|they|the|this|that|my|our|myself|to|there)$/i.test(n) ? cap(n) : null;
};

/** What a saved sentence is → { kind, date, name, topic }. date: '--MM-DD' for yearly ones, else 'YYYY-MM-DD'. */
export function classify(text, now = Date.now()) {
  const t = String(text), name = nameIn(t), d = findDate(t, now);
  const kind = /\bI (?:promised|told [\p{L}-]+(?: [\p{L}-]+)? (?:that )?I(?:['’]d| would|['’]ll| will| am going to))\b/iu.test(t) ? 'promise'
    : /\b(?:I|we)(?:['’]ve| have)? decided\b|\bwe(?:['’]re| are) going with\b|\bdecision\b/i.test(t) ? 'decision'
    : /\b(?:birthday|anniversary|renew(?:s|al)?|expires?|expiry)\b/i.test(t) ? 'date'
    : /\b(?:I|we)(?:['’]m|['’]re| am| are)? (?:plan(?:ning)? (?:to|on)|going to)\b|\bplan is\b/i.test(t) ? 'plan'
    : /\b(?:likes?|loves?|hates?|prefers?|favou?rite|allergic)\b/i.test(t) ? 'preference'
    : name ? 'person' : 'note';
  let date = null;
  if (d && /\b(?:birthday|anniversary)\b/i.test(t)) date = `--${pad(d.month)}-${pad(d.day)}`;
  else if (d) {
    let y = d.year ?? new Date(now).getFullYear(); if (!d.year && new Date(y, d.month - 1, d.day) < new Date(new Date(now).setHours(0, 0, 0, 0))) y++;
    date = `${y}-${pad(d.month)}-${pad(d.day)}`;
  }
  const about = /\b(?:decided|going with) (?:that )?(?:the |our |my )?([\p{L}\p{N}-]+)/iu.exec(t);
  return { kind, date, name, topic: kind === 'decision' && about && !/^(?:to|on|not)$/i.test(about[1]) ? about[1].toLowerCase() : null };
}

const LEAD = /^(?:(?:hey|ok|okay) )?(?:jarvis[,.!:]? +)?(?:please[,]? +)?(?:(?:can|could|would) you (?:please )?)?/i;
/** His words → { do, … } or null. */
export function parseLife(said) {
  const t = String(said ?? '').trim().replace(LEAD, '').replace(/[.!?\s]+$/, ''); if (!t || t.length > 600 || t.startsWith('(')) return null;
  let m = /^(?:change|edit|update) (?:the |my )?memory [“"](.+)[”"] (?:to|so it says) [“"]?(.+?)[”"]?$/i.exec(t); if (m) return { do: 'edit', old: m[1], text: m[2].trim() };
  m = /^(?:remember|note|keep in mind|don['’]?t forget|write down)(?: down)?(?: that\b|:) *(.{4,})$/i.exec(t)
    ?? /^remember ((?!to\b).{1,40}?(?:'s|’s) (?:birthday|anniversary) (?:is|on|falls) .+)$/i.exec(t);
  if (m && !/^(?:to|this|that)\b/i.test(m[1])) return { do: 'save', text: m[1].trim() };
  m = /^forget (?:(?:what (?:i told you|you know|i know) )?about |that )?(.{3,200})$/i.exec(t);
  if (m && !/^(?:it|this|that|about (?:it|that))$/i.test(m[1]) && !/\b(?:reminders?|notes?|quiet (?:times?|hours?))$/i.test(m[1])) return { do: 'forget', what: m[1].trim() };
  m = /^when(?: is|['’]s|s) (?:my )?(.{1,40}?)(?:['’]s|s['’])? (birthday|anniversary)$/i.exec(t); if (m) return { do: 'when', name: m[1].trim(), what: m[2].toLowerCase() };
  m = /^what did (?:i|we) decide (?:about|on|for|with) (.{2,80})$/i.exec(t); if (m) return { do: 'decided', topic: m[1].replace(/^(?:the|our|my) /i, '') };
  m = /^what (?:do (?:i|you) (?:know|remember)|did i tell you) about (.{2,60})$/i.exec(t); if (m) return { do: 'about', who: m[1].replace(/^(?:the|our|my) /i, '') };
  m = /^(?:what did i promise|what have i promised|what are my promises|what promises (?:did i make|have i made))(?: (?!this|today|lately|recently)(?:to )?([\p{L}-]{2,30}))?(?: (this week|today|lately|recently))?$/iu.exec(t);
  return m ? { do: 'promises', who: m[1] ?? null, when: m[2]?.toLowerCase() ?? null } : null;
}

const NEVER = /\b(?:password|passcode|pin|code|doctor|diagnos\w*|medication|medicine|pills?|therap\w*|sick|illness|disease|pregnan\w*|blood|weight|health|hospital|money|salary|bank|account|card|debt|loan|owes?|owed|paid|price|costs?|shekels?|dollars?|euros?|nis)\b|[$₪€£]|סיסמ|כסף|רופא/i;
/** Does this sound like a date, a decision or a promise worth asking about? Never health, money or passwords. */
export function soundsMemorable(said) {
  const t = String(said ?? '').trim().replace(LEAD, '').replace(/[.!\s]+$/, '');
  if (t.length < 12 || t.length > 220 || t.includes('?') || t.startsWith('(') || /^(?:what|when|where|who|why|how|is|are|do|does|did|can|could|would|should|open|send|text|tell|write|remind|call|search|find|make|create|add|play|forget|delete)\b/i.test(t)) return false;
  if (NEVER.test(t) || hasSensitiveNumber(t) || redactSensitive(t) !== t) return false;
  return /\bI (?:promised|told [\p{L}-]+ (?:that )?I(?:['’]d| would|['’]ll| will))\b|\b(?:I|we)(?:['’]ve| have)? decided\b|(?:'s|’s|\bmy) (?:birthday|anniversary) is\b|\b(?:expires|renews) (?:on|in|next)\b/iu.test(t);
}

/** deps: knowledge (knowledge.mjs), state { get(), set(v) } (persisted), alsoRemember(text), alsoForget(text): the chat's own fact list, changed(), log(kind, data). */
export function createLifeMemory({ knowledge, state = { v: {}, get() { return this.v; }, set(v) { this.v = v; } }, alsoRemember = async () => {}, alsoForget = async () => {}, changed = () => {}, log = () => {}, now = Date.now }) {
  let cache = [], offer = null, candidate = null;
  const tag = (r, k) => r.tags.find((x) => x.startsWith(`${k}:`))?.slice(k.length + 1) ?? null;
  const shape = (r) => ({ id: r.id, text: r.text, at: r.at, kind: tag(r, 'kind') ?? 'note', date: tag(r, 'date'), name: tag(r, 'name'), topic: tag(r, 'topic') });
  const all = async () => (cache = (await knowledge.list({ source: SOURCE, limit: 1000 })).map(shape));
  void all().then(() => changed()).catch(() => {});

  async function save(text) {
    const clean = String(text).trim().slice(0, 600);
    if (hasSensitiveNumber(clean) || redactSensitive(clean) !== clean) return 'That looks like a card number, a key or an ID number. I don’t keep those.';
    const same = (await all()).find((r) => r.text.toLowerCase() === clean.toLowerCase()); if (same) return `I already have that, since ${shortDay(same.at)}.`;
    const c = classify(clean, now());
    const id = await knowledge.remember({ text: clean, source: SOURCE, tags: Object.entries(c).filter(([, v]) => v).map(([k, v]) => `${k}:${v}`) });
    if (typeof id !== 'string') return id?.reason ?? 'I could not save that.';
    await Promise.resolve(alsoRemember(clean)).catch(() => {}); await all(); changed(); log('life_memory', { event: 'saved', kind: c.kind });
    return 'OK, I’ll remember that.';
  }
  async function remove(r) { await knowledge.forget(r.id); await Promise.resolve(alsoForget(r.text)).catch(() => {}); await all(); changed(); log('life_memory', { event: 'forgot' }); }

  async function matching(query, pool) {
    const q = words(query); if (!q.length) return { hits: [], close: false };
    const hits = pool.filter((r) => q.every((w) => has(`${r.text} ${r.name ?? ''} ${r.topic ?? ''}`, w)));
    if (hits.length) return { hits, close: false };
    const found = await knowledge.search(query, { mode: 'semantic', source: SOURCE, limit: 5 }).catch(() => []);
    const near = found.mode === 'semantic' ? found.filter((h) => h.score >= CLOSE).map((h) => pool.find((r) => r.id === h.id)).filter(Boolean).slice(0, 1) : [];
    return { hits: near, close: near.length > 0 };
  }
  const told = (rows) => rows.slice(0, 5).map((r) => `On ${shortDay(r.at)} you told me: “${r.text}”.`).join(' ');

  /** → the line he hears, or null when this is not for the life memory (the chat answers). */
  async function answer(c) {
    const rows = await all();
    if (c.do === 'save') return save(c.text);
    if (c.do === 'edit') { const r = rows.find((x) => x.text === c.old); if (!r) return 'I have no memory with exactly those words.'; await remove(r); await save(c.text); return 'Changed.'; }
    if (c.do === 'forget') {
      const q = words(c.what); if (!q.length) return null;
      const hits = rows.filter((r) => q.every((w) => has(r.text, w)));
      if (!hits.length) return null;
      if (hits.length > 1) return `I have ${hits.length} things like that: ${hits.slice(0, 3).map((r) => `“${r.text}”`).join(', ')}. Say more of the one to forget, or delete it on the People screen.`;
      await remove(hits[0]); return `Forgotten: “${hits[0].text}”.`;
    }
    if (c.do === 'when') {
      const r = rows.find((x) => x.date && has(x.text, c.what) && (has(x.text, c.name) || x.name?.toLowerCase() === c.name.toLowerCase()));
      if (!r) return null;
      const [mm, dd] = r.date.split('-').slice(-2).map(Number);
      return `${cap(c.name)}’s ${c.what} is ${dd} ${cap(MONTHS[mm - 1])}. You told me on ${shortDay(r.at)}.`;
    }
    if (c.do === 'decided' || c.do === 'about') {
      const { hits, close } = await matching(c.topic ?? c.who, c.do === 'decided' ? rows.filter((r) => r.kind === 'decision') : rows);
      if (!hits.length) return null;
      return `${close ? 'The closest I have: ' : ''}${told(hits)}`;
    }
    const week = now() - 7 * 864e5, today = iso(new Date(now())), next = iso(new Date(now() + 7 * 864e5));
    let p = rows.filter((r) => r.kind === 'promise' && (!c.who || has(r.text, c.who)));
    if (c.when === 'this week') p = p.filter((r) => r.at >= week || (r.date && r.date >= today && r.date <= next));
    if (c.when === 'today') p = p.filter((r) => r.date === today || new Date(r.at).toDateString() === new Date(now()).toDateString());
    return p.length ? told(p) : `I have no promises saved${c.who ? ` to ${cap(c.who)}` : ''}${c.when === 'this week' || c.when === 'today' ? ` for ${c.when}` : ''}. I only know the ones you asked me to keep.`;
  }

  const day = () => new Date(now()).toDateString();
  const count = () => (state.get()?.offers?.day === day() ? state.get().offers.n : 0);
  return {
    all, answer, save,
    async removeId(id) { const r = (await all()).find((x) => x.id === id); if (r) await remove(r); return !!r; },
    /** For the screen, without waiting. */
    view: () => cache,
    /** He said something (not one of the commands above). quiet: false on a call. */
    heard(text, { quiet = true } = {}) { candidate = quiet && !offer && count() < OFFERS_A_DAY && soundsMemorable(text) ? { text: String(text).trim().replace(LEAD, '').replace(/[.!\s]+$/, ''), at: now() } : null; },
    /** Looked at every second or two. free: nothing else is being said or asked. → the question to put to him, once, or null */
    ask(free) {
      if (!candidate) return null;
      if (now() - candidate.at > CANDIDATE_MS) { candidate = null; return null; }
      if (!free) return null;
      offer = { text: candidate.text, at: now() }; candidate = null;
      state.set({ ...state.get(), offers: { day: day(), n: count() + 1 } });
      return 'Should I remember that?';
    },
    drop() { candidate = null; },
    /** His answer to the question → a promise of the line, or null (and the question is dropped). */
    reply(text) {
      if (!offer) return null;
      const o = offer, t = String(text).trim().replace(LEAD, '').replace(/[.!,\s]+$/, ''); offer = null;
      if (now() - o.at > ANSWER_MS) return null;
      if (/^(?:yes|yeah|yep|sure|ok(?:ay)?|please do|yes please|do it|remember it|yes remember (?:it|that))$/i.test(t)) return save(o.text);
      return /^(?:no|nope|don['’]?t|no thanks|not needed|never ?mind)$/i.test(t) ? Promise.resolve('OK.') : null;
    },
    /** Reminders whose time has come and were not sent: [{ title, body }]. morningToo: there is no morning briefing to carry the birthdays. */
    async due({ morningToo = false } = {}) {
      const t = now(), d = new Date(t), h = d.getHours(), out = [];
      const sent = Object.fromEntries(Object.entries(state.get()?.sent ?? {}).filter(([, at]) => t - at < 40 * 864e5));
      const inDays = (n) => { const x = new Date(t); x.setDate(x.getDate() + n); return iso(x); };
      const on = (r, n) => !!r.date && (r.date.startsWith('--') ? r.date.slice(1) === inDays(n).slice(4) : r.date === inDays(n));
      const add = (key, title, r) => { if (!sent[key]) { sent[key] = t; out.push({ title, body: r.text }); } };
      if (h >= 23 || h < 8) return out;
      for (const r of await all()) {
        const yearly = r.date?.startsWith('--'), renewal = r.kind === 'date' && !yearly;
        if (yearly && h >= 19 && on(r, 1)) add(`${r.id}:eve:${inDays(1)}`, 'Tomorrow', r);
        if (yearly && morningToo && on(r, 0)) add(`${r.id}:day:${inDays(0)}`, 'Today', r);
        if (r.kind === 'promise' && h >= 10 && on(r, 1)) add(`${r.id}:eve`, 'You promised, for tomorrow', r);
        if (renewal && h >= 10) for (let n = 7; n >= 1; n--) if (on(r, n)) add(`${r.id}:week:${r.date}`, n === 7 ? 'In a week' : `In ${n} day${n > 1 ? 's' : ''}`, r); // saved late: told the first chance there is
      }
      if (out.length) state.set({ ...state.get(), sent });
      return out;
    },
    /** For the morning briefing: what is today. → text or '' */
    async briefing() {
      const today = iso(new Date(now()));
      return (await all()).filter((r) => r.date && (r.date.startsWith('--') ? r.date.slice(1) === today.slice(4) : r.date === today)).slice(0, 4).map((r) => r.text).join('; ');
    },
  };
}

/** The "Memory" card of the People screen (moretabs.mjs). */
export function memoryCard(list = []) {
  const groups = Object.entries(KINDS).map(([k, name]) => ({ name, lines: list.filter((r) => r.kind === k).slice(0, 20).map((r) => ({ text: r.text, sub: `saved ${shortDay(r.at)}`, off: `lifedel:${r.id}`, acts: [{ label: 'Edit', fill: `Change the memory “${r.text}” to ` }] })) })).filter((g) => g.lines.length);
  return { title: 'Memory', zone: 'main', aside: list.length ? String(list.length) : '', ...(groups.length ? { groups } : {}), lines: [], note: list.length ? '' : 'Birthdays, decisions and promises you ask me to keep. They are stored on your Mac.', add: { hint: 'Something to remember', do: 'lifeadd' }, starts: list.length ? [] : [{ text: 'Noa’s birthday is 12 March', put: 'lifeadd' }] };
}
