// Context awareness: which app, window and project the user is in, kept cheap and private. It only reads the front window's
// app name, title and (when the helper gives one) file path: never screen content (take_screenshot stays on demand).
// Titles and paths that look private collapse to { activity: 'private' }; nothing here is written to memory or the task log.
import fs from 'node:fs';
import path from 'node:path';

const MAX_FAILS = 5; // reads that fail in a row before polling stops for good (reported once)

const CATEGORIES = [
  ['coding', /\b(code|vscodium|cursor|windsurf|zed|xcode|terminal|iterm2?|ghostty|warp|kitty|alacritty|wezterm|intellij|pycharm|webstorm|goland|rubymine|clion|rider|phpstorm|android studio|sublime|nova|bbedit|neovide|emacs|vim)\b/i],
  ['browsing', /\b(safari|chrome|chromium|firefox|arc|edge|brave|opera|vivaldi|orion|zen)\b/i],
  ['chatting', /\b(slack|messages|discord|whatsapp|telegram|signal|teams|mail|outlook|skype|zoom|facetime|messenger|wechat)\b/i],
  ['writing', /\b(pages|word|notion|obsidian|bear|notes|textedit|ulysses|scrivener|craft|drafts|typora|logseq|onenote|evernote)\b/i],
  ['media', /\b(spotify|music|vlc|quicktime|iina|podcasts|tv|plex|netflix|youtube|twitch|photos|garageband|logic|final cut|davinci|premiere)\b/i],
];
/** Coarse label for an app name; no screen content involved. */
export const categoryOf = (app) => CATEGORIES.find(([, re]) => re.test(String(app ?? '')))?.[0] ?? 'other';

const PASSWORD_APPS = /(1password|bitwarden|lastpass|dashlane|keepass|enpass|keychain access|^passwords$|proton pass|nordpass|roboform|keeper)/i;
// "password" / "sign in" style titles, and tokens that look like secrets (API keys, tokens, key blocks).
const SECRET_TITLE = /(?<![A-Za-z])(pass(words?|codes?|phrases?)|sign[ -]?ins?|log[ -]?ins?|sign[ -]?up|2fa|two[- ]factor|verification codes?|one[- ]time|secrets?|credentials?|private keys?|api[ _-]?keys?|tokens?|\.env|id_(rsa|ed25519)|\.pem)(?![A-Za-z])/i;
const SECRET_TOKEN = /(\bsk-[A-Za-z0-9_-]{16,}|\bgh[pousr]_[A-Za-z0-9]{20,}|\bAKIA[0-9A-Z]{12,}|\bxox[abpr]-[A-Za-z0-9-]{10,}|\b[A-Fa-f0-9]{32,}\b|BEGIN [A-Z ]*PRIVATE KEY)/;

