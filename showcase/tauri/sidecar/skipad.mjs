// "Skip the ad": fixed code, no model. In his own Chrome through AppleScript (the front YouTube tab), otherwise in Jarvis's own window (webpages.mjs).
import { JS_OFF } from './osaserver.mjs';
import { jsHint } from './seenclick.mjs';
export const SKIP_WORDS = /^(?:(?:hey )?jarvis[,.!]? )?(?:please |can you |could you )?skip (?:the |this |that )?(?:ad|ads|advert|advertisement|commercial)(?:,? (?:when|once|as soon as|if) (?:it|you can|possible|it[’\']?s (?:possible|there)|the (?:option|button|skip(?: ad)? button))(?: (?:appears?|shows?(?: up)?|comes?(?: up)?|pops? up|is (?:there|available)|can))?)?(?: (?:please|for me|now))?[.!?]*$|^(?:תדלג|דלג)(?: על)? ה?פרסומת[.!?]*$/i;
/** Runs in the page: presses Skip if it is there, else says what it sees. */
export const SKIP_JS = `() => { const seen = (x) => x.offsetParent !== null, b = [...document.querySelectorAll('.ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern, button[id^="skip-button"]')].find(seen); if (b) { b.click(); return 'skipped'; } const p = document.querySelector('#movie_player'); if (!p) return 'none'; if (!p.classList.contains('ad-showing') && !p.classList.contains('ad-interrupting')) return 'video'; return document.querySelector('.ytp-skip-ad, .ytp-ad-skip-button-slot, .ytp-ad-preview-container, .ytp-preview-ad') ? 'soon' : 'ad'; }`;
export const APPLE_EVENTS_HELP = 'Chrome does not let me press it yet. In Chrome, click View in the menu at the top of the screen, then Developer, then Allow JavaScript from Apple Events. Then ask me again.';
// YouTube ignores a press made by page code, so in his Chrome the button is pressed with the real mouse (the native helper), which needs its spot on the screen.
// Screen points = CSS pixels × page zoom. Zoom is outer/inner width; with a side panel open that ratio is off, so devicePixelRatio is used (2 on a Retina screen).
export const SKIP_AT_JS = `() => { const seen = (x) => x.offsetParent !== null, b = [...document.querySelectorAll('.ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern, button[id^="skip-button"]')].find(seen); if (!b) return (${SKIP_JS})(); const r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, on = document.elementFromPoint(x, y); if (!on || !(b === on || b.contains(on))) return 'soon'; const steps = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2], step = (v) => steps.find((s) => Math.abs(v - s) <= s * 0.02); const z = step(window.outerWidth / window.innerWidth) || step(window.devicePixelRatio / 2) || step(window.devicePixelRatio) || 1; return JSON.stringify({ x: Math.round(window.screenX + x * z), y: Math.round(window.screenY + window.outerHeight - window.innerHeight * z + y * z) }); }`;
/** 'stuck' while the ad still shows its Skip button, else 'done'. */
export const SKIP_STATE_JS = `() => { const p = document.querySelector('#movie_player'), b = [...document.querySelectorAll('.ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern, button[id^="skip-button"]')].find((x) => x.offsetParent !== null); return p && b && (p.classList.contains('ad-showing') || p.classList.contains('ad-interrupting')) ? 'stuck' : 'done'; }`;
/** The native helper's real mouse at a screen spot in Chrome. Hovering first borrows the cursor; the helper puts it, and the app in front, back afterwards. */
export const handsClicker = (hands) => async (x, y, signal) => {
  const r = await hands(signal, 'act', JSON.stringify({ app: 'Google Chrome', steps: [{ do: 'hover', x, y, global: true }, { do: 'click_at', x, y, global: true }] }));
  if (r?.ok === false) throw new Error(String(r.error ?? 'the click did not happen'));
};
const STUCK = 'I pressed Skip, but YouTube did not react. Please press it yourself.';
/** evalPage() → 'skipped' | 'done' | 'stuck' | 'soon' | 'ad' | 'video' | 'none'. → the line for him, or null when there is no YouTube player to look at. */
export async function skipLoop(evalPage, { most = 15_000, every = 500, wait = (ms) => new Promise((r) => setTimeout(r, ms)), signal } = {}) {
  let last = '', plain = 0;
  const end = Date.now() + most; // 1 Jan: slow page reads count too, so the wait never runs far past `most`
  for (let t = 0; t <= most && Date.now() <= end && !signal?.aborted; t += every) {
    const v = await evalPage();
    if (v === 'done') return 'Skipped the ad.';
    if (v === 'stuck') return STUCK;
    if (v === 'skipped') { await wait(800); return (await evalPage()) === 'skipped' ? STUCK : 'Skipped the ad.'; }
    if (v === 'none' || v === 'notyoutube') return null;
    plain = v === 'video' ? plain + 1 : 0; if (plain >= 2) return 'There’s no ad playing right now.';
    last = v; if (t + every <= most) await wait(every);
  }
  return last === 'soon' ? 'There’s no skip button yet.' : last === 'video' ? 'There’s no ad playing right now.' : 'This ad can’t be skipped.';
}
// The front window's tab if it is YouTube, else the first window showing YouTube. Never starts Chrome.
export const SKIP_SCRIPT = ['on run argv', 'if application id "com.google.Chrome" is not running then return "notyoutube"', 'tell application id "com.google.Chrome"', 'repeat with w in windows', 'set t to active tab of w', 'if URL of t starts with "https://www.youtube.com/" or URL of t starts with "https://m.youtube.com/" or URL of t starts with "https://music.youtube.com/" or URL of t starts with "https://youtube.com/" then return (execute t javascript (item 1 of argv))', 'end repeat', 'end tell', 'return "notyoutube"', 'end run'];
// The same search, and a window with a Skip button is moved to the front of Chrome's windows, so the real click lands on it.
export const SKIP_AT_SCRIPT = ['on run argv', 'if application id "com.google.Chrome" is not running then return "notyoutube"', 'tell application id "com.google.Chrome"', 'repeat with w in windows', 'set t to active tab of w', 'if URL of t starts with "https://www.youtube.com/" or URL of t starts with "https://m.youtube.com/" or URL of t starts with "https://music.youtube.com/" or URL of t starts with "https://youtube.com/" then', 'set r to (execute t javascript (item 1 of argv))', 'if r starts with "{" then set index of w to 1', 'return r', 'end if', 'end repeat', 'end tell', 'return "notyoutube"', 'end run'];
// No page JavaScript: the YouTube window is brought to the front (AppleScript alone) and its Skip button is found on screen.
export const SKIP_TAB_SCRIPT = ['on run argv', 'if application id "com.google.Chrome" is not running then return "notyoutube"', 'tell application id "com.google.Chrome"', 'repeat with w in windows', 'set u to URL of active tab of w', 'if u starts with "https://www.youtube.com/" or u starts with "https://m.youtube.com/" or u starts with "https://music.youtube.com/" or u starts with "https://youtube.com/" then', 'set index of w to 1', 'return u', 'end if', 'end repeat', 'end tell', 'return "notyoutube"', 'end run'];
const SKIP_BUTTON = /^\W*(?:skip(?: ads?)?(?:[\s\W]+[Il1DN|>]{1,3})?|דלג(?: על)?(?: ה?(?:מודעה|מודעות|פרסומת))?)\W*$/i;
/** → the line for him, or null when no YouTube tab is in front of a window. One press, never a second. */
export async function skipSeen({ run, seen, signal, most = 15_000, every = 500, wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const tab = String(await run([...SKIP_TAB_SCRIPT.flatMap((l) => ['-e', l]), '--', 'x'])).trim();
  if (!tab.startsWith('https://')) return null;
  const look = async () => { for (const words of ['Skip', 'דלג']) { const hit = (await seen.find(words, { signal, scroll: false })).find((h) => SKIP_BUTTON.test(h.text)); if (hit) return hit; } return null; };
  const end = Date.now() + most;
  for (let t = 0; t <= most && Date.now() <= end && !signal?.aborted; t += every) {
    const hit = await look();
    if (hit && !signal?.aborted) {
      try { await seen.click(hit, signal); } catch { return 'I could not use the real mouse just now, so please press Skip yourself.'; }
      await wait(1200);
      return ((await look()) ? STUCK : 'Skipped the ad.') + jsHint();
    }
    if (t + every <= most) await wait(every);
  }
  return `I don’t see a Skip button yet.${jsHint()}`;
}
/** run(args) → osascript's output (throws with its error). own() → Jarvis's own window's line, or null. */
export async function skipAdNow({ run, realClick = null, seen = null, own = async () => null, automationHelp = '', ...opts }) {
  const evalIn = async (script, js) => String(await run([...script.flatMap((l) => ['-e', l]), '--', `(${js})()`])).trim() || 'none';
  const wait = opts.wait ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const pressReal = async () => {
    const v = await evalIn(SKIP_AT_SCRIPT, SKIP_AT_JS); if (!v.startsWith('{')) return v;
    const { x, y } = JSON.parse(v);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return 'soon';
    if (opts.signal?.aborted) return 'soon';
    try { await realClick(x, y, opts.signal); } catch {
      if (opts.signal?.aborted) return 'soon';
      await evalIn(SKIP_SCRIPT, SKIP_JS); // no real mouse just now (he is using it, or no permission): the press from inside the page
    }
    await wait(800); return (await evalIn(SKIP_SCRIPT, SKIP_STATE_JS)) === 'stuck' ? 'stuck' : 'done';
  };
  const evalChrome = realClick ? pressReal : () => evalIn(SKIP_SCRIPT, SKIP_JS);
  let line = null, trouble = null;
  opts = { ...opts, most: Math.max(opts.most ?? 0, 15_000) }; // 1 Jan: Skip only appears after some seconds; a 6 s wait ended before it did
  const bySight = () => skipSeen({ run, seen, signal: opts.signal, most: opts.most, every: opts.every, wait });
  try {
    line = await skipLoop(evalChrome, opts);
    // 1 Jan: YouTube ignored the press (script click, or a real click at a computed spot): find the button on screen and press it for real.
    if (line === STUCK && seen && !opts.signal?.aborted) {
      const again = await bySight().catch(() => null);
      if (again?.startsWith('Skipped')) line = again;
    }
  } catch (e) {
    const m = String(e?.message ?? e);
    if (seen && JS_OFF.test(m)) { try { line = await bySight(); } catch { /* the usual help below */ } }
    if (!line) trouble = JS_OFF.test(m) ? APPLE_EVENTS_HELP : /-1743|not (?:authori[sz]ed|allowed)/i.test(m) ? `I am not allowed to control Chrome yet. Turn it on: ${automationHelp}.` : 'I could not reach Chrome just now.';
  }
  if (line && !/no ad playing/.test(line)) return line;
  return (await own().catch(() => null)) ?? line ?? trouble ?? 'I don’t see a YouTube video open in Chrome.';
}
