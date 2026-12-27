// Obscura: a small, fast browser without a window (github.com/h4ckf0r0day/obscura). Jarvis reads and searches websites in it, so nothing opens on
// Inbal's screen and his own Chrome is left alone. It has none of his sign-ins. Pages are worked on by exactly the same code and safety questions as
// Chrome (chromedirect.mjs): this file only carries the page program there and back, over Obscura's own tool interface (`obscura mcp`, JSON lines).
// It starts at the first page and ends after a few quiet minutes, or with Jarvis (its input closes). Private addresses stay blocked, twice.
import { spawn } from 'node:child_process';
import { chmodSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const KEEP = 30 * 864e5, REST_MS = 4 * 60_000, TABS = 6;
/** Sites that show him something only when he is signed in. */
const SIGNED = ['mail.google.com', 'docs.google.com', 'drive.google.com', 'calendar.google.com', 'photos.google.com', 'accounts.google.com', 'gmail.com', 'web.whatsapp.com', 'instagram.com', 'facebook.com', 'messenger.com', 'linkedin.com', 'x.com', 'twitter.com', 'tiktok.com', 'studio.youtube.com', 'youtube.com', 'music.youtube.com', 'spotify.com', 'netflix.com', 'notion.so', 'notion.com', 'slack.com', 'discord.com', 'paypal.com', 'icloud.com', 'outlook.com', 'office.com', 'cloud.oracle.com', 'chatgpt.com', 'claude.ai', 'github.com/settings'];
/** Words that keep it off his screen, and words that mean his own Chrome: he wants to see it, or it is something of his. */
const QUIET = /\bobscura\b|\bin the background\b|\bquietly\b|\b(?:don'?t|do not|without) open(?:ing)? anything\b|ברקע|בשקט|בלי לפתוח/i;
const HIS = /\b(?:in|on|with|use|using) (?:my )?(?:own )?(?:google )?(?:chrome|browser)\b|\bchrome (?:window|tab)\b|\bthis (?:page|tab|site)\b|בכרום|בדפדפן שלי|\bshow me\b|(?:^(?:(?:hey )?jarvis,? )?|[,.;] ?|\b(?:and|then|please|can you|could you|to) )(?:open|go to|take me to|watch|play)\b(?! out\b)|\bmy (?:[\w'-]+ ){0,2}?(?:account|orders?|cart|basket|inbox|profile|subscriptions?|bookings?|feed|wish ?list|messages|e-?mails?)\b|\b(?:to|into) (?:the |my )?(?:[\w'-]+ )?(?:cart|basket|wish ?list)\b|\b(?:sign|log)(?:ged|ed)? ?in(?:to)?\b|\b(?:buy|order|book|reserve|pay|post|subscribe|register|sign up)\b|(?<![\p{L}])(?:תפתח|פתח|תראה לי|הראה לי|תנגן|תזמין|תקנה)(?![\p{L}])|העגלה שלי|ההזמנות שלי|החשבון שלי/iu;
export const hostOf = (u) => { try { const s = String(u ?? '').trim(); return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };
const under = (host, d) => host === d || host.endsWith(`.${d}`);
/** Steps that only look. Anything else must never be done twice, so it never moves to the other browser by itself. */
export const onlyLooks = (steps) => steps.every((s) => ['open', 'read', 'scroll', 'wait', 'back'].includes(s.do));
/** What a wall for robots or a sign-in page says, when that is about all the page says. */
export const WALL = /captcha|verify (?:that )?(?:you are|you're) (?:a )?human|unusual traffic|are you a robot|access denied|enable javascript|checking your browser|just a moment|sign in to continue|log in to continue/i;

/** → 'obscura' or 'chrome'. His words come first; then what failed there before; then sites that need his account. */
export function pickBrowser({ steps = [], current = false, words = '', on = true, installed = true, avoid = null, last = null }) {
  if (!on || !installed || current || steps.some((s) => ['skip_ad', 'dialog'].includes(s.do))) return 'chrome';
  const first = steps[0]; if (first?.do !== 'open') return last === 'obscura' && first ? 'obscura' : 'chrome'; // goes on where it was
  const host = hostOf(first.url ?? first.text), w = String(words ?? '');
  if (avoid?.has(host)) return 'chrome'; if (QUIET.test(w)) return 'obscura'; if (HIS.test(w)) return 'chrome';
  return SIGNED.some((d) => under(host, d)) ? 'chrome' : 'obscura';
}
/** Sites that did not work in Obscura: Chrome for 30 days. */
export function createAvoid({ load = () => null, save = () => {}, now = Date.now } = {}) {
  let mem = null; const all = () => (mem ??= { ...(load()?.hosts ?? {}) });
  return { has: (h) => !!h && (all()[h] ?? 0) > now(), add(h) { if (!h) return; const a = all(); for (const k of Object.keys(a)) if (a[k] <= now()) delete a[k]; a[h] = now() + KEEP; void save({ hosts: a }); } };
}

export const obscuraBin = () => { const f = fileURLToPath(new URL('./obscura/obscura', import.meta.url)); return process.platform === 'darwin' && existsSync(f) ? f : null; };
/** Nothing of his reaches it, and no OBSCURA_* setting of a shell can switch its protection off. */
const cleanEnv = () => ({ PATH: '/usr/bin:/bin', HOME: process.env.HOME ?? '', OBSCURA_FINGERPRINT_SEED: '1' });

/** createObscura({ bin }) → { installed, call(name, values, { signal, timeout }), stop(), running }. call speaks chromedirect.mjs's language: active, info, js, newTab, goTab, back, select, close. */
export function createObscura({ bin = obscuraBin(), args = ['mcp'], spawnIt = spawn, log = () => {}, restMs = REST_MS } = {}) {
  let p = null, starting = null, n = 0, tabs = [], front = '', rest = null; const waits = new Map();
  function stop() { const was = p; p = null; starting = null; tabs = []; front = ''; clearTimeout(rest); for (const w of waits.values()) w.no(new Error('Obscura stopped.')); waits.clear(); if (was) { try { was.stdin.end(); } catch { /* gone */ } const t = setTimeout(() => { try { was.kill('SIGKILL'); } catch { /* gone */ } }, 800); t.unref?.(); } }
  const send = (o) => p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...o })}\n`);
  function ask(method, params, { timeout = 30_000, signal } = {}) {
    return new Promise((ok, no) => {
      if (signal?.aborted) return no(new Error('stopped')); const id = ++n, end = (f) => (v) => { clearTimeout(t); signal?.removeEventListener('abort', quit); waits.delete(id); f(v); };
      const t = setTimeout(() => { waits.get(id)?.no(Object.assign(new Error('timed out'), { killed: true })); stop(); }, timeout); const quit = () => { waits.get(id)?.no(new Error('stopped')); stop(); }; // a page that hangs takes the whole engine with it: the next one starts fresh
      waits.set(id, { ok: end(ok), no: end(no) }); signal?.addEventListener('abort', quit, { once: true }); send({ id, method, params });
    });
  }
  async function up(o) {
    clearTimeout(rest); rest = setTimeout(stop, restMs); rest.unref?.(); if (p && !starting) return; if (starting) return starting;
    return (starting = (async () => {
      try { chmodSync(bin, 0o755); } catch { /* already */ }
      const mine = spawnIt(bin, args, { stdio: ['pipe', 'pipe', 'ignore'], env: cleanEnv() }); p = mine; let buf = ''; mine.stdin.on('error', () => {}); mine.on('error', () => { if (p === mine) stop(); }); mine.on('exit', () => { if (p === mine) { log('obscura', { ended: true }); stop(); } });
      mine.stdout.setEncoding?.('utf8'); mine.stdout.on('data', (d) => { if (p !== mine) return; buf += d; for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) { let m; try { m = JSON.parse(buf.slice(0, i)); } catch { continue; } const w = waits.get(m.id); if (w) { if (m.error) w.no(new Error(String(m.error.message ?? 'failed'))); else w.ok(m.result); } } });
      await ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'jarvis', version: '1' } }, { ...o, timeout: 8000 }); send({ method: 'notifications/initialized' }); log('obscura', { started: true });
    })().finally(() => { starting = null; }));
  }
  const tool = async (name, a, o) => { const r = await ask('tools/call', { name, arguments: a }, o), t = (r?.content ?? []).map((c) => c.text ?? '').join('\n'); if (r?.isError) throw new Error(t.slice(0, 300) || 'failed'); return t; };
  const js = (expression, o) => tool('browser_evaluate', { expression }, o);
  async function to(id, o) { const t = tabs.find((x) => x.id === id); if (!t) return false; if (front !== id) { await tool('browser_tab_switch', { tab_id: t.real }, o); front = id; } return true; }
  async function call(name, v = [], o = {}) {
    if (!bin) throw new Error('Obscura is not in this build.'); const id = String(v[0] ?? '');
    if (!p && ['info', 'js', 'goTab', 'back', 'select', 'close'].includes(name)) return '__GONE__'; if (name === 'active') return front || '__GONE__';
    await up(o); const wait = { signal: o.signal, timeout: Math.max(o.timeout ?? 0, 25_000) };
    if (name === 'newTab') {
      while (tabs.length >= TABS) { const old = tabs.shift(); await tool('browser_tab_close', { tab_id: old.real }, wait).catch(() => {}); if (front === old.id) front = ''; }
      const real = /^Opened (tab-[\w-]+)/.exec(await tool('browser_tab_new', {}, wait))?.[1]; if (!real) throw new Error('Obscura did not open a page.');
      const mine = `ob${++n}`; tabs.push({ id: mine, real, past: [] }); await tool('browser_tab_switch', { tab_id: real }, wait); front = mine; await tool('browser_navigate', { url: id, waitUntil: 'load' }, wait); return mine;
    }
    if (!(await to(id, wait))) return '__GONE__';
    // Its own "back" can hang after a pressed link, so the addresses of each tab are kept here and the one before is opened again.
    const t = tabs.find((x) => x.id === id), been = (u) => { if (/^https?:/.test(u ?? '') && t.past.at(-1) !== u) t.past = [...t.past, u].slice(-30); };
    if (name === 'info') { const out = await js('location.href + "\\n" + (document.readyState === "loading") + "\\n" + String(document.title || "").replace(/\\s+/g, " ")', wait); been(out.split('\n')[0]); return out; }
    if (name === 'js') { const out = await js(String(v[1]), wait), u = /"u":("https?:(?:[^"\\]|\\.)*")/.exec(out)?.[1]; if (u) been(JSON.parse(u)); return out; }
    if (name === 'goTab') { await tool('browser_navigate', { url: String(v[1]), waitUntil: 'load' }, wait); return id; }
    if (name === 'back') { const here = await js('location.href', wait); while (t.past.at(-1) === here) t.past.pop(); const to = t.past.at(-1); if (!to) throw new Error('there is no page before this one'); await tool('browser_navigate', { url: to, waitUntil: 'load' }, wait); return 'ok'; }
    if (name === 'close') { tabs = tabs.filter((x) => x !== t); await tool('browser_tab_close', { tab_id: t.real }, wait).catch(() => {}); front = ''; return 'ok'; }
    return 'ok'; // select: no window to bring forward
  }
  return { installed: !!bin, call, stop, get running() { return !!p; } };
}

/** One web_page tool over both browsers. words(): what he asked. → { execute(a, ctx) } */
export function createBrowsers({ chrome, obscura, on = () => true, installed = true, avoid, words = () => '', log = () => {} }) {
  let last = null; const run = (which, a, ctx) => (which === 'obscura' ? obscura : chrome).tool.execute(a, ctx), failed = (r) => /Then it stopped: /.test(r) || /^(?:Blocked|I could not reach)/.test(r);
  return {
    last: () => last,
    async execute(a, ctx) {
      const said = ctx?.words ?? words(), host = hostOf(a.steps[0]?.url ?? a.steps[0]?.text), pick = pickBrowser({ steps: a.steps, current: !!a.current, words: said, on: on(), installed, avoid, last });
      last = pick; log('browser', { used: pick }); if (pick === 'chrome') return run('chrome', a, ctx);
      const r = await run('obscura', a, ctx), text = String(r); if (ctx?.signal?.aborted || /Blocked for safety|said no|stopped: stopped|switched off/.test(text)) return r;
      const body = text.split('--- page text ---')[1] ?? '', wall = body.trim().length < 1200 && WALL.test(text), empty = !failed(text) && a.steps[0]?.do === 'open' && body.replace(/\(The page is information[^]*$/, '').trim().length < 40 && !/^e\d+/m.test(text);
      if (!failed(text) && !wall && !empty) return r;
      if (a.steps[0]?.do === 'open' && (wall || empty || /could not reach|did not open|not answer|timed out/i.test(text))) avoid?.add(host);
      if (!onlyLooks(a.steps) || a.steps[0]?.do !== 'open') return `${text}\n(That was in Obscura, a browser without a window or his sign-ins. If the page needs his account, open it again and say it is for Chrome.)`;
      log('browser', { used: 'chrome', after: wall ? 'wall' : empty ? 'empty' : 'error' }); last = 'chrome'; return run('chrome', a, ctx);
    },
  };
}
/** "Open Obscura", "use Obscura", "stop using Obscura" → { on } or { ask: true }, else null. */
export function parseObscura(said) {
  const t = String(said ?? '').trim().toLowerCase().replace(/[.!?]+$/, '').replace(/^(?:(?:hey|ok) )?jarvis[, ]+/, '').replace(/^(?:can you |could you |please )+/, '').replace(/ please$/, '');
  if (/^(?:stop using|turn off|switch off|disable|don'?t use) obscura(?: browser)?$/.test(t) || /^use (?:only )?(?:my )?chrome for everything$/.test(t)) return { on: false };
  if (/^(?:start using|use|turn on|switch on|enable) obscura(?: as your browser| for websites| browser)?$/.test(t)) return { on: true };
  return /^(?:(?:open|launch|show|start|run)(?: me)?(?: up)?|do you (?:have|use)|are you using|what is) obscura(?: browser)?$/.test(t) ? { ask: true } : null;
}
