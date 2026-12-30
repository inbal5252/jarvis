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
