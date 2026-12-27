// The most common web requests, understood by fixed code with no model in between: open a known site, search Google, search YouTube,
// play a video from the results. Only clear phrasings: anything else (more steps, "it", "my …", another device) → null, and the usual path takes it.
const SITES = { youtube: 'https://www.youtube.com/', google: 'https://www.google.com/', wikipedia: 'https://www.wikipedia.org/', reddit: 'https://www.reddit.com/', amazon: 'https://www.amazon.com/', ebay: 'https://www.ebay.com/', aliexpress: 'https://www.aliexpress.com/', github: 'https://github.com/', ynet: 'https://www.ynet.co.il/' };
const NTH = { first: 1, '1st': 1, top: 1, second: 2, '2nd': 2, third: 3, '3rd': 3, fourth: 4, '4th': 4, fifth: 5, '5th': 5 };
const NUM = `(${Object.keys(NTH).join('|')})`, YT = 'you ?tube', OPEN = '(?:open|go to|launch|pull up|bring up)', SEARCH = '(?:search(?: (?:it )?for| up)?|look up|find)';
const PLAY = '(?:play|open|click(?: on)?|watch|start|put on)';
const THEN_PLAY = new RegExp(`\\s*(?:,\\s*(?:and\\s+)?(?:then\\s+)?|\\s+and\\s+(?:then\\s+)?|\\s+then\\s+)${PLAY} (?:(?:the )?(?:${NUM} )?(?:video|one|result)|(?:a|one) (?:video|of (?:the|his|her|their) videos)|it)$`);
const MORE_STEPS = /(?:\b(?:and|then|also)|[,&?!])\s*(?:(?:and|then|also|please)\s+)*(?:reply|delete|remove|forward|pay|log ?in|sign|install|download|cancel|accept|confirm|unsubscribe|text|play|open|click|press|tell|send|search|find|subscribe|like|comment|share|buy|order|download|add|put|read|show|watch|pause|skip|full ?screen|mute|turn|make|go|close|type|write|message|email|call|remind|save|copy|check|summari[sz]e|post|book|pick|choose|sort|filter|scroll)\b|\bthen\b|\bin full ?screen\b|\bon (?:you ?tube|google) (?=\S)|[;]|\.\s/;
const ELSEWHERE = /\b(?:on|in) (?:my |the |his )?(?:phone|iphone|ipad|tv|safari|firefox|spotify|finder|netflix|disney|mail|gmail|drive)\b|\b(?:call|text|tell) me\b|\b(?:tomorrow|later|tonight|at \d)\b/;
const VAGUE = /^(?:it|that|this|them|something|anything|the (?:next|previous|same|last|other)\b|next|previous|my\b|one of my\b|that\b|this\b|me\b|out\b|(?:the |an? )?(?:ads?|advert\w*|commercial)$)/;

