// Hand mode on the whole Mac: what his hand in the air may do outside Jarvis's own screens. The page (panel/hand.js) sends short orders; this file
// checks each one against a fixed list and passes it to the helper that moves the real mouse (src-tauri/pointer). No model can reach it.
import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const pointerHelper = (hands = process.env.ROAMIES_HANDS) => { if (!hands) return null; const p = path.join(path.dirname(hands), 'roamies-pointer'); return existsSync(p) ? p : null; };
const KEYS = { copy: ['c', ['cmd']], paste: ['v', ['cmd']], undo: ['z', ['cmd']], all: ['a', ['cmd']], tab: ['t', ['cmd']], return: ['return'], escape: ['escape'], bigger: ['+', ['cmd']], smaller: ['-', ['cmd']], app: ['tab', ['cmd']], shot: ['3', ['cmd', 'shift']], 'space-left': ['left', ['ctrl']], 'space-right': ['right', ['ctrl']] };
const MEDIA = new Set(['play', 'next', 'previous', 'mute', 'brighter', 'darker']), SPOTS = new Set(['left', 'right', 'full', 'center']), MOUSE = new Set(['move', 'down', 'up', 'click', 'right', 'scroll']);
const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** One order from the page → what the helper gets, or null. */
export function order(m) {
  if (!MOUSE.has(m?.m)) return null; const x = n(m.x), y = n(m.y);
  if (m.m === 'scroll') { const dy = n(m.dy); return dy == null ? null : { m: 'scroll', dy: Math.max(-200, Math.min(200, dy)) }; }
  if (m.m !== 'up' && (x == null || y == null)) return null;
  return { m: m.m, ...(x != null && y != null ? { x, y } : {}), ...(m.m === 'click' ? { n: Math.min(3, Math.max(1, m.n | 0)) } : {}) };
}
/** A wheel item → { send } for the helper, { place }, { app }, { open }, or null. */
export function job(id) {
  const [k, v = ''] = String(id ?? '').split(':');
  if (k === 'key' && Object.hasOwn(KEYS, v)) return { send: { m: 'key', k: KEYS[v][0], mods: KEYS[v][1] ?? [] } };
  if (k === 'media' && MEDIA.has(v)) return { send: { m: 'media', k: v } };
  if (k === 'volume' && /^\d{1,3}$/.test(v)) return { send: { m: 'volume', v: Math.min(100, Number(v)) } };
  if (k === 'win' && SPOTS.has(v)) return { place: v };
  if (k === 'app' && /^\d{1,2}$/.test(v)) return { app: Number(v) };
  return id === 'missions' ? { open: 'Mission Control' } : null;
}

const run = (cmd, args) => new Promise((ok) => execFile(cmd, args, { timeout: 8000 }, (e, out) => ok(e ? null : String(out).trim())));
/** The picture of an app, small, as a data address; null when it can't be read (its first letter is shown then). */
export async function appIcon(app, { sh = run, tmp = os.tmpdir() } = {}) {
  let name = await sh('/usr/bin/plutil', ['-extract', 'CFBundleIconFile', 'raw', path.join(app, 'Contents/Info.plist')]); if (!name || /[/\\]/.test(name)) return null; if (!/\.icns$/i.test(name)) name += '.icns';
  const out = path.join(tmp, `jarvis-icon-${process.pid}-${Math.random().toString(36).slice(2)}.png`);
  try { await sh('/usr/bin/sips', ['-s', 'format', 'png', '-Z', '96', path.join(app, 'Contents/Resources', name), '--out', out]); return `data:image/png;base64,${(await fs.readFile(out)).toString('base64')}`; } catch { return null; } finally { await fs.rm(out, { force: true }); }
}
const DOCK = `function run() { ObjC.import('AppKit'); const d = $.NSUserDefaults.alloc.initWithSuiteName('com.apple.dock'), p = ObjC.deepUnwrap(d.arrayForKey('persistent-apps')) || [];
  return JSON.stringify(p.map(function (x) { const t = x['tile-data'] || {}, id = t['bundle-identifier'] || '', u = id ? $.NSWorkspace.sharedWorkspace.URLForApplicationWithBundleIdentifier(id) : null; return { name: t['file-label'] || '', path: u && !u.isNil() ? ObjC.unwrap(u.path) : '' }; })); }`;
