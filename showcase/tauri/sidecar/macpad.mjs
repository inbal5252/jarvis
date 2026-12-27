// Controlling this Mac from the iPhone app: his finger moves the real mouse, taps click, and the iPhone's keyboard types here (mobilepad.mjs is the page).
// Only his paired phone, only after he allowed it once on this Mac, and never while a password manager or another private window is in front.
// Every order is checked against a fixed list; what he types is passed on and never logged or kept. No model tool reaches this file.
import { spawn } from 'node:child_process';
import { pointerHelper } from './handmac.mjs';

const KEYS = { escape: ['escape'], tab: ['tab'], return: ['return'], delete: ['delete'], space: ['space'], up: ['up'], down: ['down'], left: ['left'], right: ['right'], copy: ['c', ['cmd']], paste: ['v', ['cmd']], undo: ['z', ['cmd']], all: ['a', ['cmd']], newtab: ['t', ['cmd']], app: ['tab', ['cmd']], search: ['space', ['cmd']], windows: ['up', ['ctrl']], 'desk-left': ['left', ['ctrl']], 'desk-right': ['right', ['ctrl']] };
export const PAD_KEYS = Object.keys(KEYS);
const num = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null);
const PRESS = new Set(['move', 'click', 'double', 'right', 'down', 'up']);
/** One order from the phone → a clean one, or null. */
export function padOrder(o) {
  if (!o || typeof o !== 'object') return null;
  if (o.m === 'by') { const dx = num(o.dx, -900, 900), dy = num(o.dy, -900, 900); return dx == null || dy == null ? null : { m: 'by', dx, dy }; }
  if (o.m === 'at') { const x = num(o.x, 0, 1), y = num(o.y, 0, 1); return x == null || y == null || !PRESS.has(o.do ?? 'move') ? null : { m: 'at', x, y, do: o.do ?? 'move' }; }
  if (o.m === 'scroll') { const dy = num(o.dy, -200, 200); return dy == null ? null : { m: 'scroll', dy }; }
  if (o.m === 'key') return Object.hasOwn(KEYS, o.k) ? { m: 'key', k: o.k } : null;
  if (o.m === 'type') { const t = typeof o.t === 'string' ? o.t.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').slice(0, 1000) : ''; return t ? { m: 'type', t } : null; }
  return ['click', 'double', 'right', 'down', 'up'].includes(o.m) ? { m: o.m } : null;
}

export const PAD_OFF = 'Allow it once on your Mac: Jarvis, Settings, General, Your iPhone, Let my phone control this Mac.';
/** createMacPad({ allowed() -> bool, front(), isPrivate(f), locked() }) → { take(list) -> { ok, say?, held?, x, y }, stop() } (x, y: where the mouse is, 0 to 1) */
export function createMacPad({ allowed = () => false, helper = pointerHelper, start = spawn, front = async () => null, isPrivate = () => false, locked = async () => false, log = () => {}, now = Date.now, restMs = 90_000, checkMs = 900 } = {}) {
  let p = null, starting = null, pos = null, size = null, holding = false, rest = null, checked = -1e9, lockAt = -1e9, shut = false, hidden = true, orders = 0;
  const send = (o) => { try { if (!p?.stdin.writable) return false; p.stdin.write(`${JSON.stringify(o)}\n`); return true; } catch { return false; } };
  function stop() { clearTimeout(rest); const was = p; p = null; starting = null; if (!was) return; if (holding) { try { was.stdin.write(`${JSON.stringify({ m: 'up', ...pos })}\n`); } catch { /* the helper lets go by itself */ } holding = false; } log('mac_pad', { on: false, orders }); orders = 0; try { was.stdin.end(); } catch { /* gone */ } const t = setTimeout(() => { try { was.kill(); } catch { /* gone */ } }, 800); t.unref?.(); }
  function up() {
    if (p && !starting) return Promise.resolve(''); if (starting) return starting;
    const bin = helper(); if (!bin) return Promise.resolve('The part that moves the mouse is missing from this build. Update Jarvis on your Mac.');
    return (starting = new Promise((ok) => {
      const mine = start(bin, [], { stdio: ['pipe', 'pipe', 'ignore'] }); p = mine; let buf = ''; const end = (why) => { clearTimeout(late); starting = null; if (why) stop(); ok(why); }, late = setTimeout(() => end('The part that moves the mouse did not start. Try once more.'), 5000);
      mine.stdin.on('error', () => {}); mine.on('error', () => { if (p === mine) p = null; end('The part that moves the mouse did not start. Try once more.'); }); mine.on('exit', () => { if (p === mine) { p = null; holding = false; } end('The part that moves the mouse stopped. Try once more.'); });
      mine.stdout.on('data', (d) => { buf += d; for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) { let m; try { m = JSON.parse(buf.slice(0, i)); } catch { continue; }
        if (Number.isFinite(m.x) && Number.isFinite(m.y)) pos = { x: m.x, y: m.y };
        if (m.ready) { if (m.w > 0 && m.h > 0) size = { w: m.w, h: m.h }; log('mac_pad', { on: true, trusted: !!m.trusted }); end(m.trusted ? size ? '' : 'This needs the new mouse helper. Update Jarvis on your Mac.' : 'macOS is not letting me move the mouse. On your Mac: System Settings, Privacy & Security, Accessibility, switch Jarvis on.'); } } });
    }));
  }
  const clamp = () => { pos.x = Math.min(size.w - 1, Math.max(0, pos.x)); pos.y = Math.min(size.h - 1, Math.max(0, pos.y)); };
  const press = (what) => { const at = { x: pos.x, y: pos.y }; if (what === 'move') return send({ m: 'move', ...at }); if (what === 'click' || what === 'double') return send({ m: 'click', n: what === 'double' ? 2 : 1, ...at }); if (what === 'right') return send({ m: 'right', ...at }); if (what === 'down') { holding = true; return send({ m: 'down', ...at }); } if (holding) { holding = false; return send({ m: 'up', ...at }); } return true; };
  return {
    async take(list) {
      if (!allowed()) { stop(); return { ok: false, off: true, say: PAD_OFF }; }
      const all = (Array.isArray(list) ? list : []).slice(0, 80).map(padOrder).filter(Boolean);
      if (now() - checked > checkMs) { checked = now(); if (now() - lockAt > 5000) { lockAt = now(); shut = await locked().catch(() => false); } if (shut) { lockAt = -1e9; stop(); return { ok: false, say: 'Your Mac is locked. Unlock it there first.' }; } const f = await Promise.race([Promise.resolve(front()).catch(() => null), new Promise((r) => { setTimeout(r, 1500, null).unref?.(); })]); hidden = f ? !!isPrivate(f) : false; }
      if (hidden) { if (holding) press('up'); return { ok: false, held: true, say: 'A private window, like a password manager, is in front on your Mac. Use the Mac itself for that.' }; }
      const why = await up(); if (why) return { ok: false, say: why }; clearTimeout(rest); rest = setTimeout(stop, restMs); rest.unref?.();
      pos ??= { x: size.w / 2, y: size.h / 2 }; orders += all.length;
      for (const o of all) {
        if (o.m === 'by') { pos.x += o.dx; pos.y += o.dy; clamp(); press('move'); } else if (o.m === 'at') { pos = { x: o.x * size.w, y: o.y * size.h }; clamp(); press(o.do); }
        else if (o.m === 'scroll') send({ m: 'scroll', dy: o.dy }); else if (o.m === 'key') send({ m: 'key', k: KEYS[o.k][0], mods: KEYS[o.k][1] ?? [] }); else if (o.m === 'type') send({ m: 'type', t: o.t }); else press(o.m);
      }
      return { ok: true, x: pos.x / size.w, y: pos.y / size.h, w: size.w, h: size.h };
    },
    stop, get running() { return !!p; },
  };
}
