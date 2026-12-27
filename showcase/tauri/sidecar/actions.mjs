// Pure helpers for acting in other apps without lying or repeating yourself (fix/actions-reliability). Nothing here touches the
// Mac: tools.mjs and geminilive.mjs pass in the helper calls, so every rule can be tested with fakes.
import { spawn } from 'node:child_process';
import path from 'node:path';

/** The `do` values an act_in_app step may have (the zod enum in tools.mjs is built from this, so a guess like "write" is caught early). */
export const ACT_DOS = ['click_text', 'fill', 'choose', 'scroll', 'set', 'focus', 'click', 'type', 'paste', 'search', 'key', 'click_at', 'hover', 'wait', 'tab', 'workspace', 'open_tab', 'skip_ad', 'close_tab', 'move_tab', 'workspace_create', 'workspace_rename', 'read_window', 'take_screenshot', 'screenshot'];

/** A clear message for a step whose `do` is not one of ACT_DOS (before any screenshot rule can hide it), or null. */
export function unknownDo(steps) {
  for (const s of Array.isArray(steps) ? steps : []) {
    if (s && typeof s === 'object' && s.do != null && !ACT_DOS.includes(String(s.do))) return `"${String(s.do).slice(0, 30)}" is not an act_in_app step. Use one of: ${ACT_DOS.filter((d) => !['read_window', 'take_screenshot', 'screenshot'].includes(d)).join(', ')}. To put text in a field use fill (field, text) or type (text) or paste (text).`;
  }
  return null;
}

export const normText = (s) => String(s ?? '').toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\p{L}\p{N}\s']/gu, ' ').replace(/\s+/g, ' ').trim();

/** True when `text` can be traced to what he said this turn (`heard`: the transcript or his typed words). Long text (an essay the
 * model wrote itself) always passes: it is generated content, not a phrase he dictated. */
export function textFromThisTurn(text, heard, { generatedAt = 200 } = {}) {
  const t = normText(text), h = normText(heard);
  if (!t) return true;
  if (String(text).length >= generatedAt) return true;
  if (!h) return false;
  if (h.includes(t)) return true;
  // Dictation is paraphrased by speech to text: most of the words must be there, in any order (a 1-2 word phrase must match fully).
  const words = t.split(' '), hs = new Set(h.split(' '));
  const hit = words.filter((w) => hs.has(w)).length;
  return words.length <= 2 ? hit === words.length : hit / words.length >= 0.7;
}

/** Remembers typing attempts (app + field + text) so the same text is never typed twice by accident.
 *  status: 'ok' (a tool said it landed), 'uncertain' (cancelled, or failed after keys may have been sent). */
export function createTypedLedger({ now = Date.now, okMs = 6000, uncertainMs = 90_000, cap = 40 } = {}) {
  const rows = [];
  const key = (target, field, text) => `${String(target ?? '').toLowerCase()}|${normText(field)}|${normText(text)}`;
  return {
    note(target, field, text, status) { rows.push({ k: key(target, field, text), status, at: now() }); if (rows.length > cap) rows.shift(); },
    /** 'uncertain' | 'recent' | null: has this exact text been (maybe) typed there lately? */
    check(target, field, text) {
      const k = key(target, field, text), t = now();
      for (let i = rows.length - 1; i >= 0; i--) {
        const r = rows[i];
        if (r.k !== k) continue;
        if (r.status === 'uncertain' && t - r.at <= uncertainMs) return 'uncertain';
        if (r.status === 'ok' && t - r.at <= okMs) return 'recent';
        return null;
      }
      return null;
    },
    clear(target, field, text) { const k = key(target, field, text); for (let i = rows.length - 1; i >= 0; i--) if (rows[i].k === k) rows.splice(i, 1); },
    get size() { return rows.length; },
  };
}

