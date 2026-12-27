// The sound of a call to an ordinary phone number (callout.mjs): G.711, which every phone company speaks, with the keypad tones (RFC 4733) for menus,
// encrypted (SRTP) when the phone company takes it. Nothing is written anywhere: the sound is passed on and forgotten.
import crypto from 'node:crypto';
import { createSrtp } from './srtp.mjs';

const BIAS = 0x84;
export function ulawEncode(x) { const sign = x < 0 ? 0x80 : 0; let v = Math.min(32635, Math.abs(x)) + BIAS, e = 7; for (let m = 0x4000; e > 0 && !(v & m); m >>= 1) e--; return ~(sign | (e << 4) | ((v >> (e + 3)) & 15)) & 255; }
export function ulawDecode(b) { const u = ~b & 255, e = (u >> 4) & 7, v = ((((u & 15) << 3) + BIAS) << e) - BIAS; return u & 0x80 ? -v : v; }
export function alawEncode(x) { const sign = x >= 0 ? 0x80 : 0; const v = Math.min(32767, x >= 0 ? x : -x - 1); let e = 7; for (let m = 0x4000; e > 0 && !(v & m); m >>= 1) e--; return (sign | (e << 4) | ((v >> (e ? e + 3 : 4)) & 15)) ^ 0x55; }
export function alawDecode(b) { const a = b ^ 0x55, e = (a >> 4) & 7; let v = ((a & 15) << 4) + 8; if (e) v = (v + 0x100) << (e - 1); return a & 0x80 ? v : -v; }

const clamp = (v) => Math.max(-32768, Math.min(32767, Math.round(v)));
/** Any rate (24000 from the voice, 16000 from his phone) → 8000, low-passed first. Keeps its place between pieces. */
export function createTo8() {
  let rate = 0, taps = null, tail = new Float32Array(0), pos = 0;
  return (x, from) => {
    if (from === 8000) return x;
    if (from !== rate) { rate = from; const T = 47, fc = 3500 / from; taps = Float32Array.from({ length: T }, (_, i) => { const n = i - 23, s = n === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * n) / (Math.PI * n); return s * (0.54 - 0.46 * Math.cos(2 * Math.PI * i / (T - 1))); }); tail = new Float32Array(T - 1); pos = 0; }
    const T = taps.length, a = new Float32Array(tail.length + x.length); a.set(tail); for (let i = 0; i < x.length; i++) a[tail.length + i] = x[i];
    const step = from / 8000, out = []; let p = pos;
    for (; p < x.length; p += step) { const k = Math.floor(p); let s = 0; for (let j = 0; j < T; j++) s += taps[j] * a[k + j]; out.push(clamp(s)); }
    pos = p - x.length; tail = a.slice(a.length - (T - 1)); return Int16Array.from(out);
  };
}
export function to16(x) { const out = new Int16Array(x.length * 2); for (let i = 0; i < x.length; i++) { out[2 * i] = x[i]; out[2 * i + 1] = (x[i] + (x[i + 1] ?? x[i])) >> 1; } return out; }

const EVENTS = { '0': 0, '1': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, '*': 10, '#': 11 };
const CODECS = { PCMU: [ulawEncode, ulawDecode], PCMA: [alawEncode, alawDecode] };

/** createPhoneAudio({ ice, onAudio(Int16 at 8 kHz), onMix(Int16 at 8 kHz: both sides, for listening in) }) */
export function createPhoneAudio({ ice, onAudio = () => {}, onMix = () => {}, now = () => performance.now() }) {
  const ssrc = crypto.randomBytes(4).readUInt32BE(), down = createTo8();
  let out = null, into = null, enc = ulawEncode, dec = ulawDecode, pt = 0, tel = 101, on = false, seq = crypto.randomInt(1, 30000), ts = crypto.randomInt(1, 1e9), queue = [], left = new Int16Array(0), keys = [], key = null, timer = null, next = 0, first = true, heard = [];
  const send = (body, type, marker, stamp) => {
    const h = Buffer.alloc(12); h[0] = 0x80; h[1] = type | (marker ? 0x80 : 0); h.writeUInt16BE(seq++ & 0xffff, 2); h.writeUInt32BE(stamp >>> 0, 4); h.writeUInt32BE(ssrc, 8);
    const p = Buffer.concat([h, body]); ice.send(out ? out.protect(p) : p);
  };
  const event = (code, end, dur) => { const b = Buffer.alloc(4); b[0] = code; b[1] = (end ? 0x80 : 0) | 10; b.writeUInt16BE(dur, 2); return b; };
  function tick() {
    let frame = new Int16Array(160);
    if (!key && keys.length) { const c = keys.shift(); if (c != null) key = { code: c, n: 0, stamp: ts }; } // null: the gap between two keys
    if (key) {
      key.n++; const dur = Math.min(key.n, 8) * 160;
      if (ice.ready) { if (key.n < 8) send(event(key.code, false, dur), tel, key.n === 1, key.stamp); else for (let i = 0; i < 3; i++) send(event(key.code, true, dur), tel, false, key.stamp); }
      if (key.n >= 8) key = null;
    } else {
      if (queue.length) frame = queue.shift();
      if (ice.ready) { send(Buffer.from(Uint8Array.from(frame, enc)), pt, first, ts); first = false; }
    }
    ts += 160;
    const his = heard.shift(); onMix(his ? frame.map((v, i) => clamp(v + (his[i] ?? 0))) : frame);
  }
  const beat = () => { const t = now(); let n = 0; while (next <= t && n++ < 10) { tick(); next += 20; } if (t - next > 400) next = t; timer = setTimeout(beat, Math.max(1, next - now())); };
  return {
    start({ codec = 'PCMU', type = 0, telType = 101, mine = null, theirs = null } = {}) {
      [enc, dec] = CODECS[codec] ?? CODECS.PCMU; pt = type; tel = telType; out = mine ? createSrtp(mine) : null; into = theirs ? createSrtp(theirs) : null; on = true;
      if (!timer) { next = now(); beat(); }
    },
    packet(b, r) {
      if (!on || b.length < 12 || (b[1] >= 192 && b[1] <= 223)) return; const p = into ? into.open(b) : b; if (!p || p[0] >> 6 !== 2) return;
      ice.heardFrom?.(r); if ((p[1] & 127) !== pt) return;
      let n = 12 + (p[0] & 15) * 4; if (p[0] & 16) { if (p.length < n + 4) return; n += 4 + p.readUInt16BE(n + 2) * 4; }
      const end = p[0] & 32 ? p.length - p[p.length - 1] : p.length; if (end <= n) return;
      const pcm = Int16Array.from(p.subarray(n, end), dec); heard.push(pcm); if (heard.length > 10) heard.shift(); onAudio(pcm);
    },
    /** Int16Array at `rate`, to be said to them. keep: at most this many ms waiting (live talk must not fall behind). */
    play(pcm, rate, { keep = 0 } = {}) {
      const x = down(pcm, rate), a = new Int16Array(left.length + x.length); a.set(left); a.set(x, left.length); let i = 0; for (; i + 160 <= a.length; i += 160) queue.push(a.slice(i, i + 160)); left = a.slice(i);
      if (keep && queue.length > keep / 20) queue.splice(0, queue.length - keep / 20);
    },
    press(digits) { for (const d of String(digits)) if (d in EVENTS) keys.push(EVENTS[d], null, null, null); },
    clear() { queue = []; left = new Int16Array(0); },
    get talking() { return queue.length > 0 || keys.length > 0 || !!key; },
    tick, close() { on = false; clearTimeout(timer); timer = null; queue = []; keys = []; heard = []; },
  };
}
