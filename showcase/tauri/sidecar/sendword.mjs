// "Send a message to Erez" from the phone, as one conversation: who, what, a card with the whole message, and Send. No model in it: his logs showed one
// looking up the right friend and then writing to another number, and taking "just say hi" for a new request.
import { clip, tidy } from './phrases.mjs';

const SELF = /^(?:me|myself|my ?self|my own (?:phone|number|whats ?app|chat)|my (?:phone|number))$/i;
const NOBODY = /^(?:him|her|them|it|you|us|someone|somebody|everyone|instinct|jarvis|claude|a|an|the|my)$/i;
const APP = '(?: (?:on|in|by|via|with|through|using) (whats ?app|(?:i ?)?messages?|imessages?|sms|text))';
const chan = (s) => (/whats/i.test(s ?? '') ? 'whatsapp' : /sms/i.test(s ?? '') ? 'sms' : s ? 'imessage' : null);
const SEP = '(?:\\s*[:,]\\s*|\\s+)(?:(?:and )?(?:saying|say(?:s|ing)?(?: that)?|tell(?:ing)? (?:him|her|them)(?: that)?)|that says|with the text)(?:\\s*[:,]\\s*|\\s+)|\\s*:\\s*|\\s*,\\s*';
const NUM = /^(\+?\d[\d\s().-]{5,}\d)(?:\s+(\D.*))?$/; // a number instead of a name, perhaps with the message right after it
const WA = '(?:whats ?app|(?:i ?)?messages?|imessages?|sms)', LEADIN = /^(?:i (?:want|need|would like)(?: you)? to |i['’]?d like(?: you)? to |go ahead and |try to )/i;
const INTO = new RegExp(`^(?:(?:open|use|go to|go into|on|in|through|via) (${WA})(?: app)?(?:,? and then |,? then |,? and |,? to |, | ))`, 'i');
const THING = /^(?:an? |the |my |this |that |these |those |it\b|them\b|some |e-?mail|link|file|photo|picture|message|text|whats ?app|money|report)/i; // "send the report to Dana" is a file, not words for Dana
/** "Erez on WhatsApp that I am late" → name, app and words, however he orders them. */
function pieces(rest, channel) {
  const x = new RegExp(`^(.+?)(?:${SEP})(.+)$`, 'is').exec(rest), mid = new RegExp(`^(.+?)${APP}(?: (?:that |saying |to say )?(.+))?$`, 'is').exec(x ? x[1] : rest); let name = x ? x[1] : rest, text = x ? x[2] : null, loose = false;
  if (mid) { channel = chan(mid[2]); name = mid[1]; if (mid[3]) text = x ? `${mid[3]} ${text}` : mid[3]; }
  name = name.replace(/^(?:my friend|my) /i, '').trim(); if (!text && !NUM.test(name) && /\s/.test(name)) loose = true;
  return { name, text, channel, loose };
}
/** → { who, text?, channel?, loose?, soft? }, { who: null } (nobody named), { again: true, channel } ("send it on WhatsApp instead"), or null.
 *  loose: "text Erez hi there", where only his contacts can tell the name from the words. soft: only when that name really is in his contacts. */
/** "send a message to the family group saying I'm late" → { group, text }. WhatsApp lets no app write into a group by its name, so the words go there and he picks the group. */
export function parseGroup(said) {
  const t = tidy(said).replace(LEADIN, ''); if (!t || t.length > 700) return null;
  const m = /^(?:(?:send|write)(?: out)? (?:an? |another )?(?:new )?(?:text|message|whats ?app)(?: message)?(?: (?:on|in|via|through) whats ?app)? (?:to|in(?:to)?) |(?:text|message|whats ?app|tell) )(?:the |my |our )?(.{0,50}?) ?\b(?:group(?: chat)?|groupchat)(?: (?:on|in|via|through) whats ?app)?(?:[,:]? (?:saying|that says|that|to say|with(?: the text)?)|[,:])? (.+)$/is.exec(t);
  return m && !/\b(?:group|saying|says|that|to|tell|is|are)\b/i.test(m[1]) ? { group: m[1].trim(), text: unquote(m[2].trim()) } : null;
}
export function parseSend(said) {
  let t = tidy(said).replace(LEADIN, ''); if (!t || t.length > 700) return null; let m, channel = null, soft = false;
  if ((m = /^(?:no,? )?(?:(?:send|do|try)(?: (?:it|that|this|the message|the same(?: message| thing)?))?(?: again)? )?(?:on|in|through|via|with|by|using) (?:the |my )?(whats ?app|messages|imessage|sms)(?: app)?(?: instead| please)?$/i.exec(t)) || (m = /^use (whats ?app|messages|imessage|sms)(?: instead| for (?:it|that|this))?$/i.exec(t))) return { again: true, channel: chan(/^mess/i.test(m[1]) ? 'messages' : m[1]) };
  if ((m = INTO.exec(t))) { channel = chan(m[1]); t = t.slice(m[0].length); soft = /^send (?!an? )/i.test(t); }
  const out = (p) => { const own = /^(me|myself|my ?self)\b[ ,:]*(.*)$/is.exec(p.name); if (own && !p.text && own[2]) p = { ...p, name: own[1], text: own[2].replace(/^(?:that |saying |to say )/i, ''), loose: false }; if (/^me$/i.test(p.name) && !/\bto me\b/i.test(t)) return null; /* "text me when done" is a wish, not a message */ if (!who(p.name)) return null; return { who: p.name, ...(p.text ? { text: unquote(p.text) } : {}), ...(p.channel ? { channel: p.channel } : {}), ...(p.loose ? { loose: true } : {}), ...(soft ? { soft: true } : {}) }; };
  if ((m = /^(?:send|write)(?: out)? (?:an? |another )?(?:new )?(text|message|imessage|whats ?app|sms)(?: message)?(?: (?:on|in|by|via|with|through|using) (whats ?app|imessage|messages|sms))?(?: to (?:someone|somebody|a friend))?$/i.exec(t))) return { who: null, ...(m[2] || /whats|sms/i.test(m[1]) || channel ? { channel: chan(m[2] ?? (/whats|sms/i.test(m[1]) ? m[1] : null)) ?? channel } : {}) };
  if ((m = /^(?:send|write)(?: out)? (?:an? |another )?(?:new )?(text|message|imessage|whats ?app|sms)(?: message)?(?: (?:on|in|by|via|with|through|using) (whats ?app|imessage|messages|sms))? to (.+)$/is.exec(t))) return out(pieces(m[3], m[2] ? chan(m[2]) : /whats|sms/i.test(m[1]) ? chan(m[1]) : channel));
  if ((m = /^(?:send|write) (?!an? |the |it |this |that )(.+?) an? (?:new )?(text|message|imessage|whats ?app|sms)(?: message)?\b(.*)$/is.exec(t))) return out(pieces(m[1] + m[3], /whats|sms/i.test(m[2]) ? chan(m[2]) : channel));
  if ((m = /^(text|message|whats ?app) (?!messages?\b)(.+)$/is.exec(t))) {
    if (/whats/i.test(m[1])) channel = 'whatsapp'; const n = NUM.exec(m[2]); if (n?.[2] && !new RegExp(`^${APP.trim()}`, 'i').test(` ${n[2]}`) && !new RegExp(`^(?:${SEP})`, 'i').test(` ${n[2]}`)) return { who: n[1].trim(), text: unquote(n[2]), ...(channel ? { channel } : {}) };
    return out(pieces(m[2], channel));
  }
  // "tell Erez on WhatsApp that I'm late", "reply to Erez on WhatsApp ok", "send hi to Erez on WhatsApp": sure enough only with the app named; else only for a name in his contacts.
  if ((m = /^(?:tell|reply to|answer|write to|let) (.+)$/is.exec(t)) && !/^(?:me|him|her|them|us|jarvis|instinct|claude|siri|the|a|an|my mac)\b/i.test(m[1])) { const p = pieces(m[1].replace(/ know(?= that| i | we |,|$)/i, ''), channel); if (!p.channel) soft = true; if (!p.text && !p.loose) return null; return out(p); }
  if ((m = new RegExp(`^(?:send|say|write) (.+) to (.+?)(?:${APP})?$`, 'is').exec(t)) && !THING.test(m[1])) { if (m[3]) channel = chan(m[3]); soft = true; return out({ name: m[2].replace(/^my /i, '').trim(), text: m[1], channel, loose: false }); }
  if (soft && channel && (m = /^send (.+)$/is.exec(t)) && !THING.test(m[1])) return out(pieces(m[1], channel));
  return null;
}
/** "always use WhatsApp for messages" → the app, or null */
export const parseSendDefault = (said) => { const m = /^(?:from now on,? )?(?:always |please always )?(?:use|send(?: my)? (?:messages|texts)(?: with| on| through| via| in)?|text(?: people)?(?: on| through| with| via)?) (whats ?app|imessage|messages)(?: for (?:all )?(?:my )?(?:messages|texts|texting|everyone|everything)| by default| from now on)$/i.exec(tidy(said)) ?? /^always (?:use|send (?:messages |texts )?(?:on|through|with|via)|text (?:people )?(?:on|through|with|via)) (whats ?app|imessage|messages)$/i.exec(tidy(said)); return m ? chan(/^mess/i.test(m[1]) ? 'messages' : m[1]) : null; };
const who = (n) => { const s = String(n ?? '').trim(); return SELF.test(s) || s.length > 1 && s.length <= 60 && s.split(' ').length <= 6 && !NOBODY.test(s.split(' ')[0]) && !/@|https?:/.test(s); };
const unquote = (s) => s.trim().replace(/^["“'](.*)["”']$/s, '$1');
const YES = /^(?:yes|yeah|yep|yup|sure|right|correct|exactly|ok(?:ay)?|that(?:[’']s)?(?: the)? (?:one|right|him|her)|him|her|כן|נכון)(?:[, ].{0,30})?$/i;
const NO = /^(?:no|cancel(?: it| that)?|never ?mind|forget it|stop|don[’']?t(?: send(?: it)?)?|לא|בטל)$/i;

/** number(words) → +E.164 or null (a number he said, saved in his contacts or not), contacts.find(name) → { ok, matches, reason }, address(person, channel) → { address } | null, deliver({ to, text, channel, picked }) → the tool's own result (it asks for his OK) */
export function createSendWord({ contacts, address, me = null, setMine = () => {}, merge = (l) => l, number = () => null, deliver, prefer = { get: () => null, set: () => {} }, now = Date.now, log = () => {}, liveMs = 3 * 60_000 }) {
  let s = null, last = null; const LIVE = liveMs, // last: what was sent just now, for "send it on WhatsApp instead"
    open = () => { if (s && now() - s.at > LIVE) s = null; return s; };
  const tail = (p) => { const a = address(p, s?.channel ?? 'imessage'); return a?.address ? `, ${a.address.includes('@') ? a.address : `number ending ${a.address.slice(-4)}`}` : ''; };
  async function find(name) { const r = await contacts.find(name); return r?.ok ? { list: merge(r.matches ?? []), near: r.near ?? [] } : { list: [], near: [], why: r?.reason ?? 'I could not read your contacts.' }; }
  async function next() {
    s.at = now();
    if (!s.person && me && SELF.test(s.who ?? '')) {
      const mine = s, p = await me(); if (s !== mine) return null; s.self = true; s.channel ??= prefer.get('yourself') ?? undefined;
      if (!p || !address(p, s.channel ?? 'imessage')) { s.step = 'mine'; return 'I don’t have your own number yet. What is it? I remember it for next time.'; }
      s.person = { ...p, name: 'yourself', me: true };
    }
    if (!s.person && NUM.test(s.who)) {
      const n = number(s.who); if (!n) { s.step = 'who'; return 'That does not look like a whole phone number. Say it again, with the country code if it is not a local one.'; }
      s.person = { name: n, phones: [{ value: n }], emails: [], literal: true };
    }
    if (!s.who && !s.person) { s.step = 'who'; return 'Who should I send it to?'; }
    if (!s.person) {
      const mine = s, f = await find(s.who); if (s !== mine) return null; if (!f.list.length) { const w = s.who; if (s.soft) { s = null; return null; } if (f.why) { s = null; return f.why; }
        if (f.near.length) { s.step = 'which'; s.list = f.near.slice(0, 3); return `I can’t find ${clip(w, 40)} in your contacts. Do you mean ${s.list.map((p) => p.name).join(', or ')}?`; }
        s.step = 'who'; return `I can’t find ${clip(w, 40)} in your contacts. Say the name as it is saved there, or their phone number.`; }
      const same = f.list.filter((p) => p.name.toLowerCase() === s.who.toLowerCase()), list = same.length === 1 ? same : f.list;
      if (list.length > 1) { s.step = 'which'; s.list = list.slice(0, 4); return `Which one: ${s.list.map((p) => `${p.name}${s.list.filter((q) => q.name === p.name).length > 1 ? tail(p) : ''}`).join(', or ')}?`; }
      s.person = list[0];
    }
    s.channel ??= prefer.get(s.person.name) ?? undefined;
    const a = address(s.person, s.channel ?? 'imessage'); if (!a) { const p = s.person.name; s = null; return `${p} has no number I can use in your contacts, so I sent nothing.`; }
    if (!s.text) { s.step = 'text'; return `What should I say to ${s.person.name}?`; }
    const job = { to: s.person.name, text: clip2(s.text), channel: s.channel ?? 'imessage', picked: { name: s.person.name, address: a.address, person: s.person, ...(s.person.literal ? { literal: true } : {}), ...(s.person.me ? { me: true } : {}) } }; s = null;
    const r = String(await deliver(job)); const kind = /^Outcome: (SENT NOT CONFIRMED|SENT|NOT SENT)\. ?/.exec(r)?.[1]; log('send_word', { outcome: kind ?? 'error', channel: job.channel }); last = { ...job, person: job.picked.person, at: now() };
    if (kind === 'SENT') { prefer.set(job.to, job.channel); return `Sent to ${job.to}${job.channel === 'whatsapp' ? ' on WhatsApp' : ''}.`; } const why = r.replace(/^Outcome: [A-Z ]+\. ?/, '').replace(/\nSay only this outcome[\s\S]*$/, '').trim();
    return kind === 'NOT SENT' && /did not say yes/.test(why) ? `Not sent, because you did not allow it.${job.channel === 'whatsapp' ? ' It is still typed in WhatsApp.' : ''}` : why || 'I could not send it.';
  }
  return {
    waiting: () => !!open(),
    /** A new conversation: a message that was still being put together is left alone. */
    drop() { s = null; },
    /** → a promise of the line for him, or null when this is not about a message. */
    handle(said) {
      const t = String(said ?? '').trim(), p = parseSend(t); if (!t || t.startsWith('(')) return null;
      if (p?.again) { // the open message changes its app; else what was just sent goes the other way
        if (open()) { s.channel = p.channel; return next(); }
        if (!last || now() - last.at > 15 * 60_000) return null; s = { who: last.to, person: last.person, text: last.text, channel: p.channel, at: now() }; return next();
      }
      if (p) return (async () => {
        s = { ...p, at: now() };
        if (p.loose) { // "text Amit Palida" or "text Amit I am late": the longest name his contacts know, the rest is the message
          const w = p.who.split(' '); let hit = 0, close = 0; for (let k = Math.min(3, w.length); k > 0 && !hit; k--) { const mine = s, f = await find(w.slice(0, k).join(' ')); if (s !== mine) return null; if (f.list.length) hit = k; else if (f.near.length) close = k; }
          if (!hit && p.soft) { s = null; return null; } hit ||= close; // nobody by that name, but one that sounds like it: next() asks
          if (hit && hit < w.length) { s.who = w.slice(0, hit).join(' '); s.text = w.slice(hit).join(' '); }
        }
        return next();
      })();
      if (!open()) return null; const u = tidy(t);
      if (NO.test(u)) { s = null; return Promise.resolve('OK. I sent nothing.'); }
      const c = /^(?:send it |do it )?(?:on|in|by|with|through|using|use) (?:the |my )?(whats ?app|mess\w*|imess\w*|sms|text)(?: app)?$/i.exec(u); if (c) { s.channel = chan(/^i?mess/i.test(c[1]) ? 'messages' : c[1]); return next(); }
      // "Who?" is answered with a name: a question or a request is about something else. "What should I say?" is answered with anything ("call me when you can",
      // "what time are you coming?"), as long as it comes right after; later on, what sounds like a request is one.
      const other = /^(?:what|who|where|when|why|how|which|is|are|am|do|does|did|can|could|will|would|should|open|close|call|navigate|play|pause|stop|skip|remind|set|turn|add|show|tell|give|read|check|find|search|start|take|make|create|cancel|delete|note|focus|mute)\b/i.test(u) && u.split(' ').length > 1;
      if (other && (s.step === 'who' || (s.step === 'text' && now() - s.at > 30_000))) { s = null; return null; }
      if (s.step === 'which' && /\bwhats ?app\b/i.test(u)) { s.channel = 'whatsapp'; const l = s.list.filter((x) => address(x, 'whatsapp')); if (l.length === 1) { s.person = l[0]; return next(); } }
      if (s.step === 'which') { const q = u.toLowerCase(), i = s.list.length === 1 && YES.test(u) ? 0 : /\b(?:first|1)\b/.test(q) ? 0 : /\b(?:second|2)\b/.test(q) ? 1 : /\b(?:third|3)\b/.test(q) ? 2 : -1, hit = s.list[i] ?? s.list.filter((x) => x.name.toLowerCase().includes(q) || q.includes(x.name.toLowerCase()) || String(address(x, s.channel ?? 'imessage')?.address ?? '').endsWith(q))[0]; if (!hit) { if (other) { s = null; return null; } if (s.list.length === 1 && q.length > 1) { s.who = u.replace(/^(?:no|not him|not her)[,. ]+/i, ''); s.step = 'who'; return next(); } return Promise.resolve(`Say the full name: ${s.list.map((x) => x.name).join(', or ')}.`); } s.person = hit; return next(); }
      // The number inside whatever he said around it ("it's 054 123 4567, thanks", "zero five four…"): 25 December, "It's [number]... never mind" was turned down.
      // Something else entirely (no digits in it): the message is dropped and what he said is answered as itself. On 25 December every question after
      // the number was asked ("how far did I walk?") got "that does not look like a whole phone number".
      if (s.step === 'mine') { const d = numberIn(u); if (!d) { s = null; return null; } const n = number(d); if (!n) return Promise.resolve('That does not look like a whole phone number. Say it again, or type it in the Jarvis app on your phone.'); setMine(n); return next(); }
      if (s.step === 'who') { s.who = u; return next(); }
      if (/^(?:search|look|find|check)(?: (?:it|him|her|them))?(?: up)?$/i.test(u)) return Promise.resolve(`I have ${s.person.name}${tail(s.person)}. What should I say?`);
      s.text = unquote(t.replace(/[\s]+$/, '').replace(/^(?:just |please |ok |okay )*(?:(?:say|write|send)(?: (?:him|her|them))?|tell (?:him|her|them)(?: that)?)[,:]? +/i, '')); return next();
    },
  };
}
const DIGIT = { zero: '0', oh: '0', o: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9' };
/** The phone number in a sentence: spoken digits turned into digits, then the first run of 7 to 15 of them (with +, spaces, dashes, dots or brackets). → that run, or null. */
export function numberIn(text) {
  const t = String(text ?? '').toLowerCase().replace(/\b(zero|oh|one|two|three|four|five|six|seven|eight|nine)\b/g, (w) => DIGIT[w]).replace(/\b(double|triple) (\d)/g, (_, k, d) => d.repeat(k === 'double' ? 2 : 3));
  for (const m of t.matchAll(/\+?\d[\d\s().-]{5,24}\d/g)) { const n = m[0].replace(/\D/g, '').length; if (n >= 7 && n <= 15) return m[0].trim(); }
  return null;
}
const clip2 = (x) => String(x).trim().slice(0, 1500);