/** How many times `probe` shows in `haystack` (whitespace and case folded). */
export function countIn(haystack, probe) {
  const h = normText(haystack), p = normText(probe);
  if (!p) return 0;
  let n = 0;
  for (let i = h.indexOf(p); i >= 0; i = h.indexOf(p, i + p.length)) n++;
  return n;
}
export const probeOf = (text) => normText(text).slice(0, 40).trim();

/** Did the text land? before/after: the window's readable text (controls' values + page text). 'landed', 'duplicated', 'missing' (the app shows
 *  its text and it is not there) or 'unknown' (the app shows no text to check, e.g. a canvas). inTitle: the window title now holds it. */
export function judgeTyped({ before = '', after = '', text, inTitle = false, readable = true }) {
  const p = probeOf(text);
  if (!p) return 'unknown';
  if (inTitle) return 'title';
  const b = countIn(before, p), a = countIn(after, p);
  if (a >= b + 2) return 'duplicated';
  if (a > b) return 'landed';
  if (!normText(after)) return 'unknown';
  // Text that was already there before (b > 0) and did not grow: cannot tell a miss from nothing new, and a canvas shows nothing at all.
  return b > 0 || !readable ? 'unknown' : 'missing'; // "missing" only when the place the text goes is provably readable (a focused text field), never for a canvas that shows its toolbar
}

/** The words of a result about a typed text, honest about what was checked. */
export function typedVerdictText(v, where) {
  return {
    landed: `Pasted into ${where} and read it back: it is there.`,
    duplicated: `It is now in ${where} more than once: it landed twice. Do not type it again; tell him, and he can undo with cmd+z.`,
    title: `It went into the window title of ${where}, not the body. Tell him; do not paste it again.`,
    missing: `I pasted it into ${where}, but reading the window back does not show it.`,
    unknown: `Pasted into ${where}; I could not read it back to confirm (the app does not show its text). Ask him to look, or take a screenshot to check.`,
  }[v];
}

/** A screenshot that came back empty or flat (a window caught mid-switch). bytes: the JPEG's size, [w, h]: its pixels. */
export function isBlankShot(bytes, size) {
  const n = Number(bytes), px = Array.isArray(size) ? Number(size[0]) * Number(size[1]) : 0;
  if (!Number.isFinite(n) || n <= 0) return false; // unknown: never claim blank
  if (n < 1500) return true;
  return px > 200_000 && n < 14_000 && n / px < 0.006;
}

/** Calls `fn` every `everyMs` until it returns a truthy value or `timeoutMs` passes. Returns the last value. */
export async function pollUntil(fn, { timeoutMs = 3000, everyMs = 250, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), signal = null } = {}) {
  const t0 = Date.now();
  let v = await fn();
  while (!v && Date.now() - t0 < timeoutMs && !signal?.aborted) { await sleep(everyMs); v = await fn(); }
  return v;
}

/** Pipes `text` into a command's stdin (pbcopy). Resolves { ok }. */
export function pipeTo(cmd, args, text, { spawnImpl = spawn, timeoutMs = 5000 } = {}) {
  return new Promise((res) => {
    let child;
    try { child = spawnImpl(cmd, args, { stdio: ['pipe', 'ignore', 'ignore'] }); } catch { return res({ ok: false }); }
    const t = setTimeout(() => { try { child.kill(); } catch { /* gone */ } res({ ok: false }); }, timeoutMs);
    child.on('error', () => { clearTimeout(t); res({ ok: false }); });
    child.on('close', (code) => { clearTimeout(t); res({ ok: code === 0 }); });
    try { child.stdin.end(text); } catch { /* closed */ }
  });
}

/** True when `osascript -e 'clipboard info'` output says the clipboard holds plain text only (so putting it back loses nothing). */
export const clipboardIsText = (info) => {
  const s = String(info ?? '').trim();
  if (!s) return true; // empty clipboard: nothing to lose
  const kinds = [...s.matchAll(/«class ([^»]+)»|(\bstring\b|Unicode text|picture|file|alias)/gi)].map((m) => (m[1] ?? m[2]).toLowerCase());
  return kinds.length > 0 && kinds.every((k) => ['utf8', 'utxt', 'ut16', 'text', 'string', 'unicode text'].includes(k));
};

