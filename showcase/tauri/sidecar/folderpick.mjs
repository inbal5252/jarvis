// Finds the folder a spoken name means for index_folder ("Notes", "documents", "~/Projects"): a bare name is looked up in the
// home folder and its direct children, a missing folder gets an honest answer with the real ones listed, and a folder macOS
// blocks says how to allow it. Only looks (stat and a directory listing); the confinement rules stay in tools.mjs and
// knowledge.mjs. The fs calls are a seam so tests use a fake.
import fs from 'node:fs';
import path from 'node:path';

const realFs = {
  isDir: (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } },
  list: (p) => fs.readdirSync(p),
};
const MAX_LISTED = 8;

/** → { path } to index, or { message } to tell him instead. `expand` turns ~ and relative paths into absolute ones. */
export function resolveFolder(input, { home, expand = path.resolve, fs: f = realFs } = {}) {
  const name = String(input ?? '').trim();
  const bare = !!name && !/[\\/]/.test(name) && !name.startsWith('~');
  let found = null;
  if (bare) {
    const direct = path.join(home, name);
    if (f.isDir(direct)) found = direct;
    else {
      let kids = [];
      try { kids = f.list(home); } catch { /* the home folder can't be listed: nothing to match */ }
      const hit = kids.find((k) => k.toLowerCase() === name.toLowerCase() && !k.startsWith('.') && f.isDir(path.join(home, k)));
      if (hit) found = path.join(home, hit);
    }
  } else {
    const abs = expand(name);
    if (abs !== home && !abs.startsWith(home + path.sep)) return { path: abs }; // outside home: the tool's own check answers it
    if (f.isDir(abs)) found = abs;
  }
  if (found) {
    try { f.list(found); } catch (e) {
      if (e?.code === 'EPERM' || e?.code === 'EACCES') return { message: `macOS blocked access to the ${path.basename(found)} folder. You can allow it under System Settings, Privacy & Security, Files and Folders (or Full Disk Access), then ask me again.` };
    }
    return { path: found };
  }
  let real = [];
  try { real = f.list(home).filter((k) => !k.startsWith('.') && f.isDir(path.join(home, k))).sort((a, b) => a.localeCompare(b)).slice(0, MAX_LISTED); } catch { /* no list */ }
  const example = real.includes('Documents') ? 'Documents' : real[0] ?? 'Documents';
  const where = bare ? ' in your home folder' : '';
  return { message: `There is no folder called ${name}${where}.${/^notes?$/i.test(name) ? " The Notes app keeps its notes inside the app, so I can't index it." : ''} Tell me a folder (for example ${example}) and I'll index that.${real.length ? ` Folders in your home folder: ${real.join(', ')}.` : ''}` };
}
