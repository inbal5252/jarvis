// The page watcher: "tell me when this price drops", "tell me when this page changes". The page is read about once an hour with the same safety
// rules as web_fetch; no browser and no sign-in, so a page that needs one is refused at the start instead of failing quietly later. What the page
// says is only compared, never followed as instructions.
import { createHash } from 'node:crypto';
import { tidy, clip } from './phrases.mjs';

export const EVERY_MS = 60 * 60_000, MAX_WATCHES = 10, MAX_FAILS = 6, MAX_BYTES = 3_000_000;
const URL_RE = /https?:\/\/\S+/i, THIS = '(?:this|that|the|it|its)(?:[’\']s)?';
const PRICE = /^(?:(?:tell me|let me know|notify me|alert me|warn me)\s+(?:when|if|as soon as|once)\b.*|(?:watch|keep an eye on|track|follow)\b.*)\b(?:price|cost|cheaper|on sale|discount|discounted)\b/i;
const CHANGE = new RegExp(`^(?:(?:tell me|let me know|notify me|alert me)\\s+(?:when|if|as soon as)\\s+(?:${THIS}\\s+)?(?:web\\s*)?(?:page|site|website|url|link|something(?: on (?:this|the) page)?)?\\s*(?:is\\s+)?(?:changes|updates|updated|changed|different)|(?:watch|keep an eye on|track|monitor)\\s+${THIS}\\s+(?:web\\s*)?(?:page|site|website)(?:\\s+for\\s+(?:changes|updates|me))?)$`, 'i');
/** The whole utterance: { kind: 'add', what: 'price'|'change', url?, below? } | { kind: 'list' } | { kind: 'stop', all, q } | null. */
export function parseWatch(said) {
  const t = tidy(said); if (!t || t.length > 500) return null; let m;
  if (/^(?:what|which)(?: (?:web\s*)?(?:pages|sites|prices|things))? are you (?:watching|tracking)(?: for me)?$|^(?:show|list) (?:me )?(?:my |the )?(?:watched pages|page watches|watches)$/i.test(t)) return { kind: 'list' };
  if ((m = /^(?:stop|quit|cancel) (?:watching|tracking|keeping an eye on)\s*(.*)$/i.exec(t))) { const q = m[1].replace(/^(?:the |my )/i, '').trim(); if (/^(?:me|my screen|the screen|screen|tv)$/i.test(q)) return null; return { kind: 'stop', all: /^(?:everything|all|all (?:pages|of them)|pages|them)$/i.test(q), q: /^(?:this|that|it|this (?:page|price|site)|page|price|site)?$/i.test(q) ? '' : q }; }
  const url = URL_RE.exec(t)?.[0]?.replace(/[),.;]+$/, '') ?? null, s = url ? t.replace(URL_RE, 'this page').replace(/\s+/g, ' ') : t;
  if (PRICE.test(s) && (url || /\b(?:this|that|it|its|the price|page|here)\b/i.test(s)) && !/\b(?:bitcoin|stock|shares|gold|gas|crypto)\b/i.test(s)) {
    const b = /\b(?:below|under|less than|lower than|(?:drops|goes|falls) (?:down )?to)\s+[$€₪£]?\s*(\d[\d,]*(?:\.\d+)?)/i.exec(s);
    return { kind: 'add', what: 'price', url, ...(b ? { below: Number(b[1].replace(/,/g, '')) } : {}) };
  }
  return CHANGE.test(s) ? { kind: 'add', what: 'change', url } : null;
}