function tidy(words) {
  let t = String(words ?? '').replace(/\s+/g, ' ').trim().replace(/[.!?]+$/, '');
  for (let was = ''; was !== t;) { was = t; t = t.replace(/^(?:hey|ok|okay|so|um|uh)[, ]+/i, '').replace(/^jarvis[,.!:]? +/i, '').replace(/^(?:please|can you|could you|would you|will you)[, ]+/i, '').replace(/[, ]+(?:please|for me|now|jarvis)$/i, ''); }
  return t;
}
const query = (q) => { const s = String(q ?? '').trim().replace(/^["“']|["”']$/g, '').trim(); return s && s.length <= 120 && !VAGUE.test(s.toLowerCase()) && !MORE_STEPS.test(s.toLowerCase()) ? s : null; };

/** → { kind: 'youtube', query, play, n } | { kind: 'google', query } | { kind: 'site', url, name } | { kind: 'video', n } | null */
export function parseWebFast(words) {
  const said = tidy(words); if (!said || said.length > 200 || said.startsWith('(')) return null;
  let low = said.toLowerCase(), m;
  if (low.length !== said.length || ELSEWHERE.test(low)) return null;
  const cut = (re) => { const x = re.exec(low); if (!x) return null; const [s, e] = x.indices.groups.q; return { q: query(said.slice(s, e)), x }; };
  const rx = (s) => new RegExp(s, 'd');
  // "… and play the first video" at the end is part of the request; anything else after it is another step.
  let play = false, n = 1; const tail = THEN_PLAY.exec(low);
  if (tail) { play = true; n = NTH[tail[1]] ?? 1; low = low.slice(0, tail.index); }
  if (MORE_STEPS.test(low.replace(new RegExp(`^(${OPEN} (?:${YT}|google))(?: and |\\s*,\\s*(?:and )?)(?:then )?`), '$1 '))) {
    // Titles with "and" in them ("play tom and jerry on youtube") pass; a second verb does not.
    return null;
  }
  const yt = [
    rx(`^(?:${OPEN} ${YT}(?: and|,)? (?:then )?)?${SEARCH} ${YT} for (?<q>.+)$`),
    rx(`^${OPEN} ${YT}(?: and|,)? (?:then )?${SEARCH} (?<q>.+?)(?: on ${YT})?$`),
    rx(`^${SEARCH} (?<q>.+?) on ${YT}$`),
  ];
  for (const re of yt) { const r = cut(re); if (r) return r.q ? { kind: 'youtube', query: r.q, play, n } : null; }
  const direct = cut(rx(`^(?:${OPEN} ${YT}(?: and|,)? )?(?:play|watch|put on) (?<q>.+?)(?: on ${YT})?$`));
  if (direct && new RegExp(`${YT}`).test(low)) {
    const nth = new RegExp(`^(?:the )?(?:${NUM} )?(?:video|one|result)$`).exec(String(direct.q ?? '').toLowerCase());
    if (nth) return { kind: 'video', n: NTH[nth[1]] ?? 1 };
    if (!direct.q || tail || /\b(?:latest|newest|most recent|last|new)\b/i.test(direct.q) || /^(?:a |the )?(?:video|youtube)\b/i.test(direct.q)) return null;
    return { kind: 'youtube', query: direct.q, play: true, n: 1 };
  }
  m = new RegExp(`^(?:play|open|click(?: on)?|watch) (?:the )?${NUM} (?:video|result)(?: on ${YT})?$`).exec(low);
  if (m && !tail) return { kind: 'video', n: NTH[m[1]] };
  for (const re of [
    rx(`^(?:${OPEN} google(?: and|,)? )?${SEARCH} google for (?<q>.+)$`),
    rx(`^${OPEN} google(?: and|,)? ${SEARCH} (?<q>.+)$`),
    rx(`^google search for (?<q>.+)$`),
    rx(`^${SEARCH} (?<q>.+?) on google$`),
  ]) { const r = cut(re); if (r) return r.q && !tail ? { kind: 'google', query: r.q } : null; }
  if (tail) return null;
  m = new RegExp(`^${OPEN} (?:the )?(.+?)(?: (?:website|site|page))?$`).exec(low); if (!m) return null;
  const name = m[1].replace(/^you tube$/, 'youtube');
  if (SITES[name]) return { kind: 'site', url: SITES[name], name };
  if (/^(?:https:\/\/)?(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|org|net|co\.il|org\.il|ac\.il|gov\.il|co\.uk|tv|io|edu|gov)(?:\/\S*)?$/.test(name)) { const bare = name.replace(/^https:\/\//, ''); return { kind: 'site', url: `https://${bare}`, name: bare }; }
  return null;
}
export const searchUrl = (plan) => (plan.kind === 'youtube' ? `https://www.youtube.com/results?search_query=${encodeURIComponent(plan.query)}` : plan.kind === 'google' ? `https://www.google.com/search?q=${encodeURIComponent(plan.query)}` : plan.url);
