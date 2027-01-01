// His own small apps, kept: described in words, built by a helper, opened from one library on the Mac and the iPhone, changed in words, with every version
// kept. An app is one page that runs in a sealed frame: no internet, no files, no other site, no keys. What it may use it asks the frame around it for, and
// only what he allowed: its own storage (always), his search index, or a short question to a model. That is checked here, on the Mac, never in the app.
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import vm from 'node:vm';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { clip, tidy } from './phrases.mjs';
import { sealPage } from './playbooks.mjs';

export const MAX_APPS = 60, MAX_PAGE = 2_000_000, MAX_DATA = 1_000_000, KEEP_VERSIONS = 15, AI_PER_DAY = 25;
export const MAY = { search: 'look things up in your search index', ai: 'ask a model short questions' };
/** What a helper is told about the bridge. */
export const BRIDGE = `The app can keep data and use a few things of the assistant through the ready-made object window.jarvis (it is there when your script runs; do not define it): await jarvis.load() gives back what was saved (or null); await jarvis.save(value) keeps any JSON value up to 1 MB; await jarvis.search(words) gives a list of { title, url, source, date, text } from his own news index; await jarvis.ai(question) gives a short text from a model, at most 25 a day. Always load at the start and save after each change. Only if the app really needs them, put <meta name="jarvis-may" content="search ai"> in the head with the ones it uses, and make the app work without them too, because he may refuse. Never use localStorage, cookies, fetch or links to other sites. A number that is not his own input must say where it comes from and its date, or be marked as an example he can change.`;
const slug = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 40) || 'app';
/** What can be checked without running it → a list of problems. */
export function checkPage(html) {
  const out = [], s = String(html); if (s.length < 200) out.push('the page is almost empty'); if (s.length > MAX_PAGE) out.push('the page is too big');
  for (const m of s.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) { if (/\bsrc\s*=/i.test(m[1])) { out.push('it loads a script from outside'); continue; } if (/type\s*=\s*["']?(?:application\/json|text\/template|module)/i.test(m[1])) { if (/module/i.test(m[1]) && /^\s*import\b/m.test(m[2])) out.push('it imports other files'); continue; } try { new vm.Script(m[2]); } catch (e) { out.push(`the script has a mistake: ${clip(e.message, 100)}`); } }
  if (/<link\b[^>]*href\s*=\s*["']?https?:/i.test(s) || /@import\s+(?:url)?/i.test(s)) out.push('it loads a style from outside'); if (/<(?:iframe|object|embed)\b/i.test(s)) out.push('it has another page inside'); if (/\b(?:localStorage|sessionStorage)\b/.test(s)) out.push('it uses browser storage, which is lost: use jarvis.save'); if (/lorem ipsum|TODO|coming soon/i.test(s.replace(/<script[\s\S]*?<\/script>/gi, ''))) out.push('it has placeholders in it');
  return [...new Set(out)];
}
// 1 Jan: words like these say nothing about which app: “water tracker” must not open the habit tracker.
const GENERIC = new Set('tracker tracking counter daily list timer calculator planner helper tool simple small little application'.split(' '));
export const telling = (w) => w.length > 3 && !GENERIC.has(w);
export const wants = (html) => (/<meta[^>]+name\s*=\s*["']jarvis-may["'][^>]*content\s*=\s*["']([^"']*)/i.exec(String(html))?.[1] ?? '').toLowerCase().split(/\W+/).filter((x) => Object.hasOwn(MAY, x));
const INNER = `<script>(function(){var n=0,w={};function ask(k,v){return new Promise(function(ok,no){var i=++n;w[i]=[ok,no];parent.postMessage({jarvis:1,i:i,k:k,v:v},'*');});}addEventListener('message',function(e){if(e.source!==parent)return;var m=e.data||{},p=w[m.i];if(!m.jarvis||!p)return;delete w[m.i];m.no?p[1](new Error(m.no)):p[0](m.v);});var told=0;function bad(t){if(told++<3)parent.postMessage({jarvis:1,k:'error',v:String(t).slice(0,300)},'*');}addEventListener('error',function(e){bad(e.message+' (line '+e.lineno+')');});addEventListener('unhandledrejection',function(e){bad(e.reason&&e.reason.message||e.reason);});Object.defineProperty(window,'jarvis',{value:Object.freeze({load:function(){return ask('load');},save:function(v){return ask('save',v);},search:function(q){return ask('search',q);},ai:function(q){return ask('ai',q);}})});})();</script>`;
/** The app itself, sealed and with the bridge first. Served with a sandbox header, so that opened by itself it is just as shut in. */
export const inner = (html) => { const s = sealPage(html); const at = s.indexOf('<meta charset="utf-8">') + 22; return s.slice(0, at) + INNER + s.slice(at); };
export const INNER_HEAD = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-security-policy': "sandbox allow-scripts allow-forms allow-modals; default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; form-action 'none'; base-uri 'none'" };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const FRAME = `(function(){var f=document.getElementById('app'),b=document.body.dataset.base;addEventListener('message',function(e){if(e.source!==f.contentWindow)return;var m=e.data||{};if(!m.jarvis)return;fetch(b+'/do',{method:'POST',headers:{'content-type':'application/json','x-jarvis':'1'},credentials:'same-origin',body:JSON.stringify({k:m.k,v:m.v})}).then(function(r){return r.json();}).then(function(r){if(m.i)f.contentWindow.postMessage({jarvis:1,i:m.i,v:r.v,no:r.no},'*');},function(){if(m.i)f.contentWindow.postMessage({jarvis:1,i:m.i,no:'My Mac did not answer.'},'*');});});})();`;
const FRAME_HASH = createHash('sha256').update(FRAME).digest('base64');
export const OUTER_HEAD = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY', 'content-security-policy': `default-src 'none'; script-src 'sha256-${FRAME_HASH}'; style-src 'unsafe-inline'; frame-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'` };
const outer = (a, base, back) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>${esc(a.name)}</title><style>html,body{margin:0;height:100%;background:#0a0d11}body{display:flex;flex-direction:column;padding-top:env(safe-area-inset-top)}iframe{flex:1;width:100%;border:0;background:#fff}a{color:#7fe0d3;font:600 16px/48px -apple-system,sans-serif;text-decoration:none;padding:0 16px}</style><body data-base="${esc(base)}">${back ? '<a href="/">Back to Jarvis</a>' : ''}<iframe id="app" sandbox="allow-scripts allow-forms allow-modals" src="${esc(base)}/page" title="${esc(a.name)}"></iframe><script>${FRAME}</script></body></html>`;

/** d: { dir, yes(q), search(q) → list, ai(q) → text, trash(path), open(url), now, log, changed } */
export function createApps(d) {
  const now = d.now ?? Date.now, file = path.join(d.dir, 'library.json'), secret = randomBytes(18).toString('base64url'); let list = null, server = null, port = 0;
  const all = async () => (list ??= JSON.parse(await fs.readFile(file, 'utf8').catch(() => '[]'))); const save = async () => { await fs.mkdir(d.dir, { recursive: true }); await fs.writeFile(`${file}.part`, JSON.stringify(list, null, 1)); await fs.rename(`${file}.part`, file); d.changed?.(); };
  const at = (a, ...p) => path.join(d.dir, a.id, ...p), page = (a) => fs.readFile(at(a, `${a.v}.html`), 'utf8');
  const find = async (q) => { const l = await all(), w = tidy(q).toLowerCase().replace(/^(?:my|the) | app$/g, ''); return l.find((a) => a.id === w || a.name.toLowerCase() === w) ?? l.find((a) => a.name.toLowerCase().includes(w)) ?? l.find((a) => w.split(' ').filter(telling).some((x) => a.name.toLowerCase().includes(x))) ?? null; };
  /** A page a helper made becomes an app, or the next version of one. */
  async function put(html, { name, about = '', id = null }) {
    const bad = checkPage(html), l = await all(); if (bad.some((b) => /empty|too big/.test(b))) throw new Error(bad[0]); let a = id ? l.find((x) => x.id === id) : null;
    if (!a) { if (l.length >= MAX_APPS) throw new Error(`Your library is full (${MAX_APPS} apps).`); let k = slug(name); for (let n = 2; l.some((x) => x.id === k); n++) k = `${slug(name)}-${n}`; a = { id: k, name: clip(name, 60), about: clip(about, 300), v: 0, made: now(), may: {}, uses: 0, versions: [] }; l.push(a); }
    await fs.mkdir(at(a), { recursive: true }); const v = Math.max(0, ...a.versions.map((x) => x.v)) + 1; await fs.writeFile(at(a, `${v}.html`), html); a.v = v; a.versions.push({ v, at: now(), what: clip(about, 160) }); while (a.versions.length > KEEP_VERSIONS) { const o = a.versions.shift(); await fs.rm(at(a, `${o.v}.html`), { force: true }); }
    a.bad = bad.filter((b) => !/almost/.test(b)); a.errors = []; a.asks = wants(html); await save(); return a;
  }
  async function start() {
    if (server) return port; server = http.createServer((req, res) => { const u = new URL(req.url, 'http://x'), m = /^\/([\w-]+)(\/.*)$/.exec(u.pathname), ok = m && m[1].length === secret.length && timingSafeEqual(Buffer.from(m[1]), Buffer.from(secret)) && [`127.0.0.1:${port}`].includes(String(req.headers.host)); if (!ok) { res.writeHead(404); return res.end(); } void serve(req, res, m[2], `/${secret}`).catch(() => { if (!res.headersSent) res.writeHead(500); res.end(); }); });
    await new Promise((ok, no) => { server.once('error', no); server.listen(0, '127.0.0.1', ok); }); server.unref?.(); port = server.address().port; return port;
  }
  /** /app/<id>, /app/<id>/page and /app/<id>/do. root: what comes before (the Mac's own secret); on the iPhone the paired app's server calls this. */
  async function serve(req, res, p, root = '', back = false) {
    const m = /^\/app\/([\p{L}\p{N}-]{1,48})(\/page|\/do)?$/u.exec(decodeURIComponent(p)), a = m && (await all()).find((x) => x.id === m[1]); if (!a) { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('That app is not here.'); return true; }
    if (!m[2]) { a.uses++; a.last = now(); void save(); res.writeHead(200, OUTER_HEAD); res.end(outer(a, `${root}/app/${encodeURIComponent(a.id)}`, back)); return true; }
    if (m[2] === '/page') { res.writeHead(200, INNER_HEAD); res.end(inner(await page(a))); return true; }
    if (req.method !== 'POST' || req.headers['x-jarvis'] !== '1') { res.writeHead(403); res.end(); return true; }
    let n = 0; const parts = []; for await (const c of req) { n += c.length; if (n > MAX_DATA + 1000) { res.writeHead(413); res.end(); return true; } parts.push(c); }
    let j = {}; try { j = JSON.parse(Buffer.concat(parts)); } catch { /* nothing */ } let out; try { out = { v: await act(a, j.k, j.v) ?? null }; } catch (e) { out = { no: clip(e?.message ?? e, 200) }; } res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(out)); return true;
  }
  async function allowed(a, what) { if (a.may[what] === undefined) { if (!a.asks?.includes(what)) throw new Error(`This app did not ask to ${MAY[what]}.`); a.may[what] = !!await d.yes(`May your app “${a.name}” ${MAY[what]}?`); await save(); } if (!a.may[what]) throw new Error(`You did not allow this app to ${MAY[what]}.`); }
  async function act(a, k, v) {
    if (k === 'load') return JSON.parse(await fs.readFile(at(a, 'data.json'), 'utf8').catch(() => 'null'));
    if (k === 'save') { const t = JSON.stringify(v ?? null); if (t.length > MAX_DATA) throw new Error('That is more than an app may keep (1 MB).'); await fs.writeFile(at(a, 'data.part'), t); await fs.rename(at(a, 'data.part'), at(a, 'data.json')); return true; }
    if (k === 'search') { await allowed(a, 'search'); return (await d.search(clip(v, 200))).map((x) => ({ title: x.title, url: x.url, source: x.source, date: x.at ? new Date(x.at).toISOString().slice(0, 10) : null, text: x.text })); }
    if (k === 'ai') { await allowed(a, 'ai'); const day = new Date(now()).toDateString(); if (a.ai?.day !== day) a.ai = { day, n: 0 }; if (++a.ai.n > AI_PER_DAY) throw new Error('This app asked enough for today.'); await save(); return clip(await d.ai(clip(v, 2000)), 4000); }
    if (k === 'error') { a.errors = [...new Set([...(a.errors ?? []), clip(v, 300)])].slice(-5); await save(); d.log?.('app_error', { app: a.id }); return true; } throw new Error('An app can’t do that.');
  }
  return { put, find, panelAction: async (a,k,v) => { if (!['load','save'].includes(k)) throw new Error('Preview supports only its own saved data.'); return act(a,k,v); }, list: () => list ?? [], load: all, serve, page,
    url: async (a) => `http://127.0.0.1:${await start()}/${secret}/app/${encodeURIComponent(a.id)}`, async open(a) { await d.open(await this.url(a)); return `${a.name} is open.`; },
    async back(a) { const i = a.versions.findIndex((x) => x.v === a.v); if (i < 1) return `${a.name} has no earlier version.`; a.v = a.versions[i - 1].v; a.errors = []; a.asks = wants(await page(a)); await save(); return `${a.name} is back to version ${a.v}. What you saved in it stayed.`; },
    async rename(a, n) { a.name = clip(n, 60); await save(); return `It is called ${a.name} now.`; }, async allow(a, what, on) { a.may[what] = on; await save(); },
    async drop(a) { if (!await d.yes(`Move the app “${a.name}” and what is saved in it to the Trash?`)) return 'I kept it.'; await d.trash(at(a), a.name); list.splice(list.indexOf(a), 1); await save(); return `${a.name} is in the Trash.`; },
    /** One file that works without Jarvis: the bridge is replaced by the browser's own storage. */
    async export(a, to) { const alone = `<script>window.jarvis={load:async function(){try{return JSON.parse(localStorage.getItem('app-data'))}catch(e){return null}},save:async function(v){localStorage.setItem('app-data',JSON.stringify(v));return true},search:async function(){throw new Error('Only inside Jarvis')},ai:async function(){throw new Error('Only inside Jarvis')}};</script>`; const f = path.join(to, `${a.name.replace(/[^\p{L}\p{N} _-]+/gu, '')}.html`), s = (await page(a)).replace(/^\s*<!doctype[^>]*>/i, ''); await fs.mkdir(to, { recursive: true }); await fs.writeFile(f, `<!doctype html><meta charset="utf-8">${alone}${s}`); return f; },
    close: () => { server?.close(); server = null; } };
}
export function parseApps(said) {
  const t = tidy(said).replace(/[’]/g, "'"); let m; if (/^(?:show|open|list|what are)?(?: me)? ?my (?:apps|app library|mini apps)$/i.test(t)) return { do: 'list' };
  if ((m = /^(?:build|make|create)(?: me)? (?:an? |the )?(?:\w+ )?app(?:lication)? (?:that|to|for|which|where|with) (.{4,1500})$/i.exec(t))) return { do: 'make', what: m[1] };
  // 1 Jan: “build me a water app” is a new app too.
  if ((m = /^(?:build|make|create)(?: me)? an? ((?:[\w-]+ ){0,3}?[\w-]+) app(?:lication)?(?: for me)?$/i.exec(t)) && !/^(?:new|quick|small|little|simple|mini|tiny|temporary|iphone|ios|android|mac|native|phone|web)$/i.test(m[1])) return { do: 'make', what: `${m[1]} app` };
  if ((m = /^(?:open|start|run) (?:my |the )(.{2,50}?) app$/i.exec(t))) return { do: 'open', app: m[1] };
  if ((m = /^(?:change|improve|update|fix|edit) (?:my |the )(.{2,50}?) app(?:[:,]| so that| to| and)? ?(.*)$/i.exec(t))) return { do: 'change', app: m[1], what: m[2] };
  if ((m = /^(?:undo the last change (?:to|of|in)|go back (?:one version )?(?:in|on|to the last version of)|roll back) (?:my |the )(.{2,50}?) app$/i.exec(t))) return { do: 'back', app: m[1] };
  if ((m = /^(?:export|save) (?:my |the )(.{2,50}?) app(?: (?:as a file|to (?:my )?(?:desktop|downloads)))?$/i.exec(t))) return { do: 'export', app: m[1] }; if ((m = /^(?:delete|remove) (?:my |the )(.{2,50}?) app$/i.exec(t))) return { do: 'drop', app: m[1] }; return null;
}
