// Checking and serving the pages of a product folder (productbuilder.mjs).
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';

export const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon' };
const FILE = /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,80}$/;
export const safeName = (n) => FILE.test(n) && !n.includes('..');
const plainFile = async (f) => (await fs.lstat(f).catch(() => null))?.isFile() === true; // never through a link
const local = (ref) => !/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(ref);

/** → a list of problems in plain words; [] when all is well. */
export async function checkPages(dir) {
  const names = await fs.readdir(dir).catch(() => []), pages = names.filter((n) => n.endsWith('.html')), bad = [];
  if (!names.includes('index.html')) bad.push('index.html (the landing page) is missing.');
  if (!names.includes('idea.md')) bad.push('idea.md is missing.');
  if (pages.filter((n) => n !== 'index.html').length < 3) bad.push('The prototype needs at least 3 screen pages besides index.html.');
  const syntax = (code, where) => { try { new vm.Script(code); } catch (e) { bad.push(`${where}: JavaScript error: ${e.message}`); } };
  for (const n of pages) {
    const html = await fs.readFile(path.join(dir, n), 'utf8');
    if (/lorem ipsum/i.test(html)) bad.push(`${n}: has placeholder text (lorem ipsum).`);
    for (const m of html.matchAll(/<(a|link|script|img|source|iframe|form)\b[^>]*?\s(href|src|action)\s*=\s*["']([^"']*)["']/gi)) {
      const [, tag, , ref] = m;
      if (/^(?:https?:)?\/\//i.test(ref)) { if (tag.toLowerCase() !== 'a') bad.push(`${n}: loads ${ref.slice(0, 80)} from the internet; it must work offline.`); continue; }
      if (!ref || !local(ref) || ref === 'signup') continue;
      const file = decodeURIComponent(ref.split(/[?#]/)[0]).replace(/^\.\//, '');
      if (file && !names.includes(file)) bad.push(`${n}: links to ${file}, which does not exist.`);
    }
    for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) if (!/\bsrc\s*=|type\s*=\s*["'](?:module|application\/)/i.test(m[1]) && m[2].trim()) syntax(m[2], n);
  }
  for (const n of names.filter((x) => x.endsWith('.js'))) syntax(await fs.readFile(path.join(dir, n), 'utf8'), n);
  return [...new Set(bad)].slice(0, 20);
}

/** A page with its own styles and scripts inside, so it can be loaded without any server. */
export async function inlinePage(dir, name) {
  let html = await fs.readFile(path.join(dir, name), 'utf8');
  for (const m of [...html.matchAll(/<link\b[^>]*\bhref=["']([^"']+\.css)["'][^>]*>/gi)]) if (safeName(m[1])) { const css = await fs.readFile(path.join(dir, m[1]), 'utf8').catch(() => ''); html = html.replace(m[0], () => `<style>${css}</style>`); }
  for (const m of [...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*><\/script>/gi)]) if (safeName(m[1])) { const code = await fs.readFile(path.join(dir, m[1]), 'utf8').catch(() => ''); html = html.replace(m[0], () => `<script>${code.replace(/<\/script/gi, '<\\/script')}</script>`); }
  return html;
}

/** The fast browser (webengine.mjs createFast): each page as a data: address, so its block on local addresses stays on. → errors, or null when it cannot be used. */
export function createPageCheck({ fast, log = () => {} }) {
  return async (dir) => {
    if (!fast?.installed()) return null;
    let s; try {
      s = await fast.start(); const out = [];
      for (const n of (await fs.readdir(dir)).filter((x) => x.endsWith('.html')).slice(0, 8)) {
        const nav = await s.call('browser_navigate', { url: `data:text/html;base64,${Buffer.from(await inlinePage(dir, n)).toString('base64')}` }, { ms: 20_000 });
        if (nav?.isError) return null;
        const r = await s.call('browser_console_messages', { level: 'error' }, { ms: 10_000 });
        const errs = (r?.content ?? []).map((c) => c.text ?? '').join('\n').split('\n').filter((l) => /\b(?:\w*Error|Uncaught)\b/.test(l) && !/^#|Total messages/.test(l));
        for (const e of errs.slice(0, 3)) out.push(`${n}: ${e.slice(0, 200)}`);
      }
      return out;
    } catch (e) { log('product', { event: 'browser_check_failed', error: String(e?.message ?? e).slice(0, 120) }); return null; } finally { s?.close(); }
  };
}

// A page of his product never gets the phone app's cookie or reaches anything: its own empty origin, no connections.
const CSP = "sandbox allow-scripts allow-forms; default-src 'self' 'unsafe-inline' data:; connect-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";
export const PAGE_HEAD = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-security-policy': CSP };
const MAIL = /^[^\s@,;<>"']{1,64}@[^\s@,;<>"']{1,190}\.[A-Za-z]{2,24}$/, MAX_SIGNUPS = 500, PER_HOUR = 30;
const page = (res, code, title) => { res.writeHead(code, { ...PAGE_HEAD, 'content-type': TYPES['.html'] }); res.end(`<!doctype html><meta name="viewport" content="width=device-width"><body style="font:18px system-ui;padding:40px;text-align:center">${title}</body>`); };
let hits = [];
/** One file of a project folder, or the sign-up box (POST signup → signups.txt). Nothing else is ever served (not idea.md, not the sign-ups). */
export async function serveFile(req, res, dir, name) {
  if (name === 'signup' && req.method === 'POST') {
    let body = ''; for await (const d of req) { body += d; if (body.length > 1000) return page(res, 413, 'That is too long.'); }
    const mail = [...new URLSearchParams(body).values()].map((v) => v.trim()).find((v) => MAIL.test(v));
    hits = hits.filter((t) => Date.now() - t < 36e5); if (!mail || hits.length >= PER_HOUR) return page(res, 400, mail ? 'Please try again later.' : 'That does not look like an email address. Go back and try again.');
    hits.push(Date.now()); const file = path.join(dir, 'signups.txt'), had = await fs.readFile(file, 'utf8').catch(() => '');
    if (had.split('\n').length <= MAX_SIGNUPS && !had.includes(` ${mail}\n`)) await fs.appendFile(file, `${new Date().toISOString()} ${mail}\n`);
    return page(res, 200, 'Thank you. You are on the list.');
  }
  let file; try { file = decodeURIComponent(name || 'index.html'); } catch { file = ''; }
  const type = TYPES[path.extname(file).toLowerCase()];
  if (req.method !== 'GET' || !type || !safeName(file) || !(await plainFile(path.join(dir, file)))) return page(res, 404, 'Nothing here.');
  res.writeHead(200, { ...PAGE_HEAD, 'content-type': type }); res.end(await fs.readFile(path.join(dir, file)));
}
