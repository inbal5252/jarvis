// "Close all the apps that aren't in my Dock": which apps are open and which are kept in the Dock is read from macOS itself, so nothing has to be looked
// at or clicked. Apps are asked to quit the normal way: one with unsaved work shows its own save question and stays open. Nothing is ever forced.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { tidy } from './phrases.mjs';

const LIST = `ObjC.import('AppKit');
function run() {
  const l = $.NSWorkspace.sharedWorkspace.runningApplications, apps = [];
  for (let i = 0; i < l.count; i++) { const a = l.objectAtIndex(i); if (Number(a.activationPolicy) !== 0) continue; apps.push({ name: ObjC.unwrap(a.localizedName) || '', id: ObjC.unwrap(a.bundleIdentifier) || '', pid: Number(a.processIdentifier) }); }
  const d = $.NSUserDefaults.alloc.initWithSuiteName('com.apple.dock'), p = ObjC.deepUnwrap(d.arrayForKey('persistent-apps')) || [];
  return JSON.stringify({ apps: apps, dock: p.map(function (x) { const t = x['tile-data'] || {}; return { id: t['bundle-identifier'] || '', name: t['file-label'] || '' }; }) });
}`;
const QUIT = `ObjC.import('AppKit');
function run(argv) { argv.forEach(function (p) { const a = $.NSRunningApplication.runningApplicationWithProcessIdentifier(Number(p)); if (a && !a.isNil()) a.terminate; }); return 'ok'; }`;
const jxa = (script, args = []) => new Promise((res, rej) => execFile('/usr/bin/osascript', ['-l', 'JavaScript', '-e', script, ...args], { timeout: 10_000 }, (e, out, err) => (e ? rej(new Error(String(err || e.message).slice(0, 160))) : res(String(out).trim()))));
/** This program's own process and what started it. */
export const parents = () => new Promise((res) => execFile('/bin/ps', ['-axo', 'pid=,ppid='], { timeout: 5000 }, (e, out) => { const up = new Map(String(out ?? '').trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number))), mine = new Set(); for (let p = process.pid, i = 0; p > 1 && i < 30; p = up.get(p), i++) mine.add(p); res(mine); }));

