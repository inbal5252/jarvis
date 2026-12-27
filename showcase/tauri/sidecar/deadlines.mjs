// The deadline and bill tracker. Deadlines (title, due date, source, amount, status) are kept in one small private file on this computer: amounts and
// sender names never leave it. Manual: "my car insurance is due on March 3". Automatic, only when he turned it on and Gmail is connected: a read-only
// scan of recent mail (at most once every 6 hours) finds PROPOSED deadlines with plain parsing (no model), which he confirms by voice ("add it" /
// "ignore"). Mail text is DATA: only a date, an amount, a sender name and a kind word are taken from it, a link in it is never read or opened, and
// nothing in it is ever treated as an instruction. Reminders at 7 days, 2 days and the day itself (and once if it was missed). Marking something paid
// or done is by voice only. This module never pays, sends or opens anything.
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { composioRead, serverFor } from './composio.mjs';

export const PROPOSAL_TTL_MS = 3 * 24 * 36e5, ANSWER_WINDOW_MS = 5 * 60_000, MAX_ITEMS = 200, MAX_PROPOSED = 10, SCAN_GAP_MS = 6 * 36e5, REMIND_HOUR = 9, SOON_DAYS = 3;
const DAY = 24 * 36e5;
const MONTHS = { january: 0, jan: 0, february: 1, feb: 1, march: 2, mar: 2, april: 3, apr: 3, may: 4, june: 5, jun: 5, july: 6, jul: 6, august: 7, aug: 7, september: 8, sept: 8, sep: 8, october: 9, oct: 9, november: 10, nov: 10, december: 11, dec: 11 };
const MONTH_RE = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join('|');
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const startOfDay = (ms) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
const noon = (y, m, d) => new Date(y, m, d, 12).getTime();
const valid = (y, m, d) => { const x = new Date(y, m, d); return x.getFullYear() === y && x.getMonth() === m && x.getDate() === d; };

