// His own Chrome, with his sign-ins, through Microsoft's "Playwright Extension" (github.com/microsoft/playwright/tree/main/packages/extension).
// Jarvis can only reach tabs of its own there. The extension's code (PLAYWRIGHT_MCP_EXTENSION_TOKEN) lets it connect without a question
// each time, and a client that connects with it starts on a new blank tab, never on the tab he is on.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const EXTENSION_ID = 'mmlmfjhmonkocbjadbfplnigmagldckm';
export const STORE_URL = `https://chromewebstore.google.com/detail/playwright-extension/${EXTENSION_ID}`;
export const TOKEN_NAME = 'chrome-extension-token';
export const SETUP_STEPS = '1. Press “Get the extension” on the “Your Chrome for Jarvis” row in Settings (or search the Chrome Web Store for “Playwright Extension”, by Microsoft). 2. Press “Add to Chrome”, then “Add extension”. 3. Click the puzzle icon at the top of Chrome, then “Playwright Extension”. 4. Copy the line PLAYWRIGHT_MCP_EXTENSION_TOKEN. 5. Press “I copied the code” on the same row.';
export const extensionInstalled = (profile, home = os.homedir()) => !!profile && existsSync(path.join(home, 'Library', 'Application Support', 'Google', 'Chrome', profile, 'Extensions', EXTENSION_ID));
/** What he copied → the code, or null. */
export function tokenFrom(text) {
  const t = String(text ?? '').trim().replace(/^(?:export\s+)?"?PLAYWRIGHT_MCP_EXTENSION_TOKEN"?\s*[=:]\s*/, '').replace(/^["']|["',]+$/g, '');
  return /^[A-Za-z0-9_+/=-]{20,200}$/.test(t) ? t : null;
}
export const EXTENSION_ARGS = (profile) => ['--extension', '--profile-dir-name', profile, '--background', '--session-name', 'Jarvis', '--session-color', 'purple'];

/** → { state(), config(), note(ok) }. config() is null until the extension is there and its code is saved. */
export function createMyChrome({ profile, token, home, load = () => null, save = async () => {} }) {
  const state = async () => { const dir = profile(); return { profile: dir, installed: extensionInstalled(dir, home), token: !!(await token().catch(() => null)), worked: load()?.worked === true }; };
  return {
    state,
    async config() { const dir = profile(); if (!extensionInstalled(dir, home)) return null; const t = await token().catch(() => null); return t ? { args: EXTENSION_ARGS(dir), env: { PLAYWRIGHT_MCP_EXTENSION_TOKEN: t } } : null; },
    note(worked) { if ((load()?.worked === true) !== worked) void save({ worked }); },
  };
}

const script = (lines, args = []) => new Promise((res) => execFile('osascript', [...lines.flatMap((l) => ['-e', l]), ...args], { timeout: 6000 }, (e, out) => res(e ? null : String(out).trim())));
/** The address of the tab he is looking at: '' when Chrome is not in front, null when macOS does not say. */
export const lookingAt = (run = script) => run(['if application "Google Chrome" is not running then return ""', 'if application "Google Chrome" is not frontmost then return ""', 'tell application "Google Chrome" to return URL of active tab of front window']);
/** Bring the tab with this address to the front, because he asked to see it. The address goes in as an argument, never as script. */
export const reveal = (url, run = script) => (!/^https?:/i.test(url) ? Promise.resolve(null) : run([
  'on run argv', 'if application "Google Chrome" is not running then return ""', 'tell application "Google Chrome"', 'repeat with w in windows', 'set i to 0', 'repeat with t in tabs of w', 'set i to i + 1',
  'if URL of t is (item 1 of argv) then', 'set active tab index of w to i', 'set index of w to 1', 'activate', 'return "ok"', 'end if', 'end repeat', 'end repeat', 'end tell', 'return ""', 'end run'], [url]));