/** The apps he keeps in his Dock, Finder first, each with its picture. */
export async function dockApps({ sh = run, icon = appIcon } = {}) {
  let list = []; try { list = JSON.parse(await sh('/usr/bin/osascript', ['-l', 'JavaScript', '-e', DOCK]) || '[]'); } catch { /* only Finder then */ }
  const all = [{ name: 'Finder', path: '/System/Library/CoreServices/Finder.app' }, ...list.filter((a) => a.name && path.isAbsolute(a.path) && a.path.endsWith('.app') && a.name !== 'Finder')].slice(0, 28), out = [];
  for (const a of all) out.push({ ...a, icon: await icon(a.path).catch(() => null) }); return out;
}

export function createHandMac({ helper = pointerHelper, start = spawn, place = async () => {}, openPath = (p) => run('/usr/bin/open', [p]), openApp = (name) => run('/usr/bin/open', ['-a', name]), apps: readApps = dockApps, log = () => {}, changed = () => {}, note = () => {} } = {}) {
  let p = null, info = {}, apps = [], reading = null;
  const send = (o) => { try { if (!p?.stdin.writable) return false; p.stdin.write(`${JSON.stringify(o)}\n`); return true; } catch { return false; } };
  function stop() { const was = p; p = null; info = {}; if (was) { try { was.stdin.end(); } catch { /* gone */ } setTimeout(() => { try { was.kill(); } catch { /* gone */ } }, 500).unref?.(); } }
  return {
    /** Starts the mouse helper. → '' or why not, in his words. */
    async on() {
      if (p) return ''; const bin = helper(); if (!bin) return 'The part that moves the mouse is missing from this build. Your cards still work by hand.';
      const mine = start(bin, [], { stdio: ['pipe', 'pipe', 'ignore'] }); p = mine; let buf = ''; mine.stdin.on('error', () => {});
      return new Promise((ok) => {
        const late = setTimeout(() => { log('hands_mac', { error: 'silent' }); if (p === mine) stop(); ok('The part that moves the mouse did not start. Try once more.'); }, 5000);
        mine.on('error', () => { clearTimeout(late); if (p === mine) p = null; ok('The part that moves the mouse did not start. Try once more.'); });
        mine.on('exit', (code) => { clearTimeout(late); if (p === mine) { p = null; info = {}; log('hands_mac', { ended: code }); changed(); } ok('The part that moves the mouse stopped. Try once more.'); });
        mine.stdout.on('data', (d) => {
          buf += d; for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) {
            let m; try { m = JSON.parse(buf.slice(0, i)); } catch { continue; }
            if (m.ready) { clearTimeout(late); info = { volume: m.volume }; log('hands_mac', { ready: true, trusted: !!m.trusted }); if (!m.trusted) { stop(); ok('macOS is not letting me move the mouse. Open System Settings, Privacy & Security, Accessibility, and switch Jarvis on.'); } else ok(''); }
          }
        });
      });
    },
    /** Gives the keyboard back to the app he was in, once the glass is up. */
    front: () => send({ m: 'front' }), off: stop, get running() { return !!p; },
    mouse(m) { const o = order(m); return o ? send(o) : false; },
    async do(id) {
      const j = job(id); if (!j) return false; if (j.send?.m !== 'volume') log('hands_do', { id: String(id).slice(0, 24) });
      if (j.send && !p) { const why = await this.on(); if (why) { note(why); return false; } } // music and volume also work beside the cards
      if (j.send) { if (j.send.m === 'volume') info.volume = j.send.v; return send(j.send); }
      if (j.place) { try { const r = await place(j.place); if (r?.error) throw new Error(r.error); return true; } catch (e) { note(/no matching|no-access/i.test(String(e?.message)) ? 'I see no window to move.' : 'That window does not let itself be moved.'); return false; } }
      if (j.open) return openApp(j.open);
      const a = apps[j.app]; return a ? openPath(a.path) : false;
    },
    /** Reads the Dock once per run of hand mode; the pictures stay in memory only. */
    prepare() { reading ??= readApps().then((l) => { apps = l; changed(); }).catch(() => {}).finally(() => { setTimeout(() => { reading = null; }, 60_000).unref?.(); }); return reading; },
    view: () => ({ volume: info.volume ?? null, apps: apps.map(({ name, icon }) => ({ name, icon })) }),
  };
}