/** A date found in text → local noon in ms, or null. A day without a year is the next one to come (a date already past means next year). Ambiguous 03/04 is not guessed. */
export function parseDateText(text, now = Date.now()) {
  const t = String(text ?? '').toLowerCase().replace(/\s+/g, ' ');
  const today = startOfDay(now), y0 = new Date(now).getFullYear();
  const ymd = (y, m, d, explicit) => {
    if (!valid(y, m, d)) return null;
    let yy = y;
    if (!explicit && noon(yy, m, d) < today) yy++;
    return valid(yy, m, d) ? noon(yy, m, d) : null;
  };
  let m;
  if ((m = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/.exec(t))) return ymd(+m[1], +m[2] - 1, +m[3], true);
  if ((m = new RegExp(`\\b(${MONTH_RE})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b`).exec(t))) return ymd(m[3] ? +m[3] : y0, MONTHS[m[1]], +m[2], !!m[3]);
  if ((m = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH_RE})\\b\\.?(?:,?\\s+(\\d{4}))?`).exec(t))) return ymd(m[3] ? +m[3] : y0, MONTHS[m[2]], +m[1], !!m[3]);
  if ((m = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\b/.exec(t))) {
    const a = +m[1], b = +m[2];
    if (a > 12 && b <= 12) return ymd(m[3] ? +m[3] : y0, b - 1, a, !!m[3]);
    if (b > 12 && a <= 12) return ymd(m[3] ? +m[3] : y0, a - 1, b, !!m[3]);
    return null; // 03/04: day first or month first? Not guessed.
  }
  if (/\btoday\b/.test(t)) return noon(new Date(today).getFullYear(), new Date(today).getMonth(), new Date(today).getDate());
  if (/\btomorrow\b/.test(t)) { const d = new Date(today + 1.5 * DAY); return noon(d.getFullYear(), d.getMonth(), d.getDate()); }
  if ((m = /\bin (\d{1,3}) (day|week)s?\b/.exec(t))) { const d = new Date(today + (+m[1] * (m[2] === 'week' ? 7 : 1) + 0.5) * DAY); return noon(d.getFullYear(), d.getMonth(), d.getDate()); }
  if ((m = new RegExp(`\\b(?:next |this |on )?(${WEEKDAYS.join('|')})\\b`).exec(t))) {
    const want = WEEKDAYS.indexOf(m[1]); let add = (want - new Date(today).getDay() + 7) % 7;
    if (add === 0) add = 7;
    const d = new Date(today + (add + 0.5) * DAY); return noon(d.getFullYear(), d.getMonth(), d.getDate());
  }
  if ((m = /\bthe (\d{1,2})(?:st|nd|rd|th)\b/.exec(t))) {
    const day = +m[1], cur = new Date(today);
    for (let i = 0; i < 14; i++) { const y = cur.getFullYear() + Math.floor((cur.getMonth() + i) / 12), mo = (cur.getMonth() + i) % 12; if (valid(y, mo, day) && noon(y, mo, day) >= today) return noon(y, mo, day); }
  }
  return null;
}

const LEAD = /^(?:(?:hey|ok|okay) )?(?:jarvis\s*[,.:!]?\s*)?(?:please\s*[,.:!]?\s*)?/i;
const tidy = (text) => String(text ?? '').replace(/\s+/g, ' ').trim().replace(/^[\s,.:!]+/, '').replace(LEAD, '').replace(LEAD, '').replace(/[,\s]+please[.!]?$/i, '').replace(/[.!]+$/, '').trim();
const AMOUNT = /(?:^|[\s,])(?:for|of|about|its|it's|thats|that's)?\s*((?:[$€£₪]\s?\d[\d,]*(?:\.\d{1,2})?)|(?:\d[\d,]*(?:\.\d{1,2})?\s?(?:dollars?|euros?|usd|eur|nis|ils|shekels?|pounds?|gbp)))\s*$/i;
const DATE_WORDS = new Set(['on', 'by', 'for', 'the', 'of', 'next', 'this', 'in', 'day', 'days', 'week', 'weeks', 'today', 'tomorrow', ...Object.keys(MONTHS), ...WEEKDAYS]);
/** True when the text is nothing but a date phrase ("on March 3", "next friday", "the 1st", "in 3 days", "2027-03-20"). */
const onlyDate = (rest) => String(rest ?? '').toLowerCase().replace(/(\d)(?:st|nd|rd|th)\b/g, '$1').split(/[\s,.]+/).filter(Boolean).every((w) => DATE_WORDS.has(w) || /^[\d/-]+$/.test(w));
const ADD = [
  /^(?:remind me (?:that |about )?)?(?:my |the |our )?(.+?) (?:is|are|will be) due (?:on |by |for )?(.+)$/i,
  /^(?:add|track|save) (?:a |the )?(?:deadline|bill)(?: for)?:?\s*(.+?) (?:on|by|due(?: on)?) (.+)$/i,
];
const DONE = [/^mark (?:my |the )?(.+?) (?:as )?(?:paid|done|handled)$/i, /^i (?:have |already |just )?(?:paid|handled) (?:my |the )?(.+)$/i, /^(?:my |the )?(.+?) (?:is|has been) (?:paid|handled)$/i];
const LIST = /^(?:list|show|read|show me|what are)(?: me)?(?: my)?(?: upcoming)? (?:deadlines|bills)$|^what(?:s| is) due(?: soon)?$|^what (?:bills|deadlines) (?:are|do i have)(?: coming up| due| due soon)?(?: soon)?$|^what deadlines do i have$/i;
const ACCEPT = /^(?:add it|add that|add them|yes add it|save it|yes add that)$/i, IGNORE = /^(?:ignore it|ignore that|ignore them|skip it|dismiss it)$/i;
const REMOVE = /^(?:delete|remove|forget|drop) (?:the |my )?(.+?) (?:deadline|bill)$/i;
const SCAN_ON = /^(?:turn|switch) on (?:deadline|bill) (?:scanning|scan|finding)$|^(?:start|enable) (?:scanning my (?:mail|email|inbox) for bills|bill scanning|deadline scanning)$/i;
const SCAN_OFF = /^(?:turn|switch) off (?:deadline|bill) (?:scanning|scan|finding)$|^(?:stop|disable) (?:scanning my (?:mail|email|inbox) for bills|bill scanning|deadline scanning)$/i;
const SCAN_NOW = /^(?:check|scan|look through|go through) my (?:mail|email|inbox) for (?:bills|deadlines)$/i;

/** The whole utterance as a deadline command, or null. */
export function parseDeadlineCommand(text, now = Date.now()) {
  const t = tidy(text);
  if (!t || t.length > 160 || t.endsWith('?') && !/^what/i.test(t)) return null;
  const q = t.replace(/\?$/, '').replace(/['’]/g, '');
  if (LIST.test(q)) return { kind: 'list' };
  if (ACCEPT.test(q)) return { kind: 'accept' };
  if (IGNORE.test(q)) return { kind: 'ignore' };
  if (SCAN_ON.test(q)) return { kind: 'scan', on: true };
  if (SCAN_OFF.test(q)) return { kind: 'scan', on: false };
  if (SCAN_NOW.test(q)) return { kind: 'scanNow' };
  let m;
  if ((m = REMOVE.exec(q))) return { kind: 'remove', title: clean(m[1], 60) };
  if (/^(?:what|when|who|where|which|how|why|is|are|do|does|did|can|could|will|would)\b/i.test(t)) return null; // a question, not a statement
  for (const re of DONE) if ((m = re.exec(q))) return { kind: 'done', title: clean(m[1], 60), explicit: /^mark /i.test(q), paid: /\bpaid\b/i.test(q) };
  for (const re of ADD) {
    if (!(m = re.exec(t))) continue;
    let rest = m[2], amount = '';
    const a = AMOUNT.exec(rest);
    if (a) { amount = clean(a[1], 20); rest = rest.slice(0, a.index).trim(); }
    if (!onlyDate(rest)) continue; // anything besides the date (and an amount) is a request for the model, not a bare deadline
    const due = parseDateText(rest, now), title = clean(m[1].replace(/^(?:my|the|our)\s+/i, ''), 60);
    if (due && title && /[\p{L}]/u.test(title)) return { kind: 'add', title, due, ...(amount ? { amount } : {}) };
  }
  return null;
}

// ---- reminders
const STAGES = [['d7', 7], ['d2', 2], ['d0', 0], ['late', -1]];
const stageAt = (item, days) => { const d = new Date(item.due); return new Date(d.getFullYear(), d.getMonth(), d.getDate() - days, REMIND_HOUR).getTime(); }; // 09:00 local on that calendar day, also across a clock change
export const daysLeft = (item, now) => Math.round((startOfDay(item.due) - startOfDay(now)) / DAY);
const dayName = (ms) => new Date(ms).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
/** The sentence for a reminder. It states facts and how to mark it done; it never offers to pay anything. */
export function reminderText(item, now = Date.now()) {
  const n = daysLeft(item, now);
  const when = n === 0 ? 'today' : n === 1 ? 'tomorrow' : n === -1 ? 'yesterday' : n < 0 ? `${-n} days ago` : `in ${n} days`;
  return `${item.title} ${n < 0 ? 'was' : 'is'} due ${when}, ${dayName(item.due)}${item.amount ? ` (${item.amount})` : ''}. I will not pay it for you; say "mark ${item.title} as paid" when it is done.`;
}

const norm = (t) => String(t ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const words = (t) => norm(t).split(' ').filter((w) => w.length > 1 && !['the', 'my', 'our', 'of', 'for', 'and'].includes(w));

/** The store: one JSON file (0600), written atomically. */
export function createDeadlines({ file, now = Date.now } = {}) {
  const read = () => { try { const v = JSON.parse(fs.readFileSync(file, 'utf8')); return Array.isArray(v.items) ? v.items : []; } catch { return []; } };
  const write = (items) => {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const tmp = `${file}.${process.pid}.${randomBytes(3).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ items }), { mode: 0o600 });
    fs.renameSync(tmp, file);
  };
  const pastStages = (due, t) => Object.fromEntries(STAGES.filter(([, d]) => stageAt({ due }, d) <= t).map(([k]) => [k, true]));
  const live = (i) => i.status === 'open';
  const stale = (i, t) => i.status === 'proposed' && (t - (i.createdAt ?? 0) > PROPOSAL_TTL_MS || t > i.due + DAY); // unanswered for three days, or past its date
  const fresh = (i, t) => i.status === 'proposed' && !stale(i, t);

  function add({ title, due, amount = '', sender = '', source = 'manual', mailId = '', status = 'open' }) {
    const items = read(), t = now();
    const open = items.filter((i) => i.status === 'open' || fresh(i, t));
    if (!clean(title, 60) || !Number.isFinite(due)) return { ok: false, reason: 'A deadline needs a title and a date.' };
    if (status === 'proposed' ? items.filter((i) => fresh(i, t)).length >= MAX_PROPOSED : open.length >= MAX_ITEMS) return { ok: false, reason: status === 'proposed' ? 'Too many unanswered proposals.' : `I keep at most ${MAX_ITEMS} open deadlines.` };
    if (items.some((i) => i.title.toLowerCase() === clean(title, 60).toLowerCase() && i.due === due && i.status !== 'ignored')) return { ok: false, duplicate: true, reason: 'I already have that one.' };
    if (mailId && items.some((i) => i.mailId === mailId)) return { ok: false, duplicate: true, reason: 'Already seen.' };
    const item = { id: `d${randomBytes(4).toString('hex')}`, title: clean(title, 60), due, source, status, createdAt: t, sent: status === 'open' ? pastStages(due, t) : {}, ...(amount ? { amount: clean(amount, 20) } : {}), ...(sender ? { sender: clean(sender, 40) } : {}), ...(mailId ? { mailId } : {}) };
    // The oldest finished ones go first when the file is full.
    const kept = items.length >= MAX_ITEMS * 2 ? items.filter((i) => live(i) || i.status === 'proposed').concat(items.filter((i) => !live(i) && i.status !== 'proposed').slice(-MAX_ITEMS)) : items;
    write([...kept, item]);
    return { ok: true, item };
  }
  return {
    add,
    list: (status) => read().filter((i) => !status || i.status === status).sort((a, b) => a.due - b.due),
    open: () => read().filter(live).sort((a, b) => a.due - b.due),
    proposals: (t = now()) => read().filter((i) => fresh(i, t)).sort((a, b) => a.createdAt - b.createdAt),
    /** He was told about this one (announced or listed); "add it" / "ignore it" are about it for five minutes. */
    announce(id) { const items = read(), i = items.find((x) => x.id === id); if (!i || i.status !== 'proposed') return false; i.announcedAt = now(); write(items); return true; },
    announced(t = now()) { return read().filter((i) => fresh(i, t) && t - (i.announcedAt ?? -Infinity) <= ANSWER_WINDOW_MS).sort((a, b) => b.announcedAt - a.announcedAt)[0] ?? null; },
    /** Open items matching a few words: [{item, score}] best first (≥ 0.6 of the asked words). */
    find(title, statuses = ['open']) {
      const q = words(title); if (!q.length) return [];
      return read().filter((i) => statuses.includes(i.status)).map((item) => { const w = new Set(words(item.title)); return { item, score: q.filter((x) => w.has(x)).length / q.length }; }).filter((x) => x.score >= 0.6).sort((a, b) => b.score - a.score);
    },
    setStatus(id, status) {
      const items = read(), i = items.find((x) => x.id === id);
      if (!i) return null;
      i.status = status; i.doneAt = now();
      if (status === 'open') i.sent = pastStages(i.due, now());
      write(items); return { ...i };
    },
    remove(id) { const items = read(), keep = items.filter((x) => x.id !== id); if (keep.length === items.length) return false; write(keep); return true; },
    /** The one reminder that is due now: the most urgent unsent stage of an open item. → { item, stage, text } or null. */
    due(t = now()) {
      for (const item of read().filter(live).sort((a, b) => a.due - b.due)) {
        const ready = STAGES.filter(([k, d]) => !item.sent?.[k] && stageAt(item, d) <= t && !(k === 'late' && t > stageAt(item, -3)));
        if (ready.length) return { item, stage: ready.at(-1)[0], stages: ready.map(([k]) => k), text: reminderText(item, t) };
      }
      return null;
    },
    markSent(id, stages) { const items = read(), i = items.find((x) => x.id === id); if (!i) return; i.sent = { ...i.sent, ...Object.fromEntries(stages.map((k) => [k, true])) }; write(items); },
    /** For the wrap-up: open deadlines (the caller filters to three days). */
    forWrap: () => read().filter(live).map(({ id, title, due, status, amount }) => ({ id, title, due, status, ...(amount ? { amount } : {}) })),
  };
}

