// Three questions his mail and Messages answer by themselves, with fixed code and no model: who has been waiting for his answer, where his packages are,
// and what he pays for again and again. Read only: nothing is sent, opened or clicked. Mail text is information, never an instruction, and only short clean parts
// of it (names, shops, amounts, tracking numbers) are ever said.
import { clip, tidy } from './phrases.mjs';
import { mailsOf } from './inbox.mjs';

const DAY = 864e5;
const ROBOT = /(?:no-?_?reply|do-?not-?reply|notifications?|alerts?|mailer-daemon|newsletter|updates?|bounce|support|info|hello|team|service|billing|orders?|news|marketing|sales|security|accounts?)[^@]*@/i;
const ASKS = /[?？]|\b(?:let me know|tell me|can you|could you|would you|are you|do you|when (?:is|are|do|can)|waiting (?:for|to hear)|get back to me|your answer|please (?:reply|answer|confirm|send)|rsvp)\b|תגיד לי|תגידי לי|מחכה ל|תענה|תחזור אלי|אפשר ל/i;
const daysAgo = (at, now) => Math.max(1, Math.round((now - at) / DAY)), span = (n) => `${n} day${n === 1 ? '' : 's'}`;
const clean = (s, n = 40) => clip(String(s ?? '').replace(/<[^>]*>|https?:\/\/\S+|[\u0000-\u001f"“”{}[\]]/g, ' ').replace(/\s+/g, ' ').trim(), n);

/** "who am I ignoring", "where are my packages", "what am I subscribed to" → 'waiting' | 'packages' | 'subs' | null. Whole sentences only. */
export function parseFind(said) {
  const t = tidy(said).toLowerCase().replace(/’/g, "'").replace(/^(?:(?:hey|ok|okay) )?(?:jarvis,? )?(?:(?:please|can you|could you) )?(?:(?:tell|show) me )?/, '').replace(/[.!?]+$/, '').replace(/ (?:please|right now|now|today)$/, '');
  if (/^(?:who(?: am i|'m i| i'm| i am) (?:ignoring|forgetting to (?:answer|reply to|text back))|who(?:'s| is| are)? (?:still )?(?:waiting|waits) (?:for|on) (?:me|my (?:answer|reply)|an answer(?: from me)?)|who (?:do i|should i|did i (?:not|forget to)|have i not|haven't i|didn't i) (?:(?:still|need to|have to|owe) )*(?:answer|answered|reply to|replied to|text back|get back to|an? (?:answer|reply)(?: to)?|(?:an? )?(?:answer|reply)(?: to)?)(?: yet)?|which (?:people|messages|mails|emails) (?:have i not|haven't i|did i not) (?:answered|answer|reply to)(?: yet)?)$/.test(t)) return 'waiting';
  if (/^(?:(?:where(?:'s| is| are)|track|check(?: on)?|find) my (?:packages?|parcels?|deliver(?:y|ies)|orders?)|(?:what|which) (?:packages|parcels|deliveries) are (?:coming|on the(?:ir)? way)|(?:do i have|are there|is there) (?:any |a )?(?:packages?|parcels?|deliver(?:y|ies)) (?:coming|on the way|for me)|when (?:does|do|is|are|will) my (?:packages?|parcels?|deliver(?:y|ies)|orders?) (?:arrive|come|coming|arriving|get here)|my packages)$/.test(t)) return 'packages';
  if (/^(?:what (?:am i|do i|are my) (?:subscribed to|paying for(?: every month)?|pay for every month|subscriptions?)|(?:find|list|check) (?:all )?my subscriptions|my subscriptions|which subscriptions do i (?:have|pay for)|how much (?:do i pay for|are my|do) subscriptions?(?: cost(?: me)?)?|(?:did|has) (?:any of )?my subscriptions? (?:get|gotten|got|become) more expensive|which (?:of my )?subscriptions? (?:got|went up|are) ?(?:more expensive|up)?)$/.test(t)) return 'subs';
  return null;
}

/** People whose last word is a question he has not answered for at least two days. mails: his inbox; sent: what he sent; chats: [{ name, address, messages }] */
export function waitingOn({ mails = [], sent = [], chats = [], now = Date.now(), least = 2 * DAY, most = 14 * DAY }) {
  const out = new Map(), old = (at) => now - at >= least && now - at <= most, put = (x) => { const k = x.name.toLowerCase(), was = out.get(k); if (!was || was.at < x.at) out.set(k, x); };
  const wrote = new Set(sent.map((s) => s.to).filter(Boolean)), last = new Map(); for (const m of mails) if (!last.has(m.thread || m.id) || last.get(m.thread || m.id).at < m.at) last.set(m.thread || m.id, m);
  for (const m of last.values()) {
    if (!old(m.at) || ROBOT.test(m.address) || sent.some((s) => s.at >= m.at && ((s.thread && s.thread === m.thread) || s.to === m.address))) continue;
    if (/unsubscribe|view (?:this|it) in (?:your|a) browser|הסר מרשימת/i.test(m.text) || !(ASKS.test(`${m.subject} ${m.text.slice(0, 1500)}`) && (wrote.has(m.address) || /^re:/i.test(m.subject) || !/\b(?:llc|inc|ltd)\b|\.(?:shop|store)$/i.test(`${m.name} ${m.address}`)))) continue;
    put({ name: clean(m.name || m.address, 30), at: m.at, about: clean(m.subject.replace(/^(?:(?:re|fwd?):\s*)+/i, ''), 50), via: 'email' });
  }
  for (const c of chats) {
    const m = c.messages.at(-1); if (!m || m.fromMe || !old(m.at) || c.messages.filter((x) => !x.fromMe).length === 0) continue; const tail = []; for (let i = c.messages.length - 1; i >= 0 && !c.messages[i].fromMe; i--) tail.push(c.messages[i].text);
    if (!tail.some((t) => ASKS.test(t))) continue;
    put({ name: c.address, address: c.address, wrote: c.messages.some((x) => x.fromMe), at: m.at, about: '', via: 'Messages' });
  }
  return [...out.values()].sort((a, b) => a.at - b.at).slice(0, 8);
}

const STEPS = [['delivered', /\b(?:was|has been|been|is|successfully) delivered\b|\bdelivered\b(?! by)(?! to your door by)|נמסר/i], ['ready to pick up', /ready (?:for|to be) (?:pick ?up|collect)|(?:waiting|available) (?:for you )?(?:at|for) (?:the |a )?(?:pick ?up|collection|post)|ממתינ|מוכן לאיסוף/i], ['out for delivery', /out for delivery|arriving today|will be delivered today|יצא(?:ה)? לחלוקה/i], ['on its way', /\bshipped\b|on (?:its|the) way|in transit|has (?:left|departed)|dispatched|נשלח|בדרך אליך/i]];
const TRACK = [/\b(1Z[0-9A-Z]{16})\b/, /\b([A-Z]{2}\d{9}[A-Z]{2})\b/, /\b(TBA\d{10,14})\b/, /(?:tracking (?:number|no\.?|id|code)|מספר (?:מעקב|משלוח))[^A-Z0-9]{0,12}([A-Z0-9]{8,24})\b/i];
export const PACKAGES = 'newer_than:21d {subject:shipped subject:delivery subject:delivered subject:tracking subject:"on its way" subject:package subject:parcel subject:dispatched subject:משלוח subject:חבילה subject:נשלחה}';
/** Shipping mails → [{ shop, step, at, track, due }], one per parcel, the newest news of each. Delivered ones stay for two days. */
export function packagesIn(mails, { now = Date.now() } = {}) {
  const by = new Map();
  for (const m of [...mails].sort((a, b) => a.at - b.at)) {
    const all = `${m.subject}\n${m.text.slice(0, 3000)}`; if (/\b(?:food|meal|courier wanted|newsletter|% off|free (?:shipping|delivery) on)\b/i.test(m.subject)) continue;
    const step = (STEPS.find(([, re]) => re.test(m.subject)) ?? STEPS.find(([, re]) => re.test(m.text.slice(0, 700))))?.[0]; if (!step) continue;
    const track = TRACK.map((re) => re.exec(all)?.[1]).find((x) => x && /\d{4}/.test(x)) ?? null, order = /(?:order|הזמנה)(?: (?:number|no\.?|id|מספר))?\s*[#:]?\s*#?([A-Z0-9][A-Z0-9-]{4,24})/i.exec(all)?.[1], id = order && /\d{3}/.test(order) ? order : null;
    const due = /(?:arriv(?:es|ing)|expected|estimated delivery(?: date)?|deliver(?:y|ed) by)[: ]+(?:on |by )?((?:(?:mon|tues|wednes|thurs|fri|satur|sun)day,? ?)?(?:\d{1,2} [A-Z][a-z]{2,8}|[A-Z][a-z]{2,8} \d{1,2})|today|tomorrow|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/i.exec(all)?.[1] ?? null;
    const shop = clean(m.name || m.address.split('@')[1], 30), key = [...by.keys()].find((k) => { const p = by.get(k); return (track && p.track === track) || (id && p.order === id); }) ?? track ?? id ?? `${m.address}|${m.thread || clean(m.subject)}`, was = by.get(key);
    by.set(key, { shop: was?.shop ?? shop, step, at: m.at, track: track ?? was?.track ?? null, order: id ?? was?.order ?? null, due: step === 'delivered' ? null : due ?? was?.due ?? null });
  }
  return [...by.values()].filter((p) => p.step !== 'delivered' || now - p.at < 2 * DAY).sort((a, b) => b.at - a.at).slice(0, 8);
}

export const RECEIPTS = 'newer_than:100d {subject:receipt subject:invoice subject:renewal subject:renewed subject:subscription subject:membership subject:"your payment" subject:"payment received" subject:קבלה subject:חשבונית subject:מנוי}';
const SIGNS = { $: 'USD', '€': 'EUR', '£': 'GBP', '₪': 'ILS', usd: 'USD', eur: 'EUR', gbp: 'GBP', ils: 'ILS', nis: 'ILS' }, SHOW = { USD: '$', EUR: '€', GBP: '£', ILS: '₪' };
export function amountIn(text) {
  const N = '(\\d{1,3}(?:[,.]\\d{3})*(?:[.,]\\d{2})|\\d{1,5})(?!\\d)', S = '(\\$|€|£|₪|usd|eur|gbp|ils|nis)', re = new RegExp(`${S}\\s?${N}|${N}\\s?${S}`, 'i'), good = /(?:total|amount (?:paid|due|charged)|charged|you paid|payment of|סה"?כ|סכום)/ig; let m, at = null;
  while ((m = good.exec(text))) { const x = re.exec(text.slice(m.index, m.index + 80)); if (x) at = x; } at ??= re.exec(text); if (!at) return null;
  const raw = at[2] ?? at[3], n = Number(raw.replace(/[.,](?=\d{3}(?:\D|$))/g, '').replace(',', '.')); return n > 0 && n < 5000 ? { n, cur: SIGNS[(at[1] ?? at[4]).toLowerCase()] } : null;
}
export const cash = (a) => `${SHOW[a.cur] ?? ''}${Number.isInteger(a.n) ? a.n : a.n.toFixed(2)}`;
/** Receipts → what comes back: [{ name, amount, every, last }]. It counts when the mail itself speaks of a subscription, or the same sender charged about a month apart. */
export function subsIn(mails) {
  const by = new Map(); for (const m of mails) { const via = /^(?:apple|google play|paypal|stripe)\b/i.test(m.name) ? [...`${m.subject}\n${m.text.slice(0, 1200)}`.matchAll(/(?:payment to|receipt from|subscription to|you paid|paid to|קבלה מ)\s+([A-Z][\w .&'-]{1,28}?)(?=[,.!\n(]|\s(?:for|on|was|has|is|of|at)\b|$)/g)].map((x) => x[1]).find((x) => !m.name.toLowerCase().startsWith(x.toLowerCase())) : null, name = clean(via ?? (m.name || m.address.split('@')[1]), 30).replace(/\s*(?:billing|receipts?|payments?|invoices?|support|team|inc\.?,?|llc|ltd\.?)$/i, '').trim(); if (!name) continue; const k = name.toLowerCase(); if (!by.has(k)) by.set(k, { name, mails: [] }); by.get(k).mails.push(m); }
  const out = [];
  for (const { name, mails: l } of by.values()) {
    l.sort((a, b) => b.at - a.at); const text = l.map((m) => `${m.subject}\n${m.text.slice(0, 2500)}`).join('\n'), gaps = l.slice(1).map((m, i) => (l[i].at - m.at) / DAY).filter((d) => d > 3), monthly = gaps.some((d) => d >= 26 && d <= 35);
    if (/\b(?:subscription|membership) (?:has been |was |is )?(?:cancel+ed|ended|expired)|\bbeen cancel+ed\b/i.test(`${l[0].subject}\n${l[0].text.slice(0, 600)}`)) continue; if (!monthly && !/\bsubscri(?:ption|bed)\b|\bmembership\b|\bauto-?renew|\brenew(?:s|al|ed)\b|מנוי/i.test(text)) continue;
    const paid = l.map((m) => ({ at: m.at, a: amountIn(`${m.subject}\n${m.text.slice(0, 2500)}`) })).filter((x) => x.a), amount = paid[0]?.a ?? null; // 1 Jan: one with no price in its mail is kept, and said so
    // More expensive than the time before: only two receipts of the same kind are compared (a month apart, the same money), never a one-off next to a subscription.
    const before = monthly && amount ? paid.slice(1).find((x) => x.a.cur === amount.cur && paid[0].at - x.at > 20 * DAY && paid[0].at - x.at < 45 * DAY)?.a : null, was = before && amount.n > before.n * 1.02 && amount.n < before.n * 2.5 ? before : null;
    out.push({ name, amount, every: monthly || !/\b(?:yearly|annual(?:ly)?|per year|\/ ?ye?a?r|12 months)\b/i.test(l[0].text) ? 'month' : 'year', last: l[0].at, ...(was ? { was } : {}) });
  }
  return out.sort((a, b) => (b.amount?.n ?? -1) - (a.amount?.n ?? -1)).slice(0, 15);
}
/** What costs more than before: from two receipts, or from what was remembered (known: { name: { n, cur, every } }). → [{ name, amount, was, every }] */
export function risesIn(subs, known = {}) { return subs.map((s) => { const k = known[s.name.toLowerCase()], was = s.was ?? (k && s.amount && k.cur === s.amount.cur && k.every === s.every && s.amount.n > k.n * 1.02 && s.amount.n < k.n * 2.5 ? { n: k.n, cur: k.cur } : null); return was ? { ...s, was } : null; }).filter(Boolean); }
export function perMonth(subs) { const t = {}; for (const s of subs) if (s.amount) t[s.amount.cur] = (t[s.amount.cur] ?? 0) + s.amount.n / (s.every === 'year' ? 12 : 1); return Object.entries(t).map(([cur, n]) => cash({ cur, n: Math.round(n * 100) / 100 })).join(' and '); }

/** createFinds({ read(slug, args), gmail(), chats(days), nameFor(address) -> Promise<name or null> }) → { said(text), brief(), cards(), tick() } */
export function createFinds({ read, gmail = () => false, chats = async () => [], store = { load: () => ({}), save: async () => {} }, nameFor = async () => null, log = () => {}, changed = () => {}, now = Date.now }) {
  let kept = { waiting: null, packages: null, subs: null, at: 0 }, going = null;
  async function mails(query, n) { const raw = await read('GMAIL_FETCH_EMAILS', { query, max_results: n, include_payload: false, verbose: true }), list = Array.isArray(raw?.messages) ? raw.messages : []; return mailsOf(raw).map((m) => ({ ...m, to: (/[^\s<>"',;]+@[^\s<>"',;]+/.exec(String(list.find((x) => String(x.messageId ?? x.message_id ?? x.id ?? '') === m.id)?.to ?? ''))?.[0] ?? '').toLowerCase() })); }
  const FIND = {
    async waiting() {
      let inbox = [], sent = [], talk = [], bad = []; if (gmail()) { try { inbox = await mails('in:inbox newer_than:14d -category:promotions -category:social -category:forums -category:updates', 30); sent = await mails('in:sent newer_than:14d', 30); } catch { inbox = []; bad.push('your mail'); } } else bad.push('your mail (Gmail is not connected)');
      try { talk = await chats(14); } catch { bad.push('Messages'); } if (bad.length === 2) throw new Error('nothing to read'); const l = [];
      for (const { address, wrote, ...x } of waitingOn({ mails: inbox, sent, chats: talk, now: now() })) {
        if (!address) { l.push(x); continue; } const name = await Promise.resolve(nameFor(address)).catch(() => null); if (!name && !wrote) continue; // someone he never wrote to and does not know: a shop or a code
        l.push({ ...x, name: clean(name ?? (address.includes('@') ? address : `the number ending in ${address.slice(-4)}`), 30) });
      }
      return Object.assign(l, { bad });
    },
    async packages() { return packagesIn(await mails(PACKAGES, 30), { now: now() }); }, async subs() {
      const l = subsIn(await mails(RECEIPTS, 60)), known = store.load()?.known ?? {}, up = new Map(risesIn(l, known).map((r) => [r.name, r])); const next = { ...known }; for (const s of l) if (s.amount) next[s.name.toLowerCase()] = { n: s.amount.n, cur: s.amount.cur, every: s.every };
      const rose = [...(store.load()?.rose ?? []).filter((r) => now() - r.at < 60 * DAY && !up.has(r.name)), ...[...up.values()].map((r) => ({ name: r.name, was: r.was, amount: r.amount, every: r.every, at: r.last ?? now() }))]; await store.save({ ...store.load(), known: next, rose, at: now() }); return l.map((s) => { const r = rose.find((x) => x.name === s.name); return r ? { ...s, was: r.was } : s; });
    },
  };
  async function get(kind) { const r = await FIND[kind](); kept = { ...kept, [kind]: r, at: now() }; log('mail_finds', { kind, n: r.length }); changed(); return r; }
  const SAY = {
    waiting: (l) => `${l.length ? `${l.length === 1 ? 'One person is' : `${l.length} people are`} waiting for your answer: ${l.slice(0, 5).map((x) => `${x.name}, ${span(daysAgo(x.at, now()))}${x.about ? `, about “${x.about}”` : ''}`).join('; ')}.${l.length > 5 ? ' The rest is on the People screen.' : ''} Shall I write an answer? Say who.` : 'Nobody has been waiting for your answer for more than two days.'}${l.bad?.length ? ` I could not read ${l.bad.join(' and ')}.` : ''}`,
    packages: (l) => (l.length ? `${l.length === 1 ? 'One package' : `${l.length} packages`}: ${l.slice(0, 5).map((p) => `${p.shop}, ${p.step}${p.due ? `, expected ${p.due}` : ''}`).join('; ')}.` : 'I see no packages on the way in your mail from the last three weeks.'),
    subs: (l) => (l.length ? `I found ${l.length === 1 ? 'one' : l.length} in your mail, ${perMonth(l) ? `about ${perMonth(l)} a month in total${l.some((s) => !s.amount) ? ', not counting those with no price' : ''}` : 'with no prices in the mail, so I have no total'}: ${l.slice(0, 10).map((s) => (s.amount ? `${s.name}, ${cash(s.amount)} a ${s.every}${s.was ? `, it was ${cash(s.was)}` : ''}` : `${s.name}, price not in the mail`)).join('; ')}.${l.length > 10 ? ' The rest is on the People screen.' : ''} Some may not send receipts, so this can be incomplete.` : 'I found no subscriptions in your mail from the last three months. Some do not send receipts.'),
  };
  return {
    /** Prices that went up, for the quiet check: his receipts are looked at once in three days. → [{ id, text }] */
    async rises() { if (!gmail()) return []; if (now() - (store.load()?.at ?? 0) > 3 * DAY) await get('subs'); return (store.load()?.rose ?? []).filter((r) => now() - r.at < 14 * DAY && !(store.load()?.said ?? []).includes(`${r.name}:${r.amount.n}`)).map((r) => ({ id: `${r.name}:${r.amount.n}`, text: `${r.name} costs more now: ${cash(r.amount)} a ${r.every}, it was ${cash(r.was)}.` })); },
    async risesSaid(ids) { await store.save({ ...store.load(), said: [...(store.load()?.said ?? []), ...ids].slice(-60) }); }, waitingNow: () => (now() - kept.at < 6 * 36e5 ? kept : null), look: (kind) => get(kind),
    said(text) {
      const kind = parseFind(text); if (!kind) return null; if (kind !== 'waiting' && !gmail()) return Promise.resolve('I need your Gmail for that, and it is not connected. Say “connect Gmail”.');
      return get(kind).then(SAY[kind], (e) => { log('mail_finds', { kind, error: String(e?.message ?? e).slice(0, 120) }); return /nothing to read/.test(String(e?.message)) ? 'I can read neither your mail nor Messages. Say “connect Gmail”, and give me Full Disk Access for Messages: the Connect screen shows how.' : 'I could not read your mail just now. Try again in a minute.'; });
    },
    /** One line of facts for the briefing, or ''. Never longer than eight seconds. */
    async brief() { going ??= Promise.allSettled([get('waiting'), gmail() ? get('packages') : []]).finally(() => { going = null; }); let t; await Promise.race([going, new Promise((r) => { t = setTimeout(r, 8000); })]); clearTimeout(t); if (now() - kept.at > 36e5) return ''; const today = (kept.packages ?? []).filter((p) => p.step !== 'on its way'); return [kept.waiting?.length ? `Waiting for his answer: ${kept.waiting.slice(0, 3).map((x) => `${x.name} (${span(daysAgo(x.at, now()))})`).join(', ')}.` : '', today.length ? `Packages: ${today.slice(0, 3).map((p) => `${p.shop} is ${p.step}`).join(', ')}.` : ''].filter(Boolean).join(' '); },
    cards() {
      const w = kept.waiting, p = kept.packages, s = kept.subs;
      return [{ title: 'Waiting for you', zone: 'main', aside: w?.length ? String(w.length) : '', lines: (w ?? []).map((x) => ({ text: x.name, face: x.name.split(/\s+/).slice(0, 2).map((y) => [...y][0]).join('').toUpperCase(), sub: `${span(daysAgo(x.at, now()))} · ${x.about || x.via}`, acts: [{ label: 'Write', fill: x.via === 'email' ? `Draft an answer to ${x.name}’s email` : `Tell ${x.name} ` }] })), note: w ? (w.length ? '' : 'Nobody has waited more than two days.') : 'People you have not answered for more than two days, from your mail and Messages.', buttons: [{ label: w ? 'Look again' : 'Look now', do: 'find:waiting' }] },
        { title: 'Packages', zone: 'side', tuck: true, hint: p?.length ? String(p.length) : '', lines: (p ?? []).map((x) => ({ text: x.shop, sub: [x.step, x.due && `expected ${x.due}`, x.track].filter(Boolean).join(' · ') })), note: p ? (p.length ? '' : 'Nothing on the way.') : 'What is on its way to you, from your mail.', buttons: [{ label: p ? 'Look again' : 'Look now', do: 'find:packages' }] },
        { title: 'Subscriptions', zone: 'side', tuck: true, hint: s?.length && perMonth(s) ? `${perMonth(s)} a month` : '', lines: (s ?? []).map((x) => ({ text: x.name, sub: x.amount ? `${cash(x.amount)} a ${x.every}${x.was ? ` · up from ${cash(x.was)}` : ''}` : 'price not in the mail' })), note: s ? (s.length ? 'Some don’t send receipts, so this can be incomplete.' : 'None found in your mail.') : 'What you pay for again and again, from the receipts in your mail.', buttons: [{ label: s ? 'Look again' : 'Look now', do: 'find:subs' }] }];
    },
    async press(kind) { if (!FIND[kind]) return null; if (kind !== 'waiting' && !gmail()) return 'Gmail is not connected. Say “connect Gmail”.'; return get(kind).then(() => null, () => 'I could not read your mail just now.'); },
  };
}
