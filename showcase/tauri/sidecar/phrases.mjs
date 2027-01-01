// Small helpers the phrase routes share: the words without "Jarvis" and "please", and a JSON answer read out of a model's text.
const LEAD = /^(?:(?:hey|ok|okay)[, ]+)?(?:jarvis\s*[,.:!]?\s*)?(?:please\s*[,.:!]?\s*)?(?:(?:can|could|would|will) you\s+)?(?:please\s+)?/i;
/** His words, one line, without the greeting, "can you", "please" and the end punctuation. Case is kept. */
export const tidy = (text) => String(text ?? '').replace(/\s+/g, ' ').trim().replace(LEAD, '').replace(/[,\s]+please\s*[.!?\/;:]*$/i, '').replace(/[\s.!?\/;:]+$/, '').trim(); // 1 Jan: the remote keyboard typed "/" for "?"
/** 1 Jan: typed words ending "word/" meant "word?": the slash goes. A path or a link (it has another slash) is left alone. */
export const unslash = (text) => { const t = String(text ?? ''); return /(?:^|\s)[^\s/]*[\p{L}\p{N}'’)]\/\s*$/u.test(t) ? t.replace(/\/\s*$/, '') : t; };
/** "write an email to myself that says hello", "send myself an email: …" → { text }, or null. */
export function parseMailMe(said) {
  const t = unslash(String(said ?? '').trim()), SAYS = '(?:(?:that |and )?(?:just )?(?:saying|says?|with(?: the text)?|telling me|to say)(?: that)?[ ,:]*)';
  const m = new RegExp(`^(?:can you |could you |please )?(?:write|send|draft)(?: me)? (?:an? |another )?(?:new )?(?:e-?mail|mail)(?: to)? (?:me|myself|my ?self)\\b[ ,:]*${SAYS}?(.*)$`, 'i').exec(t)
    ?? /^(?:e-?mail|mail) (?:me|myself|my ?self)\b[ ,:]*(?:that says?|saying)?[ ,:]*(.*)$/i.exec(t)
    // 1 Jan: "send myself an email …" and "send an email to my own address …" were missed, and a model wrote a .eml file.
    ?? new RegExp(`^(?:can you |could you |please )?(?:write|send|draft|shoot|compose) (?:(?:me|myself|my ?self) (?:an? |another )?(?:new )?(?:e-?mail|mail)|(?:an? |another )?(?:new )?(?:e-?mail|mail) to my (?:own )?(?:e-?mail(?: address)?|gmail|inbox|address))\\b(?=$|[.!?]| ?[,:–-]| (?:that |and )?(?:just )?(?:say|with|telling|to say))[ ,:–-]*${SAYS}?(.*)$`, 'i').exec(t);
  return m ? { text: m[1].replace(/^["“'](.*?)["”']?$/s, '$1').replace(/[.\s]+$/, '').trim() } : null;
}
/** "open the studio / dashboard / home / camera" → 'studio' | 'home' | 'camera' | null (1 Jan: these got a text card and nothing opened). */
export function parseScreenAsk(said) {
  const t = tidy(unslash(said)).toLowerCase().replace(/^(?:(?:hey|ok|okay) )?(?:jarvis[,.]? )?/, '');
  if (/^(?:(?:how (?:do|can) i )?(?:open|turn on|switch on|start) (?:(?:the|my) )?camera|turn (?:(?:the|my) )?camera on)$/.test(t)) return 'camera';
  const m = /^(?:open|show|bring up|go to|pull up)(?: me)? (?:(?:the|my|your) )?(studio|dashboard|home|camera)(?: screen| page| view| tab| dashboard)?(?:,? home(?: screen| page)?)?$/.exec(t);
  return m ? (m[1] === 'dashboard' ? 'home' : m[1]) : null;
}
export const isNewsAsk = (said) => { const t = tidy(unslash(said)); return /^(?:(?:what(?:'s| is| are)|what’s|tell me|give me|show me|get me|check|any)\b.{0,40}\b(?:news|headlines)\b|(?:the )?(?:latest|today'?s) (?:news|headlines)\b|news (?:about|on)\b)/i.test(t) && !/\b(?:my|agents?|helpers?|jobs?|from you)\b/i.test(t); };
export const NEWS_NOTE = '(A news question. Use web_search now and answer with three to five separate items, each with what happened, its date and its source link; open a page if the results show no date. Never one general line. If you find no dated items, say so.)';
export const MAIL_ME_NOTE = '(To email himself: send it from his connected Gmail with use_connection, which asks him first. Never write a .eml or any other file instead, and start no subagent for it.)';
/** The first JSON object or list in a model's answer, or null. */
export function jsonIn(text) {
  const s = String(text ?? '').replace(/```(?:json)?/gi, ''), i = s.search(/[[{]/); if (i < 0) return null;
  for (let j = s.length; j > i; j--) { const k = Math.max(s.lastIndexOf('}', j - 1), s.lastIndexOf(']', j - 1)); if (k < i) return null; try { return JSON.parse(s.slice(i, k + 1)); } catch { j = k + 1; } }
  return null;
}
export const clip = (s, n = 80) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