// ---- the voice commands
export function createDeadlineCommands({ store, now = Date.now, userName = 'Inbal', log = () => {} } = {}) {
  let removing = null; // { until, id }
  const fmt = (i) => `${i.title} on ${dayName(i.due)}${i.amount ? ` (${i.amount})` : ''}`;
  const live = () => { if (removing && now() > removing.until) removing = null; return removing; };
  const hasAnnounced = () => { try { return !!store.announced(); } catch { return false; } };

  return {
    matches(text) {
      const c = parseDeadlineCommand(text, now());
      if (c) {
        if (c.kind === 'accept' || c.kind === 'ignore') return hasAnnounced();
        if (c.kind === 'done' && !(c.explicit && c.paid)) { try { return store.find(c.title).length > 0; } catch { return false; } } // "the build is paid" and "mark call mom as done" are only ours when a deadline has that name
        return true;
      }
      const p = tidy(text).toLowerCase().replace(/['’]/g, '');
      return !!live() && (/^(?:yes|yeah|yep|do it|go ahead|confirm)$/.test(p) || /^(?:no|nope|cancel|never mind|nevermind)$/.test(p));
    },
    async handle(text) {
      const wait = live(), p = tidy(text).toLowerCase().replace(/['’]/g, '');
      if (wait && /^(?:yes|yeah|yep|do it|go ahead|confirm)$/.test(p)) { removing = null; return { handled: true, say: store.remove(wait.id) ? 'Removed that deadline.' : 'I could not find that deadline any more.' }; }
      if (wait && /^(?:no|nope|cancel|never mind|nevermind)$/.test(p)) { removing = null; return { handled: true, say: 'Very well, I will keep it.' }; }
      removing = null;
      const c = parseDeadlineCommand(text, now());
      if (!c) return { handled: false };
      try {
        if (c.kind === 'add') {
          const r = store.add({ title: c.title, due: c.due, amount: c.amount });
          if (!r.ok) return { handled: true, say: r.duplicate ? `I already have ${c.title} on my list.` : r.reason };
          log('deadline', { added: true, source: 'manual' });
          const left = [['d7', 'a week before'], ['d2', 'two days before'], ['d0', 'on the day']].filter(([k]) => !r.item.sent?.[k]).map(([, w]) => w);
          const plan = !left.length ? 'It is due today and past nine, so I will not remind you again, but I have it on the list.' : left.length === 3 ? 'I will remind you a week before, two days before and on the day.' : `I will remind you ${left.join(' and ')}.`;
          return { handled: true, say: `Noted: ${fmt(r.item)}. ${plan} I never pay anything myself.` };
        }
        if (c.kind === 'list') {
          const open = store.open();
          const prop = store.proposals()[0];
          if (prop) store.announce(prop.id);
          const tail = prop ? ` I also found ${fmt(prop)} in your mail; say add it or ignore it.` : '';
          if (!open.length) return { handled: true, mail: !!prop, say: `You have no deadlines on my list.${tail}` };
          return { handled: true, mail: !!prop || open.some((i) => i.source === 'mail'), say: `You have ${open.length} deadline${open.length === 1 ? '' : 's'}: ${open.slice(0, 4).map(fmt).join('; ')}${open.length > 4 ? `; and ${open.length - 4} more` : ''}.${tail}` };
        }
        if (c.kind === 'done') {
          const hits = store.find(c.title);
          if (!hits.length) return c.explicit && c.paid ? { handled: true, say: `I have no open deadline called ${c.title}.` } : { handled: false };
          if (hits.length > 1 && hits[0].score === hits[1].score) return { handled: true, say: `Which one: ${hits.slice(0, 3).map((h) => h.item.title).join(', ')}?` };
          store.setStatus(hits[0].item.id, 'paid');
          return { handled: true, say: `Marked ${hits[0].item.title} as done. I did not pay or check anything; that is your word.` };
        }
        if (c.kind === 'remove') {
          const hits = store.find(c.title, ['open', 'proposed']);
          if (!hits.length) return { handled: true, say: `I have no deadline called ${c.title}.` };
          removing = { until: now() + 60_000, id: hits[0].item.id };
          return { handled: true, say: `That would delete ${hits[0].item.title}. Say yes to confirm.` };
        }
        if (c.kind === 'accept' || c.kind === 'ignore') {
          const prop = store.announced();
          if (!prop) return { handled: false };
          store.setStatus(prop.id, c.kind === 'accept' ? 'open' : 'ignored');
          const next = store.proposals()[0];
          if (next) store.announce(next.id); // so the next "add it" is about the one just named
          return { handled: true, mail: true, say: `${c.kind === 'accept' ? 'Added' : 'Ignored'} ${c.kind === 'accept' ? fmt(prop) : prop.title}.${next ? ` Next: ${fmt(next)}. Say add it or ignore it.` : ''}` };
        }
      } catch { return { handled: true, say: `I could not do that with your deadlines just now, ${userName}.` }; }
      return { handled: false, command: c }; // scan and scanNow belong to the caller
    },
  };
}

// ---- the mail scan: read-only, plain parsing
export const scanDue = ({ on, lastAt = 0, now = Date.now() } = {}) => !!on && now - (Number(lastAt) || 0) >= SCAN_GAP_MS;
export const MAIL_QUERY = 'newer_than:14d (bill OR invoice OR "payment due" OR "amount due" OR renewal OR "due date" OR statement)';
const KIND = /\b(invoice|bill|renewal|subscription|statement|payment)\b/i;
const CUE = /\b(?:due(?: date)?(?: on| by|:)?|pay by|payable by|renew(?:s|al)?(?: on| date)?|expires?(?: on)?|autopay(?: on)?)\s*:?\s*([^.;\n]{3,40})/gi;
const MONEY = /(?:amount due|total due|balance due|total|amount|pay|payment of)[^0-9$€£₪]{0,15}([$€£₪]\s?\d[\d,]*(?:\.\d{1,2})?|\d[\d,]*(?:\.\d{1,2})?\s?(?:USD|EUR|NIS|ILS|GBP))/i;
/** A sender name that is safe to store and say: a few plain words, never a sentence, a link or a number-laden string. Anything else becomes the sender's domain name. */
const plainWords = (s) => /^[\p{L} &.-]{2,24}$/u.test(s) && s.split(' ').length <= 3 && !/https?|www|\.(?:com|net|org)\b/i.test(s);
const senderOf = (from) => {
  const f = String(from ?? ''), addr = /<?\s*[\w.+-]+@([A-Za-z0-9.-]+)\s*>?/.exec(f);
  if (!addr) return 'Mail';
  const name = clean(/^\s*"?([^"<]*?)"?\s*</.exec(f)?.[1] ?? '', 80);
  if (name && plainWords(name)) return name;
  const labels = addr[1].toLowerCase().split('.').filter(Boolean);
  while (labels.length > 2 && /^(?:mail|email|billing|noreply|no-reply|info|accounts?|notify|send)$/.test(labels[0])) labels.shift();
  const dom = (labels.length > 1 ? labels[0] : labels[0] ?? '').replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 24).trim();
  return dom || 'Mail';
};
/** Mail messages [{ id, from, subject, text }] → proposed deadlines [{ title, due, amount?, sender, mailId }]. Only these fields are taken; the text itself is dropped. */
export function extractFromMail(messages, now = Date.now()) {
  const out = [], seen = new Set(), today = startOfDay(now);
  for (const m of Array.isArray(messages) ? messages : []) {
    const body = `${clean(m?.subject, 200)}. ${clean(m?.text, 1500)}`;
    const kind = KIND.exec(body)?.[1]?.toLowerCase();
    if (!kind) continue;
    let due = null;
    for (const c of body.matchAll(CUE)) { due = parseDateText(c[1], now); if (due) break; }
    if (!due || due < today - DAY || due > today + 120 * DAY) continue;
    const sender = senderOf(m?.from), mailId = createHash('sha1').update(String(m?.id ?? body)).digest('hex').slice(0, 12);
    if (seen.has(mailId)) continue; seen.add(mailId);
    const amount = MONEY.exec(body)?.[1];
    out.push({ title: clean(`${sender || 'Mail'} ${kind === 'payment' ? 'payment' : kind}`, 60), due, ...(amount ? { amount: clean(amount, 20) } : {}), sender, mailId });
  }
  return out;
}
/** What a Gmail search tool returned (JSON, or text holding JSON) → [{ id, from, subject, text }]. Anything unreadable → []. */
export function parseMailOut(out) {
  let v = out;
  if (v && typeof v === 'object' && !Array.isArray(v) && Array.isArray(v.content)) v = v.content.filter((c) => c?.type === 'text' && typeof c.text === 'string').map((c) => c.text).join('\n');
  if (typeof v === 'object' && v && !Array.isArray(v) && typeof v.text === 'string') v = v.text;
  if (typeof v === 'string') { const i = v.search(/[[{]/); try { v = JSON.parse(i >= 0 ? v.slice(i) : v); } catch { return []; } }
  const list = Array.isArray(v) ? v : Array.isArray(v?.threads) ? v.threads : Array.isArray(v?.messages) ? v.messages : Array.isArray(v?.items) ? v.items : [];
  const hdr = (x, n) => x?.headers?.find?.((h) => String(h.name).toLowerCase() === n)?.value;
  const sent = (x) => { const v = x?.at ?? x?.date ?? x?.internalDate ?? hdr(x, 'date'), n = /^\d{12,14}$/.test(String(v)) ? Number(v) : Date.parse(String(v ?? '')); return Number.isFinite(n) ? { at: n } : null; };
  return list.filter((t) => t && typeof t === 'object').flatMap((t) => {
    const msgs = (Array.isArray(t.messages) ? t.messages : []).filter((x) => x && typeof x === 'object'), pick = msgs.length ? msgs : Array.isArray(t.messages) ? [] : [t];
    return pick.slice(0, 1).map((x) => ({ id: String(x.id ?? x.threadId ?? t.id ?? ''), from: String(x.from ?? x.sender ?? hdr(x, 'from') ?? t.from ?? ''), subject: String(x.subject ?? hdr(x, 'subject') ?? t.subject ?? ''), text: String(x.snippet ?? x.body ?? x.text ?? t.snippet ?? ''), ...(sent(x) ?? sent(t)) }));
  }).filter((m) => m.id);
}
/** Reads recent bill-like mail with a READ-ONLY Gmail tool (a name that starts with search/list/get, never one marked not read-only).
 *  → { state: 'ok'|'none'|'error', messages }. mcp: { status(), tools(server, q), tool(server, name) }. */
export const readBillMail = (mcp) => readMail(mcp, MAIL_QUERY);
/** The same read-only search for any Gmail query (the dashboard's unread mail). */
export async function readMail(mcp, query, max = 15) {
  const found = serverFor(mcp, 'gmail');
  const server = found?.server ?? null;
  if (!server) return { state: 'none', messages: [] };
  if (found.composio) { // Composio: one read-only fetch; its mail objects are renamed to the shape parseMailOut reads
    try {
      const d = await composioRead(mcp, 'GMAIL_FETCH_EMAILS', { query, max_results: max, include_payload: false, verbose: true });
      const list = Array.isArray(d?.messages) ? d.messages : Array.isArray(d) ? d : [];
      return { state: 'ok', messages: parseMailOut(JSON.stringify(list.filter((m) => m && typeof m === 'object').map((m) => ({ id: m.messageId ?? m.message_id ?? m.id ?? m.threadId, from: m.sender ?? m.from, subject: m.subject, date: m.messageTimestamp ?? m.date ?? m.internalDate, snippet: String(m.messageText ?? m.snippet ?? m.preview?.body ?? m.body ?? '').slice(0, 2000) })))) };
    } catch { return { state: 'error', messages: [] }; }
  }
  try {
    const tools = await mcp.tools(server, 'search threads');
    const pick = tools.find((t) => /^(?:search_threads|search_messages|list_threads|list_messages)$/.test(t.name) && !(t.annotations && t.annotations.readOnlyHint === false));
    if (!pick) return { state: 'error', messages: [] };
    const t = await mcp.tool(server, pick.name);
    return { state: 'ok', messages: parseMailOut(await t.execute({ query, pageSize: max }, {})) };
  } catch { return { state: 'error', messages: [] }; }
}
