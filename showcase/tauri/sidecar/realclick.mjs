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
