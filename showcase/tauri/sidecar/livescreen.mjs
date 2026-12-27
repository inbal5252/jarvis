// Watching this Mac from the phone as real video (mobile.mjs, /api/live). The Swift helper roamies-live (src-tauri/live) films the main screen and codes it as
// H.264; this passes its messages on as they are, one helper for each phone watching, and only while it watches.
//  - Password managers are left out of the picture by the helper. While any private window is in front (the same rule as for pictures) nothing is sent at all.
//  - A slow connection never builds up a delay: frames are dropped until one that stands on its own, so what he sees stays current.
//  - No helper (an older macOS, or it could not be built): start() says so, and the phone asks for pictures instead.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

export const KIND = { setup: 1, key: 2, delta: 3, hold: 4, ping: 5 };
const MAX_MESSAGE = 8 * 1024 * 1024, LIMIT_MS = 30 * 60_000;
export function pack(kind, data = Buffer.alloc(0), at = 0n) { const h = Buffer.alloc(13); h.writeUInt32BE(9 + data.length, 0); h[4] = kind; h.writeBigUInt64BE(BigInt(at), 5); return Buffer.concat([h, data]); }
/** Cuts a byte stream into whole messages: feed(chunk) → [{ kind, raw }]. Throws when it is not such a stream. */
export function createReader() {
  let buf = Buffer.alloc(0);
  return (chunk) => {
    buf = buf.length ? Buffer.concat([buf, chunk]) : chunk; const out = [];
    while (buf.length >= 5) { const n = buf.readUInt32BE(0); if (n < 9 || n > MAX_MESSAGE) throw new Error('not a video stream'); if (buf.length < 4 + n) break; out.push({ kind: buf[4], raw: Buffer.from(buf.subarray(0, 4 + n)) }); buf = buf.subarray(4 + n); }
    return out;
  };
}
/** The helper beside the hands helper, or null. */
export const liveHelper = (hands = process.env.ROAMIES_HANDS) => { if (!hands) return null; const p = path.join(path.dirname(hands), 'roamies-live'); return existsSync(p) ? p : null; };

export function createLiveScreen({ helper = liveHelper, start = spawn, front = async () => null, isPrivate = () => false, log = () => {}, max = 2, checkMs = 700, width = 1280, fps = 12, bitrate = 1_500_000, light = () => false } = {}) {
  // On a phone call the picture shares the way with his voice: a smaller, slower one, so the voice always has room (24 December, 20:08: choppy voice beside the video).
  const shape = () => { let lo = false; try { lo = !!light(); } catch { /* the usual */ } return lo ? [960, 5, 350_000] : [width, fps, bitrate]; };
  let watching = 0; let broken = 0;
  return {
    ready: () => !!helper() && broken < 3,
    /** Sends the video to `out` (an HTTP response, already open for writing) until it closes. → a promise for why it ended. */
    watch(out) {
      const bin = helper(); if (!bin) return Promise.resolve('none'); if (watching >= max) return Promise.resolve('busy');
      watching++; const t0 = Date.now();
      return new Promise((res) => {
        const p = start(bin, shape().map(String), { stdio: ['pipe', 'pipe', 'pipe'] }), read = createReader();
        let over = false, setup = null, sent = false, held = null, fresh = false, frames = 0, err = ''; // held: null until the first look at what is in front
        const end = (why) => {
          if (over) return; over = true; watching--; clearInterval(look); clearInterval(ping); clearTimeout(limit);
          try { p.stdin.end(); } catch { /* it is gone */ } try { p.kill(); } catch { /* it is gone */ }
          if (!frames && why === 'helper') broken++; else if (frames) broken = 0;
          log('mobile_live', { why, seconds: Math.round((Date.now() - t0) / 1000), frames, ...(err ? { err: err.trim().slice(0, 200) } : {}) }); res(why);
        };
        const write = (b) => { try { out.write(b); } catch { end('closed'); } };
        async function check() {
          const f = await Promise.race([Promise.resolve(front()).catch(() => null), new Promise((r) => { setTimeout(r, 2000, null); })]); if (over) return;
          let hide = true; try { hide = f ? isPrivate(f) : held === null; } catch { /* hidden when it can't be checked */ } // one missed look later on doesn't stop the picture; not knowing at the start does
          if (hide !== held) { held = hide; fresh = false; if (hide) write(pack(KIND.hold)); }
        }
        const look = setInterval(check, checkMs), ping = setInterval(() => write(pack(KIND.ping)), 5000), limit = setTimeout(() => end('time'), LIMIT_MS);
        void check();
        p.stdout.on('data', (d) => {
          let list; try { list = read(d); } catch { return end('helper'); }
          for (const m of list) {
            if (m.kind === KIND.setup) { setup = m.raw; continue; }
            if (over || held !== false || (m.kind !== KIND.key && m.kind !== KIND.delta)) continue;
            if (m.kind === KIND.key) fresh = (out.writableLength ?? 0) < 400_000; else if ((out.writableLength ?? 0) > 900_000) fresh = false;
            if (!fresh || !setup) continue;
            if (!sent) { sent = true; write(setup); } write(m.raw); frames++;
          }
        });
        p.stderr.on('data', (d) => { err = (err + d).slice(-500); });
        p.stdin.on?.('error', () => {}); p.on('error', (e) => { err = String(e.message); end('helper'); }); p.on('exit', () => end('helper'));
        out.on('close', () => end('closed')); out.on('error', () => end('closed'));
      });
    },
  };
}
