// Which of his Chrome profiles a link opens in. Chrome keeps the list in "Local State": each profile's folder, the name he gave it and the
// Google account signed in to it. A link opened with `open -a "Google Chrome"` went to whichever Chrome macOS picked, and on 25 December that
// was the window Jarvis works in for websites, signed in to nothing ("a guest tab"). With --profile-directory it always lands in his own Chrome,
// in the profile he chose (or the one he used last).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const chromeStatePath = (home = os.homedir()) => path.join(home, 'Library', 'Application Support', 'Google', 'Chrome', 'Local State');

/** → [{ dir, name, email }] and the folder he used last, or an empty list when Chrome is not there. */
export function chromeProfiles(file = chromeStatePath()) {
  let j; try { j = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return { list: [], last: null }; }
  const cache = j?.profile?.info_cache ?? {};
  const list = Object.entries(cache).map(([dir, v]) => ({ dir, name: String(v?.name ?? dir), email: String(v?.user_name ?? '') })).filter((p) => /^(Default|Profile \d+)$/.test(p.dir));
  const last = typeof j?.profile?.last_used === 'string' && list.some((p) => p.dir === j.profile.last_used) ? j.profile.last_used : list[0]?.dir ?? null;
  return { list, last };
}

/** The profile one of his words means: "inbo5252", "my work account", "Profile 2", the email itself. → a profile, or null. */
export function findProfile(list, words) {
  const w = String(words ?? '').toLowerCase().replace(/[^a-z0-9@.+ _-]/g, ' ').replace(/\s+/g, ' ').trim(); if (!w) return null;
  const by = (f) => list.filter(f);
  for (const hit of [by((p) => p.email.toLowerCase() === w || p.dir.toLowerCase() === w || p.name.toLowerCase() === w), by((p) => p.email && (p.email.toLowerCase().split('@')[0] === w || w.includes(p.email.toLowerCase()))), by((p) => w.split(' ').some((x) => x.length > 2 && (p.name.toLowerCase().includes(x) || p.email.toLowerCase().includes(x))))]) if (hit.length === 1) return hit[0];
  return null;
}

/** The folder a link should open in: the one he chose, if Chrome still has it, else the one he used last. */
export function profileFor(chosen, file = chromeStatePath()) {
  const { list, last } = chromeProfiles(file); if (!list.length) return null;
  return list.some((p) => p.dir === chosen) ? chosen : last;
}

/** macOS `open` arguments that put a link in his own Chrome, in that profile. */
export const chromeOpenArgs = (url, dir) => ['-a', 'Google Chrome', '--args', `--profile-directory=${dir}`, url];
