// Models that just failed (full, silent, down) are left alone for a while (sidekick.mjs finishSkip, slowLane). That memory
// lived only in the running app, so every restart (each rebuild) forgot it: on 30 Dec the first job after a rebuild waited
// on the silent NVIDIA queue, then on a full Gemini Flash Lite, ~15 s before any work, and was paused at 33 s. These maps
// keep their entries (model name -> when it failed) in a small file, and drop ones older than maxMs when read back.
import fs from 'node:fs';
import path from 'node:path';

export function restMemory(file, maxMs, { now = Date.now, read = fs.readFileSync, write = fs.writeFileSync } = {}) {
  const m = new Map();
  try {
    const saved = JSON.parse(read(file, 'utf8'));
    for (const [k, t] of Object.entries(saved ?? {})) if (typeof t === 'number' && now() - t < maxMs) m.set(k, t);
  } catch { /* no file yet, or unreadable: start empty */ }
  const save = () => { try { fs.mkdirSync(path.dirname(file), { recursive: true }); write(file, JSON.stringify(Object.fromEntries(m))); } catch { /* best effort */ } };
  const set = m.set.bind(m), del = m.delete.bind(m), clear = m.clear.bind(m);
  m.set = (k, v) => { set(k, v); save(); return m; };
  m.delete = (k) => { const r = del(k); if (r) save(); return r; };
  m.clear = () => { clear(); save(); };
  return m;
}