// What he asked in words: "look up X in Dictionary", "search for X in Notes".
const LOOKUP = /\b(look(?:ed|ing)?(?: it| that| this)? up|search(?:ing)?(?: for| up)?|find(?: out)?|define|definition of)\b[^.?!]{0,80}\b(?:in|on|using|with|inside) (?:the |my )?([a-z][\w .+-]{1,30})/i;
/** { app } when his words ask to look something up inside an app (the first match), else null. */
export function lookupIntent(words) {
  const m = LOOKUP.exec(String(words ?? ''));
  if (!m) return null;
  const app = m[2].replace(/\b(app|application|please|now|for me|right now|on (?:my|the) screen)\b.*$/i, '').trim();
  if (!app || /^(google|the web|web|internet|youtube|my screen|screen|here|there|it|this|that)$/i.test(app)) return null;
  return { app };
}

// ---------- macOS hooks (tests replace these fields with fakes) ----------
import { execFile } from 'node:child_process';
const runCmd = (cmd, args, { timeout = 8000 } = {}) => new Promise((res) => execFile(cmd, args, { timeout, maxBuffer: 4 << 20 }, (err, stdout, stderr) => res({ err, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') })));
export const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
/** How long things wait (a test sets these to 0). */
export const timing = { settle: 700, quitMs: 4000, focusMs: 1500, launchMs: 4000, every: 250, focusEvery: 150, confirmMs: 1000, docsLoadMs: 20_000, docsEvery: 500, docsAfterClick: 400, shotSettle: 150, blankRetry: 300 };
/** The clipboard. read/info are for putting back what was there; write sets it. */
export const clipboard = {
  info: async () => (await runCmd('osascript', ['-e', 'clipboard info'])).stdout,
  read: async () => { const r = await runCmd('pbpaste', []); return r.err ? null : r.stdout; },
  ownAt: 0, // when Jarvis himself last wrote it: what passes through then is not something he copied (cliphistory.mjs)
  write: async (text) => { clipboard.ownAt = Date.now(); try { return (await pipeTo('pbcopy', [], text)).ok; } finally { clipboard.ownAt = Date.now(); } },
};
/** Asking macOS about apps. Names are checked by appName() before they get here and never contain quotes. */
export const appctl = {
  supported: () => process.platform === 'darwin',
  osascript: async (script) => { const r = await runCmd('osascript', ['-e', script]); if (r.err) throw new Error(r.stderr.trim() || 'osascript failed'); return r.stdout.trim(); },
  force: async (name) => (await runCmd('pkill', pkillArgs(name))).err == null,
  open: async (name) => (await runCmd('open', ['-a', name])).err == null,
  // Set by tools.mjs to his own screen helper: { app, bundle } of what is in front. System Events needs a permission this Mac refuses, so every check came back "unknown" (11 of 11 in the log).
  front: null,
};
/** A plain app name safe to put in an AppleScript string, or null. */
export const appName = (s) => { const n = String(s ?? '').trim(); return /^[\p{L}\p{N}&+'()_][\p{L}\p{N} .&+'()_-]{0,59}$/u.test(n) ? n : null; };
/** pkill arguments: -- ends the options, so a name can never be read as one. */
export const pkillArgs = (name) => ['-9', '-x', '--', name];
export const isRunning = async (name) => (await appctl.osascript(`application "${name}" is running`)) === 'true';
export const frontApp = async () => appctl.osascript('tell application "System Events" to name of first application process whose frontmost is true');
// Exact name, case-insensitive: "Notes" is never "Sticky Notes". A near match is reported by focusApp, not accepted.
const sameApp = (a, b) => { const x = normText(a), y = normText(b); return !!x && x === y; };
const nearApp = (a, b) => { const x = normText(a), y = normText(b); return !!x && !!y && x !== y && (x.includes(y) || y.includes(x)); };

/** Quits an app and only says so when it is gone. { state: 'quit' | 'not_running' | 'still_running' | 'force_quit' }. */
export async function quitApp(name, { force = false } = {}) {
  if (!(await isRunning(name))) return { state: 'not_running' };
  if (force) {
    await appctl.force(name);
    const gone = await pollUntil(async () => !(await isRunning(name)), { timeoutMs: timing.quitMs, everyMs: timing.every, sleep: sleepMs });
    return { state: gone ? 'force_quit' : 'still_running' };
  }
  await appctl.osascript(`tell application "${name}" to quit`).catch(() => {});
  const gone = await pollUntil(async () => !(await isRunning(name)), { timeoutMs: timing.quitMs, everyMs: timing.every, sleep: sleepMs });
  return { state: gone ? 'quit' : 'still_running' };
}
// The frontmost process as { name, bundle, pid }: one osascript run, tab separated (a name may hold any other character).
const FRONT_SCRIPT = `tell application "System Events"
set p to first application process whose frontmost is true
set b to ""
try
set b to bundle identifier of p
end try
return (name of p) & tab & b & tab & (unix id of p)
end tell`;
export async function frontInfo() {
  const own = await Promise.resolve(appctl.front?.()).catch(() => null);
  if (own?.app) return { name: String(own.app).trim(), bundle: String(own.bundle ?? '').trim(), pid: null };
  const [name = '', bundle = '', pid = ''] = String(await appctl.osascript(FRONT_SCRIPT)).split('\t');
  return { name: name.trim(), bundle: bundle.trim(), pid: Number(pid) || null };
}
/** Brings an app to the front and checks it by bundle id (and, failing that, the process's own frontmost flag), not by its name alone.
 *  { state: 'front' | 'ambiguous' | 'not_front' | 'failed', front, frontBundle, frontPid, wasRunning }. One activate, a short check. */
// `name` goes into AppleScript text below: it is safe because appName() (the only caller's gate) rejects quotes and backslashes.
export async function focusApp(name) {
  const was = await isRunning(name).catch(() => false);
  const bundle = String(await appctl.osascript(`id of application "${name}"`).catch(() => '')).trim().toLowerCase();
  await appctl.osascript(`tell application "${name}" to activate`);
  const isIt = (f) => sameApp(f.name, name) || (!!bundle && f.bundle.toLowerCase() === bundle);
  let last = { name: '', bundle: '', pid: null };
  const inFront = await pollUntil(async () => { last = await frontInfo().catch(() => last); return isIt(last); }, { timeoutMs: timing.focusMs, everyMs: timing.focusEvery, sleep: sleepMs });
  // Asked nicely and still not in front (macOS may ignore a background helper's request): opened the way a click in the Dock does, and looked at again.
  if (!inFront && appctl.front && last.name && await appctl.open(name).catch(() => false)) {
    if (await pollUntil(async () => { last = await frontInfo().catch(() => last); return isIt(last); }, { timeoutMs: timing.focusMs, everyMs: timing.focusEvery, sleep: sleepMs })) return { state: 'front', front: last.name, frontBundle: last.bundle, frontPid: last.pid, wasRunning: was };
  }
  const base = { front: last.name, frontBundle: last.bundle, frontPid: last.pid, wasRunning: was };
  if (inFront) return { state: 'front', ...base };
  // The process may say it is frontmost even when the name and bundle differ (a wrapper): its own flag counts.
  if (!(appctl.front && last.name) && (await appctl.osascript(`tell application "System Events" to frontmost of application process "${name}"`).catch(() => 'false')) === 'true') return { state: 'front', ...base };
  if (nearApp(last.name, name)) return { state: 'ambiguous', ...base };
  return { state: (await isRunning(name).catch(() => false)) ? 'not_front' : 'failed', ...base };
}
/** After `open -a`: the app must be running at two checks about a second apart (a process that is still shutting down looks running once).
 *  If it died in between, `reopen()` runs once and the check starts again. */
export async function waitRunning(name, { reopen = null, confirm = true } = {}) {
  const up = () => pollUntil(() => isRunning(name).catch(() => false), { timeoutMs: timing.launchMs, everyMs: timing.every, sleep: sleepMs });
  // confirm: the app was already running when `open` was called, so it may have been shutting down: look twice. A cold start needs one look.
  const stable = async () => { if (!(await up())) return false; if (!confirm) return true; await sleepMs(timing.confirmMs); return isRunning(name).catch(() => false); };
  if (await stable()) return true;
  if (!reopen || !confirm) return false;
  await reopen().catch(() => {});
  return stable();
}

// ---------- paste (long text, Google Docs, pages whose focus is not a text field) ----------
const blobOfRead = (r) => {
  const controls = Array.isArray(r?.controls) ? r.controls : [], texts = Array.isArray(r?.texts) ? r.texts : r?.texts ? [String(r.texts)] : [];
  return { blob: [...controls.map((c) => c.value ?? ''), ...texts].join('\n'), title: String(r?.window?.title ?? ''), win: r?.window ?? null, controls };
};
export { blobOfRead };

/** Puts `text` on the clipboard, presses cmd+v, reads the window back and says whether it landed. The clipboard is put back when it held text.
 *  read(): → the helper's `ui` result for the window; key(combo): presses it there. At most one retry, and only after a verified miss. */
export async function pasteInto({ read, key, text }) {
  const before = blobOfRead(await read().catch(() => null));
  const textOnly = clipboardIsText(await clipboard.info().catch(() => ''));
  const saved = textOnly ? await clipboard.read().catch(() => null) : null;
  if (!(await clipboard.write(String(text)))) return { verdict: 'failed', clip: 'I could not use the clipboard, so nothing was pasted.' };
  let verdict = 'unknown', after = before, tries = 0;
  try {
    while (tries < 2) {
      tries++;
      await key('cmd+v');
      await sleepMs(timing.settle);
      after = blobOfRead(await read().catch(() => null));
      const p = probeOf(text);
      const inTitle = !!p && normText(after.title).includes(p) && !normText(before.title).includes(p);
      const readable = after.controls.some((c) => c.focused === true && /field$|area$/.test(String(c.role ?? '')));
      verdict = judgeTyped({ before: before.blob, after: after.blob, text, inTitle, readable });
      if (verdict !== 'missing') break; // a retry only after a verified miss (the window shows text and the paste is not in it)
    }
  } finally {
    if (saved !== null) await clipboard.write(saved).catch(() => {});
  }
  const clip = textOnly ? '' : ' (His clipboard held something other than text, so it was replaced.)';
  return { verdict, tries, clip };
}

/** The arguments for macOS `open`: a link or path (optionally in an app, or revealed in Finder with -R), or an app by name. */
// Text files always go to TextEdit by name: plain `open` sends .md to whatever claims it (Xcode), and `open -t` to the default
// text editor, which became VS Code once that was installed.
export const TEXT_EXT = /\.(md|markdown|txt|text|rtf|json|csv|log|ya?ml|toml|srt|ini|conf)$/i;
export function macOpenArgs({ isUrl, isPath, reveal, app, target, expanded }) {
  if (reveal && isPath) return ['-R', expanded];
  if (isPath && !app && !isUrl && TEXT_EXT.test(String(expanded))) return ['-a', 'TextEdit', String(expanded).startsWith('-') ? `./${expanded}` : expanded]; // never an option
  const inApp = app && (isUrl || isPath) ? ['-a', String(app)] : [];
  return isUrl || isPath ? [...inApp, isPath ? expanded : target] : ['-a', target];
}

const RETRY_WORDS = new Set('yes yeah yep yup ok okay sure please go ahead do it again try retry that this once more time one the same now then and you can could just redo type paste also right thanks thank'.split(' '));
/** True when his words are only a retry or a confirmation ("try again", "yes do it"): no new text, so they refer to the last pending request. */
export function isRetryWords(words) {
  const t = normText(words);
  if (!t) return false;
  const w = t.split(' ');
  return w.length <= 8 && w.every((x) => RETRY_WORDS.has(x));
}

// Names people say that are websites, not apps: "open Google Docs". A real app of that name always wins (this is only asked when there is none).
const SITES = { 'google docs': 'https://docs.google.com', docs: 'https://docs.google.com', 'google sheets': 'https://sheets.google.com', 'google slides': 'https://slides.google.com', 'google drive': 'https://drive.google.com', 'google calendar': 'https://calendar.google.com', gmail: 'https://mail.google.com', 'google mail': 'https://mail.google.com', 'google ai studio': 'https://aistudio.google.com', 'ai studio': 'https://aistudio.google.com', 'google maps': 'https://maps.google.com', 'google photos': 'https://photos.google.com', 'google keep': 'https://keep.google.com', 'google meet': 'https://meet.google.com', gemini: 'https://gemini.google.com', youtube: 'https://www.youtube.com', 'youtube studio': 'https://studio.youtube.com', chatgpt: 'https://chatgpt.com', claude: 'https://claude.ai', tiktok: 'https://www.tiktok.com', instagram: 'https://www.instagram.com', facebook: 'https://www.facebook.com', twitter: 'https://x.com', x: 'https://x.com', reddit: 'https://www.reddit.com', netflix: 'https://www.netflix.com', amazon: 'https://www.amazon.com', paypal: 'https://www.paypal.com', github: 'https://github.com', canva: 'https://www.canva.com', notion: 'https://www.notion.so', linkedin: 'https://www.linkedin.com', wikipedia: 'https://www.wikipedia.org', 'whatsapp web': 'https://web.whatsapp.com' };
export const siteOf = (name) => SITES[String(name ?? '').toLowerCase().replace(/^(?:the|my)\s+/, '').replace(/\s+(?:app|website|site|page)$/, '').trim()] ?? null;
/** Whether the page in front is the one that was opened: the same site (a www. or a country page counts). */
export function sameSite(a, b) {
  const h = (u) => { try { return new URL(u).hostname.replace(/^(?:www|m)\./, '').toLowerCase(); } catch { return ''; } }, x = h(a), y = h(b);
  return !!x && !!y && (x === y || x.endsWith(`.${y}`) || y.endsWith(`.${x}`));
}

/** Words that ask where a file is, not for what it says ("show it in Finder", "which folder"). */
export const wantsShown = (w) => /\b(finder|folder|reveal|locat\w*|where)\b|בפיינדר|תיקי|איפה/i.test(String(w ?? ''));
/** The window that shows this file: its title is the file's name, with or without the ending, maybe with more after it ("a.md — Edited"). */
export function showsFile(windows, file, app = '') {
  const name = path.basename(String(file)).normalize('NFC').toLowerCase(), bare = name.replace(/\.[^.]+$/, ''), want = String(app).toLowerCase().replace(/\.app$/, '');
  return (Array.isArray(windows) ? windows : []).find((w) => {
    const t = String(w?.title ?? '').normalize('NFC').toLowerCase().trim();
    if (!t || (want && !String(w.app ?? '').toLowerCase().includes(want))) return false;
    return t.includes(name) || (bare.length > 2 && (t === bare || t.startsWith(`${bare} `)));
  }) ?? null;
}

/** The `open` arguments for something an agent or tile opens: a link as it is, a file by macOpenArgs (text files in the text editor). */
export const openArgsFor = (p) => (/^[a-z][a-z0-9+.-]*:\/\//i.test(String(p)) ? [String(p)] : macOpenArgs({ isUrl: false, isPath: true, reveal: false, target: p, expanded: String(p) }));
