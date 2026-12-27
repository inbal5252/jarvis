// Which browser does a website job: "fast" (obscura, hidden, signed in to nothing) or "chrome" (his own Chrome, with his sign-ins). Code decides, never the model.
// obscura (github.com/h4ckf0r0day/obscura, Apache-2.0) runs as `obscura serve` on this Mac only, and Playwright MCP talks to it. No stealth or anti-bot
// option is ever given, and its block on private network addresses stays on.
import net from 'node:net'; import crypto from 'node:crypto'; import { spawn } from 'node:child_process'; import { chmodSync, existsSync } from 'node:fs'; import { fileURLToPath } from 'node:url';

/** How long a site that did not work on the fast engine stays in Chrome. */
export const KEEP = 30 * 864e5;
/** Sites that are only of use signed in (obscura has none of his sign-ins), or that he wants to watch. */
const SIGNED = ['mail.google.com', 'accounts.google.com', 'myaccount.google.com', 'docs.google.com', 'drive.google.com', 'calendar.google.com', 'photos.google.com', 'contacts.google.com', 'gmail.com', 'youtube.com', 'youtu.be', 'facebook.com', 'messenger.com', 'instagram.com', 'whatsapp.com', 'x.com', 'twitter.com', 'linkedin.com', 'tiktok.com', 'netflix.com', 'spotify.com', 'disneyplus.com', 'primevideo.com', 'paypal.com', 'outlook.com', 'outlook.live.com', 'outlook.office.com', 'office.com', 'icloud.com', 'bankhapoalim.co.il', 'leumi.co.il', 'discountbank.co.il', 'mizrahi-tefahot.co.il', 'isracard.co.il', 'max.co.il', 'cal-online.co.il', 'maccabi4u.co.il', 'clalit.co.il'];
/** His words that ask for nothing to appear. */
const QUIET = /\bin the background\b|\bquietly\b|\b(?:don'?t|do not|without) open(?:ing)? anything\b|ברקע|בשקט|בלי לפתוח/i;
/** His words that mean his Chrome: he wants to see it, or it is something of his. */
const HIS = /\b(?:in|on|with|use) (?:my )?(?:chrome|browser)\b|chrome window|בכרום|בדפדפן שלי|\bshow me\b|(?:^(?:on the web: )?(?:(?:hey )?jarvis,? )?|[,.;] ?|\b(?:and|then|please|can you|could you|to) )(?:(?:hey )?jarvis,? )?(?:open|go to|take me to|watch|play)\b(?! out\b)|\bmy (?:[\w'-]+ ){0,2}?(?:account|orders?|cart|basket|inbox|profile|subscriptions?|bookings?|feed|wish ?list|messages|e-?mails?)\b|\b(?:to|into) (?:the |my )?(?:[\w'-]+ )?(?:cart|basket|wish ?list)\b|\bsign(?:ed)? ?in\b|\blog(?:ged)? ?in(?:to)?\b|(?<![\p{L}])(?:תפתח|פתח|תראה לי|הראה לי|תנגן)(?![\p{L}])|העגלה שלי|ההזמנות שלי|החשבון שלי/iu;
/** Words that only ask to find something out: no account is needed for that. */
const READING = /\b(?:compare|comparison|research|read|search|find|look(?: ?up| for| into)?|check|what|which|how|who|when|where|is there|are there|prices?|cheapest|best|reviews?|news|story|stories|summar\w*|tell me)\b|(?<![\p{L}])(?:תשווה|השווה|תחפש|חפש|תמצא|תבדוק|בדוק|מחיר|מחירים|תקרא|מה|כמה)(?![\p{L}])/iu;
export const wantsToSee = (words) => !QUIET.test(String(words)) && /\b(?:in|on) (?:my )?(?:chrome|browser)\b|\bshow me\b|\b(?:open|watch|play|go to|take me to)\b|בכרום|תפתח|תראה לי|תנגן/i.test(String(words));
export const hostOf = (u) => { try { const s = String(u ?? '').trim(); return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };
const under = (host, d) => host === d || host.endsWith(`.${d}`);

/** The sites that did not work on the fast engine, chrome-only for 30 days. load/save: a small file of his own. */
export function createChromeOnly({ load = () => null, save = () => {}, now = Date.now } = {}) {
  let mem = null; const all = () => (mem ??= { ...(load()?.hosts ?? {}) });
  return { has: (host) => !!host && (all()[host] ?? 0) > now(), add(host) { if (!host) return; const a = all(); for (const k of Object.keys(a)) if (a[k] <= now()) delete a[k]; a[host] = now() + KEEP; void save({ hosts: a }); } };
}
/** → { engine: 'chrome' | 'fast', why }. In order: his words; what failed before; sites that need his account; reading and background work; sites he uses. */
export function pickEngine({ url = '', words = '', memory, learned, background = false, fast = true }) {
  const host = hostOf(url), w = String(words).trim(), to = (engine, why) => ({ engine, why });
  if (!fast) return to('chrome', 'no-fast');
  if (QUIET.test(w)) return to('fast', 'words-quiet');
  if (HIS.test(w)) return to('chrome', 'words-chrome');
  if (memory?.has(host)) return to('chrome', 'remembered');
  if (SIGNED.some((d) => under(host, d))) return to('chrome', 'signed-site');
  if (background) return to('fast', 'background');
  if (READING.test(w)) return to('fast', 'reading');
  if (learned?.has(host)) return to('chrome', 'learned');
  return to('fast', 'default');
}

export const obscuraBin = () => { const f = fileURLToPath(new URL('./obscura/obscura', import.meta.url)); return process.platform === 'darwin' && existsSync(f) ? f : null; };
const freePort = () => new Promise((ok, no) => { const s = net.createServer(); s.on('error', no); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const listening = async (port, ms) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) if (await new Promise((r) => { const c = net.connect(port, '127.0.0.1', () => { c.destroy(); r(true); }); c.on('error', () => r(false)); })) return true; return false; };
/** A clean environment: nothing of his reaches it, and no OBSCURA_* setting of the shell can switch protection off. The fixed seed keeps the page's view of this
 *  computer the same every time (without it obscura makes up new values each session). */
export const obscuraEnv = (token) => ({ PATH: '/usr/bin:/bin', HOME: process.env.HOME ?? '', OBSCURA_CDP_TOKEN: token, OBSCURA_FINGERPRINT_SEED: '1' });
export const OBSCURA_ARGS = (port) => ['serve', '--host', '127.0.0.1', '--port', String(port)];

/** The hidden engine: obscura, and a Playwright MCP of its own connected to it. open: openServer. → { installed(), start() -> server } */
export function createFast({ bin, cli, node = process.execPath, args, open, spawnIt = spawn, ready = listening }) {
  return {
    installed: () => !!bin && existsSync(bin) && !!cli && existsSync(cli),
    async start({ onExit = () => {} } = {}) {
      const port = await freePort(), token = crypto.randomBytes(32).toString('hex'); try { chmodSync(bin, 0o755); } catch { /* already */ }
      // Through sh, which ends obscura when its input closes: so it never outlives Jarvis, however Jarvis ends.
      const p = spawnIt('/bin/sh', ['-c', '"$0" "$@" >/dev/null 2>&1 & p=$!; cat >/dev/null; kill $p 2>/dev/null', bin, ...OBSCURA_ARGS(port)], { stdio: ['pipe', 'ignore', 'ignore'], env: obscuraEnv(token) });
      const quit = () => p.stdin?.end(); p.on?.('error', () => {}); p.stdin?.on?.('error', () => {});
      try {
        if (!(await ready(port, 6000))) throw new Error('The fast browser did not start.');
        const s = open({ command: node, args: [cli, ...args, '--cdp-endpoint', `ws://127.0.0.1:${port}/devtools/browser`, '--cdp-timeout', '8000'], env: { ...process.env, PLAYWRIGHT_MCP_CDP_HEADERS: `Authorization: Bearer ${token}` }, onExit: () => { quit(); onExit(); } }), close = s.close;
        s.close = () => { close(); quit(); };
        try { s.names = await s.begin(); } catch (e) { s.close(); throw e; } return s;
      } catch (e) { quit(); throw e; }
    },
  };
}