// ---- reading a page
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const plain = (s) => String(s).replace(/<[^>]*>/g, ' ').replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (_m, d, h, n) => (d || h ? String.fromCodePoint(Math.min(0x10ffff, parseInt(d ?? h, d ? 10 : 16) || 32)) : ENT[n?.toLowerCase()] ?? ' ')).replace(/\s+/g, ' ').trim();
/** "1,299.90", "1.299,90", 1299.9 → 1299.9 */
export function money(v) {
  let s = String(v ?? '').replace(/[^\d.,]/g, ''); if (!/\d/.test(s)) return null;
  const c = s.lastIndexOf(','), d = s.lastIndexOf('.');
  if (c > d) s = s.length - c - 1 === 3 && d < 0 ? s.replace(/,/g, '') : s.replace(/\./g, '').replace(',', '.'); else s = s.replace(/,/g, '');
  const n = parseFloat(s); return Number.isFinite(n) && n > 0 && n < 1e9 ? n : null;
}
/** The page's own machine-readable price (JSON-LD, meta tags, microdata): { v, cur } or null. Text that merely looks like a price is not trusted. */
export function priceOf(html) {
  const h = String(html ?? '');
  for (const m of h.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let j; try { j = JSON.parse(m[1].trim()); } catch { continue; }
    const todo = [j]; let seen = 0;
    while (todo.length && seen++ < 2000) {
      const x = todo.shift(); if (!x || typeof x !== 'object') continue;
      if (Array.isArray(x)) { todo.push(...x); continue; }
      if (/Offer/i.test(String(x['@type'] ?? '')) || x.priceCurrency) { const v = money(x.price ?? x.lowPrice ?? x.priceSpecification?.price ?? x.priceSpecification?.[0]?.price); if (v) return { v, cur: String(x.priceCurrency ?? x.priceSpecification?.priceCurrency ?? '').toUpperCase().slice(0, 3) || null }; }
      todo.push(...Object.values(x).filter((y) => y && typeof y === 'object'));
    }
  }
  const tag = (re) => { for (const m of h.matchAll(/<(?:meta|span|div|data|p|strong|b)\b[^>]*>/gi)) if (re.test(m[0])) { const c = /\bcontent\s*=\s*["']([^"']+)["']/i.exec(m[0])?.[1]; if (c) return c; } return null; };
  const v = money(tag(/(?:property|name)\s*=\s*["'](?:product:price:amount|og:price:amount|product:sale_price:amount)["']/i) ?? tag(/itemprop\s*=\s*["'](?:price|lowPrice)["']/i)); if (!v) return null;
  return { v, cur: (tag(/(?:property|name)\s*=\s*["'](?:product:price:currency|og:price:currency)["']/i) ?? tag(/itemprop\s*=\s*["']priceCurrency["']/i) ?? '').toUpperCase().slice(0, 3) || null };
}
export const titleIn = (html) => clip(plain(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(String(html))?.[1] ?? ''), 70);
/** The page's sentences as [short hash, text], numbers flattened: a view counter or a clock is not a change. */
export function linesOf(html) {
  const body = String(html ?? '').replace(/<(script|style|noscript|svg|template|iframe|head)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<\/?(?:p|div|li|h[1-6]|br|tr|td|section|article|ul|ol|table|header|footer|nav|a|button)\b[^>]*>/gi, '\n');
  const out = new Map();
  for (const l of body.split('\n')) { const t = plain(l); if (t.length < 25) continue; const k = createHash('sha1').update(t.replace(/\d+/g, '#').toLowerCase()).digest('hex').slice(0, 10); if (!out.has(k)) out.set(k, t.slice(0, 160)); if (out.size >= 600) break; }
  return out;
}
/** One page, with every hop checked: { html, url } or throws a line he can be told. */
export async function readPage(url, { check, fetch: get = fetch, timeoutMs = 20_000 } = {}) {
  let at = url;
  for (let hop = 0; hop < 6; hop++) {
    const v = await check(at); if (v.level === 'block') throw new Error(`I won't open that address: ${v.reason}`);
    const r = await get(at, { redirect: 'manual', signal: AbortSignal.timeout(timeoutMs), headers: { 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15', accept: 'text/html,application/xhtml+xml', 'accept-language': 'en;q=0.9, he;q=0.8' } });
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { at = new URL(r.headers.get('location'), at).href; continue; }
    if (!r.ok) throw new Error(r.status === 404 || r.status === 410 ? 'that page is gone' : [401, 403, 429, 503].includes(r.status) ? 'that site does not let me read the page by myself' : `the site answered with error ${r.status}`);
    if (!/html|xml|text/i.test(r.headers.get('content-type') ?? 'text/html')) throw new Error('that is not a web page');
    const parts = []; let n = 0; for await (const c of r.body) { parts.push(c); n += c.length; if (n > MAX_BYTES) break; }
    return { html: Buffer.concat(parts.map((c) => Buffer.from(c))).toString('utf8'), url: at };
  }
  throw new Error('that page keeps sending me somewhere else');
}
const said = (p) => `${p.v.toLocaleString('en-US')}${p.cur ? ` ${p.cur}` : ''}`;

/** load() → [watch], save(list), page(url) → html (throws a plain reason), alert({ title, body, url }). */
export function createWatches({ load = () => [], save = () => {}, page, alert = () => {}, now = Date.now, wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let list = (Array.isArray(load()) ? load() : []).filter((w) => w?.url), going = false;
  const keep = () => save(list), host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return 'that page'; } }, nameOf = (w) => w.title || host(w.url);
  async function add({ what, url, below }) {
    if (!url) return 'Open the page in Chrome or Safari first, then ask me again. Or say the address.';
    if (list.length >= MAX_WATCHES) return `I already watch ${MAX_WATCHES} pages, the most I can. Say “stop watching” and one of them.`;
    let html; try { html = await page(url); } catch (e) { return `I can't watch that page: ${clip(e?.message ?? e, 120)}.`; }
    const w = { id: `w${now().toString(36)}`, url, title: titleIn(html), what, at: now(), checkedAt: now(), fails: 0 };
    if (what === 'price') {
      const p = priceOf(html); if (!p) return `I can't find the price on ${nameOf(w)} without opening it in a browser, so I can't watch it. Say “tell me when this page changes” to watch the whole page.`;
      Object.assign(w, { price: p, ...(below ? { below } : {}) });
      if (below && p.v <= below) return `It is already ${said(p)}, not above ${below.toLocaleString('en-US')}.`;
    } else {
      const lines = linesOf(html); if (lines.size < 3) return `${nameOf(w)} shows me almost no text without a browser or a sign-in, so I would miss changes. I'm not watching it.`;
      w.lines = [...lines.keys()];
    }
    list = [...list.filter((x) => !(x.url === url && x.what === what)), w]; keep();
    return what === 'price' ? `I'm watching the price of ${nameOf(w)}. It is ${said(w.price)} now. I look every hour and tell you ${below ? `when it is ${below.toLocaleString('en-US')} or less` : 'when it drops'}.` : `I'm watching ${nameOf(w)}. I look every hour and tell you when something new is on it.`;
  }
  async function look(w) {
    w.checkedAt = now(); let html;
    try { html = await page(w.url); w.fails = 0; } catch (e) {
      if (++w.fails === MAX_FAILS) { alert({ title: 'I lost a page', body: `I can't read ${nameOf(w)} any more: ${clip(e?.message ?? e, 80)}. I stopped watching it.`, url: w.url }); list = list.filter((x) => x !== w); }
      return;
    }
    if (w.what === 'price') {
      const p = priceOf(html); if (!p) { w.missing = (w.missing ?? 0) + 1; if (w.missing >= MAX_FAILS) { alert({ title: 'No price any more', body: `${nameOf(w)} does not show a price now. I stopped watching it.`, url: w.url }); list = list.filter((x) => x !== w); } return; }
      w.missing = 0; const was = w.price; if ((p.cur ?? was.cur) !== was.cur) return; // another currency is another shop view, not a drop
      if (w.below ? p.v <= w.below : p.v < was.v) { alert({ title: 'Price drop', body: `${nameOf(w)} is ${said(p)} now. It was ${said(was)}.`, url: w.url }); if (w.below) list = list.filter((x) => x !== w); }
      w.price = p; return;
    }
    const known = new Set(w.lines), fresh = (h) => [...linesOf(h)].filter(([k]) => !known.has(k));
    let news = fresh(html); if (!news.length) return;
    // Adverts and "you may also like" change on every load: only what is still new on a second look counts.
    await wait(15_000); let again; try { again = await page(w.url); } catch { return; }
    const second = new Map(fresh(again)); news = news.filter(([k]) => second.has(k));
    w.lines = [...new Set([...linesOf(again).keys(), ...(news.length ? [] : w.lines)])].slice(0, 900);
    if (news.length) alert({ title: `${clip(nameOf(w), 40)} changed`, body: `New on the page: “${clip(news[0][1], 110)}”${news.length > 1 ? ` and ${news.length - 1} more` : ''}.`, url: w.url });
  }
  return {
    list: () => list.map((w) => ({ id: w.id, url: w.url, title: nameOf(w), what: w.what, price: w.price ?? null, below: w.below ?? null, checkedAt: w.checkedAt })),
    async run(c, { front = null } = {}) {
      if (c.kind === 'add') return add({ ...c, url: c.url ?? front });
      if (c.kind === 'list') return list.length ? `I'm watching ${list.map((w) => (w.what === 'price' ? `the price of ${nameOf(w)} (${said(w.price)})` : nameOf(w))).join('; ')}.` : 'I am not watching any pages.';
      if (!list.length) return 'I am not watching any pages.';
      const q = c.q.toLowerCase(), hit = c.all ? list : c.q ? list.filter((w) => `${nameOf(w)} ${w.url}`.toLowerCase().includes(q)) : list.filter((w) => w.url === front).length ? list.filter((w) => w.url === front) : list.length === 1 ? list : [];
      if (!hit.length) return `Which one? ${list.map((w) => nameOf(w)).join('; ')}.`;
      list = list.filter((w) => !hit.includes(w)); keep(); return hit.length === 1 ? `I stopped watching ${nameOf(hit[0])}.` : `I stopped watching ${hit.length} pages.`;
    },
    /** Called every minute: at most one page a minute, each about once an hour. */
    async tick() {
      if (going) return; const w = [...list].sort((a, b) => a.checkedAt - b.checkedAt).find((x) => now() - x.checkedAt >= EVERY_MS); if (!w) return;
      going = true; try { await look(w); } finally { going = false; keep(); }
    },
  };
}
