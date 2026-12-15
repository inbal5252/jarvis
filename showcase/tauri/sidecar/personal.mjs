// Inbal's own details, kept in a file only he owns (default ~/Developer/jarvis-personal.json, or $JARVIS_PERSONAL), never in
// the source: { "instinct": { "address": "+..." }, "facts": ["Inbal ...", ...] }. Read at startup and seeded once:
// Instinct's number is saved if none is set, and each fact goes into memory unless it is already there. Running it again adds
// nothing. A missing or broken file means nothing happens; the contents (numbers especially) are never logged.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { normalizeAddress } from './instinct.mjs';
import { SAFE, checkFact } from './safety.mjs';

const MAX_FACTS = 10;
export const personalPath = (env = process.env, home = os.homedir()) => env.JARVIS_PERSONAL || path.join(home, 'Developer', 'jarvis-personal.json');
const tidy = (t) => String(t).trim().replace(/\s+/g, ' ').slice(0, 240);

/** { instinct?: { address }, facts?: string[] } from the file, or null when it is missing, not the owner's own (see below), unreadable or has nothing usable. Never throws. */
export function loadPersonal({ file = personalPath(), readFile = (f) => fs.readFileSync(f, 'utf8'), lstat = fs.lstatSync, uid = process.getuid?.(), log = () => {} } = {}) {
  // Seeding skips the Allow prompt, so the file must be the owner's own: a regular file (no link), owned by this user, mode exactly 0600.
  // A file Jarvis's own write tool made (0644) fails this, so text from a page or reply can't redirect Instinct through it.
  try {
    const st = lstat(file);
    if (uid !== undefined && (!st.isFile() || st.uid !== uid || (st.mode & 0o777) !== 0o600)) { log('personal_seed_skipped', { reason: 'file permissions' }); return null; }
    if (uid === undefined && !st.isFile()) return null;
  } catch { return null; }
  let j;
  try { j = JSON.parse(String(readFile(file))); } catch { return null; }
  if (!j || typeof j !== 'object' || Array.isArray(j)) return null;
  const out = {};
  if (typeof j.instinct?.address === 'string') out.instinct = { address: j.instinct.address };
  if (Array.isArray(j.facts)) { const facts = j.facts.filter((f) => typeof f === 'string' && f.trim()); if (facts.length) out.facts = facts; }
  return out.instinct || out.facts ? out : null;
}

/** Saves Instinct's number (when none is set and this one is valid) and the facts not already known. Idempotent.
 *  → { instinct: boolean (saved now), facts: number (added now) }. `addFact(text)` → { id, text }; `knowledge.remember(item)` as remember_fact does. */
export async function seedPersonal(p, { instinct, addFact, listFacts, knowledge, workspaceId = 'everyday', log = () => {} } = {}) {
  const done = { instinct: false, facts: 0 };
  if (!p) return done;
  if (p.instinct?.address && instinct && !instinct.status().configured && normalizeAddress(p.instinct.address)) {
    done.instinct = instinct.configure({ address: p.instinct.address, channel: 'imessage' }).ok === true;
  }
  const have = new Set(listFacts().map((f) => tidy(f.text)));
  for (const raw of (p.facts ?? []).slice(0, MAX_FACTS)) {
    const text = tidy(raw);
    if (have.has(text) || checkFact(text).level !== SAFE) continue;
    const f = await addFact(text);
    have.add(text); done.facts++;
    await knowledge?.remember({ id: f.id, text: f.text, source: 'fact' }, { workspaceId }).catch(() => {});
  }
  if (done.instinct || done.facts) log('personal_seeded', done);
  return done;
}
