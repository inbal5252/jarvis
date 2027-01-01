// An app by its bundle on disk, for when macOS can't find it by name. On 30 Dec, after a second copy of Chrome was
// removed, `open -a "Google Chrome"` answered "Unable to find application" for every request (the address of a Google
// Doc too) while Chrome itself was still in /Applications, so Jarvis said "there is no app called Chrome" and opened
// Safari instead. "Chrome" is also how he says Google Chrome.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DIRS = (home) => ['/Applications', '/Applications/Utilities', '/System/Applications', '/System/Applications/Utilities', path.join(home, 'Applications')];
const norm = (s) => String(s ?? '').toLowerCase().replace(/\.app$/, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** → the absolute path of the .app for this name ("Chrome", "google chrome", "Pages"), or null. An exact name wins;
 *  then "Google <name>" and the like; a numbered copy ("Google Chrome 2") only when nothing else is there. */
export function appBundle(name, { home = os.homedir(), readdir = (d) => fs.readdirSync(d) } = {}) {
  const want = norm(name);
  if (!want || want.length > 60) return null;
  const all = [];
  for (const d of DIRS(home)) { let names = []; try { names = readdir(d); } catch { continue; } for (const n of names) if (/\.app$/i.test(n)) all.push({ dir: d, file: n, key: norm(n) }); }
  const pick = (f) => all.find(f);
  const hit = pick((a) => a.key === want)
    ?? pick((a) => a.key === `google ${want}` || a.key === `microsoft ${want}` || a.key === `apple ${want}` || a.key.replace(/^(?:google|microsoft|apple) /, '') === want)
    ?? pick((a) => new RegExp(`^(?:google |microsoft )?${want.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\d+$`).test(a.key));
  return hit ? path.join(hit.dir, hit.file) : null;
}
/** "New document", "a blank doc", "new file": words for a new document in an app, not an app's name. */
export const NEW_DOC = /^(?:a |an )?(?:new|blank|empty)(?: (?:blank|empty))? (?:document|doc|file|page|note|spreadsheet|sheet|presentation|deck|project)s?$/i;
// 1 Jan: after that removal `tell application "Google Chrome"` also failed ("Can’t get application (-1728)"), so apps are addressed by bundle id.
const IDS = { 'google chrome': 'com.google.Chrome', chrome: 'com.google.Chrome', safari: 'com.apple.Safari' };
/** → the bundle id for this name (known ones, else read from the app on disk), or null. read(plist path without .plist) → the id. */
export async function appId(name, { read, ...deps } = {}) {
  const known = IDS[norm(name)]; if (known) return known;
  const at = appBundle(name, deps); if (!at || !read) return null;
  const id = String(await Promise.resolve(read(path.join(at, 'Contents', 'Info'))).catch(() => '') ?? '').trim();
  return /^[A-Za-z0-9.-]+$/.test(id) ? id : null;
}
// 1 Jan: "paste it into Claude" went to claude.ai while the Claude app was installed. A plain app name means the app.
const HOMES = [['Claude', 'claude.ai'], ['ChatGPT', 'chatgpt.com'], ['Notion', 'notion.so'], ['WhatsApp', 'web.whatsapp.com'], ['Canva', 'canva.com']];
/** A link to a service's front page, when the user's own words named the service and not its website → the installed app's name, else null. */
export function appInstead(url, words, deps) {
  const m = /^https?:\/\/(?:www\.)?([a-z0-9.-]+)(?:\/(?:new)?)?$/i.exec(String(url ?? '').trim()), w = String(words ?? '');
  const hit = m && HOMES.find(([, host]) => host === m[1].toLowerCase());
  if (!hit || !new RegExp(`\\b${hit[0]}\\b(?!\\.)`, 'i').test(w) || /\b(?:web ?site|web|browser|chrome|safari|tab|link|url|online)\b|\.(?:ai|com|so)\b/i.test(w)) return null;
  return appBundle(hit[0], deps) ? hit[0] : null;
}