const SHELL = /^-?(zsh|bash|fish|sh|nu|tmux|login)$/i;
const APP_SUFFIX = /^(visual studio code( - insiders)?|code( - insiders)?|vscodium|cursor|windsurf|zed|xcode|terminal|iterm2?|ghostty|warp)$/i;
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const segments = (title) => clean(title).split(/\s+[—–-]\s+/).map((s) => s.replace(/\s*\[[^\]]*\]\s*$/, '').replace(/\s*\((workspace|worktree)\)\s*$/i, '').replace(/^[●•*]\s*/, '').trim()).filter(Boolean);
const pathTokens = (title) => String(title ?? '').match(/(?:~|\/)[^\s"'|:—–]*/g) ?? [];

/** Walks up from a file path to the folder holding .git (at most 12 levels); null when there is none. */
export function findGitRoot(p, exists = fs.existsSync) {
  let dir = path.dirname(String(p ?? ''));
  for (let i = 0; i < 12 && dir && dir !== path.dirname(dir); i++, dir = path.dirname(dir)) {
    try { if (exists(path.join(dir, '.git'))) return dir; } catch { return null; }
  }
  return null;
}

/** True when a front window must not be shown to the model: password manager, secret-ish title or address, or a blocked path.
 *  { app, windowTitle, path?, url? }; isBlockedPath(p) → true for BLOCK paths (a throwing checker counts as blocked). */
export function isPrivateFront({ app = '', windowTitle = '', path: file = '', url = '' } = {}, isBlockedPath = () => false) {
  const title = clean(windowTitle);
  // Judge an address by what is shown of it (host and path): a query string ("?token=…") is dropped from the prompt anyway.
  const where = String(url ?? '').replace(/[?#].*$/, '');
  const bad = (p) => { try { return !!isBlockedPath(p); } catch { return true; } };
  return PASSWORD_APPS.test(clean(app)) || SECRET_TITLE.test(title) || SECRET_TOKEN.test(title) || SECRET_TITLE.test(where) || SECRET_TOKEN.test(where)
    || (!!file && bad(String(file))) || pathTokens(title).some(bad) || (/^file:/i.test(where) && bad(decodeURIComponent(where.replace(/^file:\/\//i, '')).replace(/[?#].*$/, '')));
}

/** The project a window belongs to ({ app, windowTitle, path? } → name | null): git root of the open file, else the title. */
export function detectProject({ app = '', windowTitle = '', path: file = '' } = {}, { gitRoot = findGitRoot } = {}) {
  if (file) { const root = gitRoot(file); if (root) return path.basename(root) || null; }
  const a = String(app), segs = segments(windowTitle);
  if (/\b(code|vscodium|cursor|windsurf|zed)\b/i.test(a)) {
    const rest = segs.filter((s) => !APP_SUFFIX.test(s));
    return rest.length >= 2 ? rest.at(-1) : null; // "file — project"
  }
  if (/\bxcode\b/i.test(a)) { const rest = segs.filter((s) => !APP_SUFFIX.test(s)); return rest[0] || null; } // "Project — File.swift"
  if (categoryOf(a) === 'coding' && /terminal|iterm|ghostty|warp|kitty|alacritty|wezterm/i.test(a)) {
    for (const t of pathTokens(windowTitle)) {
      const g = gitRoot(path.join(t.replace(/^~/, process.env.HOME || '~'), 'x'));
      const name = path.basename(g || t.replace(/\/+$/, ''));
      if (name && name !== '~') return name;
    }
    if (segs.length >= 2 && SHELL.test(segs[1])) return segs[0]; // Terminal's default "folder — -zsh — 80×24"
  }
  return null;
}

/**
 * readFront: async () → { app, windowTitle, path? } | null. isSpeaking(): Jarvis is talking right now (events wait).
 * enabled(): the contextAwareness setting. Timers are injectable for tests. All errors are swallowed.
 */
export function createContext({
  readFront, now = Date.now, debounceMs = 1500, pollMs = 3000, minReadGapMs = 2000, isBlockedPath = () => false,
  isSpeaking = () => false, enabled = () => true, onChange = () => {}, onError = () => {}, gitRoot = findGitRoot,
  setTimer = setTimeout, clearTimer = clearTimeout, who = 'Inbal',
} = {}) {
  const gap = Math.max(pollMs, minReadGapMs);
  let current = { app: '', windowTitle: '', project: null, activity: 'other', since: now() };
  let running = false, pollTimer = null, debounceTimer = null, pending = false, lastEmitted = '', lastRead = -Infinity, fails = 0, reading = false;
  const keyOf = (c) => `${c.app}|${c.windowTitle}|${c.project}|${c.activity}`;
  const unref = (t) => { try { t?.unref?.(); } catch { /* fine */ } return t; };

  function classify(front) {
    const app = clean(front.app), title = clean(front.windowTitle), file = front.path ? String(front.path) : '';
    const blocked = isPrivateFront({ app, windowTitle: title, path: file }, isBlockedPath);
    if (blocked) return { app, windowTitle: '', project: null, activity: 'private' };
    return { app, windowTitle: title.slice(0, 200), project: detectProject({ app, windowTitle: title, path: file }, { gitRoot }), activity: categoryOf(app) };
  }

  function flush() {
    debounceTimer = null;
    if (!pending) return;
    if (isSpeaking()) { debounceTimer = unref(setTimer(flush, debounceMs)); return; } // wait until he has finished talking
    pending = false;
    const k = keyOf(current);
    if (k === lastEmitted) return;                                    // A → B → A: nothing changed after the dust settled
    lastEmitted = k;
    try { onChange({ type: 'context-changed', context: { ...current } }); } catch { /* a broken listener never breaks anything */ }
  }

  /** One read, at most one per gap (`force` ignores the gap and a read in flight). Returns once it is done: true when the front window was read. */
  async function poll({ force = false } = {}) {
    let read = false;
    if (!enabled() || (!force && (reading || now() - lastRead < minReadGapMs))) return false;
    reading = true; lastRead = now(); // (a forced read can overlap one in flight; the first to finish clears `reading`, which is harmless)
    try {
      const front = await readFront();
      fails = 0;
      read = true;
      if (!front?.app || /^(roamies|jarvis)$/i.test(clean(front.app))) return read; // talking to Jarvis doesn't change what he is working in
      const next = classify(front);
      if (keyOf(next) === keyOf(current)) return read;
      current = { ...next, since: now() };
      pending = true;
      if (debounceTimer) clearTimer(debounceTimer);
      debounceTimer = unref(setTimer(flush, debounceMs));
    } catch (e) {
      if (++fails === 1) { try { onError(e); } catch { /* report once, never loop */ } }
      if (fails >= MAX_FAILS) stop();
    } finally { reading = false; }
    return read;
  }

  function schedule() {
    if (!running) return;
    pollTimer = unref(setTimer(async () => { pollTimer = null; await poll(); if (enabled()) schedule(); else running = false; }, gap));
  }
  function start() {
    if (running || !enabled()) return;
    running = true; fails = 0;
    poll().finally(schedule);
  }
  function stop() {
    running = false;
    if (pollTimer) clearTimer(pollTimer);
    if (debounceTimer) clearTimer(debounceTimer);
    pollTimer = debounceTimer = null; pending = false;
  }

  const getContext = () => ({ ...current });
  const RELEVANT = /\b(this|here|my project|what i'?m (working|doing) on|working on|what am i)\b/i;
  /** One line for the live state, only when the message points at "this/here" or the workspace is coding; else "". */
  function summaryForPrompt(userText = '', workspaceId = '') {
    const c = current;
    if (!enabled() || !c.app || c.activity === 'private') return '';
    if (!RELEVANT.test(String(userText ?? '')) && workspaceId !== 'coding') return '';
    return `- Context: ${who} is ${c.activity === 'other' ? 'using' : `${c.activity} in`} ${c.app}${c.windowTitle ? ` — "${c.windowTitle.slice(0, 120)}"` : ''}${c.project ? `, project ${c.project}` : ''}. Use it only if it helps; ask if unsure.`;
  }

  return { start, stop, poll, getContext, summaryForPrompt };
}