const KEEP = /^(?:com\.apple\.finder|io\.tailscale\..*|.*roamies.*|.*jarvis.*)$/i; // Finder is always there; without Tailscale his phone loses this Mac
const APPS = '(?:apps?|applications?|programs?|everything|every ?thing|windows)', DOCK = '(?:dock|doc|docks|dark|duck)';
const split = (s) => s.replace(/^(?:the |my )/i, '').split(/\s*,\s*(?:and )?|\s+and\s+/i).map((x) => x.replace(/^(?:the |my )/i, '').trim()).filter(Boolean).slice(0, 12);
/** → { keep: 'dock' } | { keep: [names] } or null. "doc" is how the microphone writes Dock. */
export function parseCloseApps(said) {
  const t = tidy(said).toLowerCase().replace(/[‘’]/g, "'"); if (t.length > 160 || !/^(?:close|quit|exit|shut(?: down)?|kill)\b/.test(t)) return null; let m;
  const head = `^(?:close|quit|exit|shut(?: down)?|kill) (?:down )?(?:all |every )?(?:of )?(?:the |my )?(?:other )?(?:open |running )?${APPS}(?: open)?`;
  if (new RegExp(`${head} (?:(?:that|which)(?:'s| is| are|'re)?(?: not|n't)?|(?:not|except|but|besides|apart from|other than)|(?:aren't|isn't))\\b.*\\b(?:in|on|to) (?:my |the )?${DOCK}$`).test(t)) return /\b(?:not|n't|aren't|isn't|except|but|besides|apart|other than)\b|n't\b/.test(t) ? { keep: 'dock' } : { ask: 'dock' }; // "that are in my Dock": nearly always a misheard "aren't", and the opposite of what he wants
  if (new RegExp(`${head} (?:that |which )?(?:(?:are|is|sit|live) )?(?:saved |kept |pinned )?(?:in|on|from|at) (?:my |the )?${DOCK}$`).test(t) || new RegExp(`^(?:close|quit|exit|shut(?: down)?|kill) (?:all |every )(?:of )?(?:the |my )?${DOCK} ${APPS}$`).test(t)) return { ask: 'dock' };
  if ((m = new RegExp(`${head} (?:except|but|besides|apart from|other than)(?: for)? (.+)$`).exec(t))) return { keep: split(m[1]) };
  return new RegExp(`${head}$`).test(t) && /\b(?:all|every|everything)\b/.test(t) && !/windows/.test(t) ? { keep: [] } : null;
}
/** His answer to "which apps?" → { keep: 'dock' } the ones not in the Dock go | { keep: 'others' } the ones in the Dock go | { keep: [] } all | null */
export function whichApps(said) {
  const t = tidy(said).toLowerCase().replace(/[‘’]/g, "'"); if (t.length > 90) return null;
  if (/^(?:all|everything|every one|every ?one of them|all of them|both)\b/.test(t) && !/\b(?:dock|other)/.test(t)) return { keep: [] };
  if (/\b(?:not|n't|aren't|isn't|outside|except|other|others|rest)\b|n't\b/.test(t)) return { keep: 'dock' };
  return new RegExp(`\\b(?:in|on|from|of) (?:my |the )?${DOCK}\\b|\\b${DOCK} (?:apps?|ones?)\\b|^(?:the )?first\\b`).test(t) ? { keep: 'others' } : null;
}
export const WHICH = 'Which ones: the apps you keep in your Dock, or all the others?';
const key = (s) => String(s ?? '').toLowerCase().replace(/\.app$/, '').replace(/[^\p{L}\p{N}]/gu, '');
/** Which of the open apps go. list: { apps, dock }; own: this program's own process and what started it. */
export function choose({ apps, dock }, keep, own = new Set()) {
  const names = Array.isArray(keep) ? keep.map(key).filter(Boolean) : null, inDock = (a) => dock.some((d) => (d.id && d.id === a.id) || (!d.id && key(d.name) === key(a.name)));
  const go = [], stay = []; for (const a of apps) { if (KEEP.test(a.id) || own.has(a.pid)) { if (own.has(a.pid) || /tailscale/i.test(a.id)) stay.push(a.name); continue; } if (names ? names.some((n) => key(a.name) === n || key(a.name).includes(n)) : inDock(a) === (keep !== 'others')) continue; go.push(a); } return { go, stay };
}
export const openApps = async () => JSON.parse(await jxa(LIST));
// The original Roamies app, on its disk image or in Applications. It uses the same settings and the same talk keys: opened by mistake it swapped his live voice for a text
// model and saved that (17, 18, 19 and 23 December in his log), and two of them answer.
const OLD = ['/Volumes/Roamies/Roamies.app', '/Applications/Roamies.app'];
const ps = () => new Promise((res) => execFile('/bin/ps', ['-axo', 'pid=,comm='], { timeout: 5000 }, (_e, out) => res(String(out ?? ''))));
/** → { pids: running right now, at: where it is on this Mac, or null } */
export async function oldRoamies({ list = ps, own = parents, there = existsSync } = {}) {
  const mine = await own(), pids = (await list()).split('\n').map((l) => /^\s*(\d+)\s+(.*)$/.exec(l)).filter((m) => m && /\/Roamies\.app\/Contents\/MacOS\//.test(m[2])).map((m) => Number(m[1])).filter((p) => !mine.has(p));
  return { pids, at: OLD.find((p) => there(p)) ?? null };
}
/** Quits it the normal way, and ejects its disk when it runs from one. Never touches Applications. */
export async function dropOldRoamies({ look = oldRoamies, kill = (p) => process.kill(p, 'SIGTERM'), eject = () => new Promise((res) => execFile('/usr/bin/hdiutil', ['detach', '/Volumes/Roamies'], { timeout: 15_000 }, (e) => res(!e))), sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let o = await look(); for (const p of o.pids) { try { kill(p); } catch { /* it is gone */ } } for (let i = 0; i < 10 && o.pids.length; i++) { await sleep(300); o = await look(); }
  if (o.pids.length) return 'It did not quit. Click its icon in the menu bar and choose Quit.'; if (o.at?.startsWith('/Volumes/')) return (await eject()) ? 'The old app is closed and its disk is gone.' : 'It is closed. Eject the disk called Roamies in the Finder.';
  return o.at ? 'It is closed. To be sure, move Roamies from Applications to the Trash.' : 'It is closed.';
}
// How long an app gets: he hears the answer as soon as everything is closed, or when nothing has closed for a moment (it asks to save something), never after ages.
const LOOK_MS = 250, STILL_MS = 1800, MOST_MS = 5000;
export async function closeApps({ keep }, { list = openApps, quit = (pids) => jxa(QUIT, pids.map(String)), own = parents, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), log = () => {}, now = Date.now, start = () => {} } = {}) {
  const at = now(), [l, mine] = await Promise.all([list().catch(() => null), own()]); if (!l) return 'I could not see which apps are open just now. I closed nothing.';
  if ((keep === 'dock' || keep === 'others') && !l.dock?.length) return 'I could not read what is in your Dock, so I closed nothing.'; // never "nothing is in it, so everything goes"
  const { go, stay } = choose(l, keep, mine); if (!go.length) return keep === 'dock' ? 'Every open app is in your Dock already. There was nothing to close.' : 'There was nothing to close.';
  start(`Closing ${go.length === 1 ? go[0].name : `${go.length} apps`}`); await quit(go.map((a) => a.pid)); let left = go;
  for (let t0 = now(), moved = t0, i = 0; i < 40 && left.length && now() - moved < STILL_MS && now() - t0 < MOST_MS; i++) {
    await sleep(LOOK_MS); const l2 = await list().catch(() => null); if (!l2) continue; const still = go.filter((a) => l2.apps.some((b) => b.pid === a.pid));
    if (still.length < left.length) { moved = now(); if (still.length) start(`Closing ${still.length === 1 ? still[0].name : `${still.length} apps`}`); } left = still;
  }
  const gone = go.filter((a) => !left.includes(a)), names = (x) => x.length > 6 ? `${x.slice(0, 5).map((a) => a.name).join(', ')} and ${x.length - 5} more` : x.map((a) => a.name).join(', '); log('close_apps', { keep: Array.isArray(keep) ? keep.length : keep, closed: gone.length, left: left.length, ms: now() - at });
  return [gone.length ? `I closed ${gone.length} app${gone.length === 1 ? '' : 's'}: ${names(gone)}.` : 'None of them closed.', left.length ? `Still open: ${names(left)}. ${left.length === 1 ? 'It is' : 'They are'} probably asking you to save something.` : '', stay.length ? `I left ${stay.join(' and ')} open, because I need ${stay.length === 1 ? 'it' : 'them'} to run.` : ''].filter(Boolean).join(' ');
}
