// When a press made by page code is ignored, the real mouse takes over (chromedirect.mjs). Here: which sites need it
// straight away, whether a page reacted, and which presses are never made a second time.
import fs from 'node:fs';
import path from 'node:path';

export const KEEP_MS = 30 * 24 * 3600_000, MAX_SITES = 100;
// Known from the start. YouTube only for its ad controls: the rest of it takes script clicks.
// Researched 26 Dec 2026. Three kinds of page ignore presses made by page code:
// 1. Sites that check that a click came from a person (event.isTrusted). Publicly known: YouTube's ad controls.
// 2. Apps that draw on a canvas instead of normal page parts (Google moved Docs to canvas in 2021), so page code finds
//    no button to press: Google Docs, Sheets, Slides and Drawings, Figma, Canva, Miro, Excalidraw, tldraw, Photopea,
//    Google Maps and Google Earth, browser games.
// 3. On ANY site: whatever the browser allows only after a real press by a person ("user activation"): fullscreen,
//    copying to the clipboard, opening a sign-in or share window, picture in picture. See ACTIVATION below.
const KNOWN = [
  { site: 'youtube.com', only: /\bskip\b|\bads?\b|advert|דלג|פרסומת/i },
  { site: 'docs.google.com' }, { site: 'figma.com' }, { site: 'canva.com' }, { site: 'miro.com' },
  { site: 'excalidraw.com' }, { site: 'tldraw.com' }, { site: 'photopea.com' }, { site: 'earth.google.com' },
  { site: 'google.com', path: /^\/maps\b/ }, { site: 'google.co.il', path: /^\/maps\b/ },
];
/** Presses the browser only honours from a real person, on every site (MDN: features gated by user activation). */
export const ACTIVATION = /full ?screen|picture.in.picture|\bcopy\b|copy link|\bshare\b|sign in with|log ?in with|continue with (?:google|apple|microsoft|facebook)|open in (?:a )?new window|pop.?out|מסך מלא|העתק|שתף|המשך עם/i;
/** Presses that would do the thing twice if repeated, on top of the ones that ask first. */
export const NO_REPEAT = /add (?:to )?(?:cart|basket|bag)|download|print|send|like|vote|הוסף לסל|הוספה לסל|הורד|הורדה|הדפס|לייק|^\s*[+−-]\s*$/i;

/** The learned list: hostname → when a real click was last needed. file null: memory only. */
export function createClickList({ file = null, now = Date.now } = {}) {
  let mem = {};
  const read = () => {
    let s = mem; try { if (file) s = JSON.parse(fs.readFileSync(file, 'utf8')) ?? {}; } catch { /* none yet */ }
    return Object.fromEntries(Object.entries(s).filter(([, at]) => Number.isFinite(at) && now() - at < KEEP_MS));
  };
  return {
    needs(host, words = '', where = '/') {
      if (ACTIVATION.test(words)) return true;
      if (KNOWN.some((k) => (host === k.site || host.endsWith(`.${k.site}`)) && (!k.only || k.only.test(words)) && (!k.path || k.path.test(where)))) return true;
      return Object.hasOwn(read(), host);
    },
    record(host) {
      if (!/^[a-z0-9.-]+\.[a-z0-9-]+$/i.test(host) || /(?:^|\.)youtube\.com$/.test(host)) return; // YouTube stays ad controls only
      mem = Object.fromEntries(Object.entries({ ...read(), [host]: now() }).sort((a, b) => b[1] - a[1]).slice(0, MAX_SITES));
      if (!file) return;
      try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(`${file}.tmp`, JSON.stringify(mem), { mode: 0o600 }); fs.renameSync(`${file}.tmp`, file); } catch { /* kept in memory */ }
    },
    sites: () => Object.keys(read()),
  };
}

/** Two looks at the page (chromedirect's 'state'). Anything unsure counts as a reaction, so nothing is pressed twice. */
export function reacted(before, after, keys = ['u', 'f', 'x', 'fo', 'el', 'd', 'md', 'net']) {
  if (!before || !after) return true;
  if (keys.some((k) => before[k] !== after[k])) return true;
  return keys.includes('f') && (after.m !== 0 || after.s === 'loading'); // m: changes seen since the press (null: the watcher is gone)
}

// ---------- play / pause, checked (1 Jan: "paused the video for you" while it kept playing) ----------
// YouTube can ignore a press made through accessibility or page code, so a play/pause is said to have worked only when the page says so.
const PP_BUTTON = /^(play|pause)(?: video)?(?: \(k\))?$/i;
export const PLAY_PAUSE_LABEL = { paused: /^pause(?: video)?(?: \(k\))?$/i, playing: /^play(?: video)?(?: \(k\))?$/i, any: PP_BUTTON };
/** steps (waits aside) that are one play/pause press → { want: 'paused'|'playing'|null }, else null. label: a click by id's control name. */
export function mediaIntent(steps, words = '', label = null) {
  const real = (steps ?? []).filter((s) => s.do !== 'wait'); if (real.length !== 1) return null;
  const s = real[0], w = String(words ?? ''), said = /\b(?:pause|stop)\b/i.test(w) ? 'paused' : /\b(?:play|resume|unpause)\b/i.test(w) ? 'playing' : null;
  const named = s.do === 'click_text' ? s.text : s.do === 'click' ? label : null, m = PP_BUTTON.exec(String(named ?? '').trim());
  if (m) return { want: m[1].toLowerCase() === 'pause' ? 'paused' : 'playing' };
  if (s.do === 'key' && /^(?:k|space| |mediaplaypause|playpause)$/i.test(String(s.key ?? '')) && said && /\b(?:video|youtube|it|playback)\b/i.test(w)) return { want: said };
  return null;
}
/** read() → 'playing'|'paused'|'none' (nothing to check)|null (the page won't say). press() → the usual step's line.
 *  real() → true when the real mouse pressed the button. Nothing is ever pressed a second time unless the page shows the first did nothing. */
export async function playPause({ want = null, read, press, real, wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const ask = () => Promise.resolve().then(read).catch(() => null);
  const before = await ask();
  if (before === 'none') return `${await press()}\nPlay/pause not confirmed: I found no video on this page to check.`;
  if (want && before === want) return `The video is already ${want} (checked in the page). Nothing was pressed.`;
  if (before !== 'playing' && before !== 'paused') {
    // Page script is blocked: a real mouse click is what YouTube listens to.
    if (await Promise.resolve(real()).catch(() => false)) return 'I pressed the play/pause button with the real mouse. Not confirmed: the page would not let me check whether the video changed, so do not say it is paused or playing.';
    return `${await press()}\nPlay/pause not confirmed: the page would not let me check the video, so do not say it is paused or playing.`;
  }
  const changed = async () => { let v = null; for (let i = 0; i < 4; i++) { await wait(300); v = await ask(); if (v && v !== before) break; } return v; };
  const first = await press(); let after = await changed(), how = '';
  if (after === before && await Promise.resolve(real()).catch(() => false)) { after = await changed(); how = ' with a real mouse click (the first press did nothing)'; }
  if ((after === 'playing' || after === 'paused') && after !== before && (!want || after === want)) return `The video is now ${after}${how} (checked in the page).`;
  return after === before ? `Play/pause not confirmed: the video is still ${before}. Say it did not work.` : `${first}\nPlay/pause not confirmed: I could not read the video afterwards.`;
}
