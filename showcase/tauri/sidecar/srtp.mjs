// The encryption Linphone insists on for calls (SRTP, RFC 3711, AES_CM_128_HMAC_SHA1_80), with Node's own crypto. Keys travel inside the call's
// signalling, which itself goes over TLS (RFC 4568).
import crypto from 'node:crypto';

export const SUITE = 'AES_CM_128_HMAC_SHA1_80';
export const newKey = () => crypto.randomBytes(30);
export const keyLine = (key, tag = 1) => `a=crypto:${tag} ${SUITE} inline:${key.toString('base64')}`;
/** The first line of an SDP that uses this suite → { tag, key } or null. */
export function readKey(sdp) { const m = new RegExp(`^a=crypto:(\\d+) ${SUITE} inline:([A-Za-z0-9+/]{40}=*)`, 'mi').exec(sdp); const key = m ? Buffer.from(m[2], 'base64') : null; return key?.length === 30 ? { tag: Number(m[1]), key } : null; }

const ctr = (key, iv, data) => { const c = crypto.createCipheriv('aes-128-ctr', key, iv); return Buffer.concat([c.update(data), c.final()]); };
const derive = (key, salt, label, n) => { const iv = Buffer.alloc(16); salt.copy(iv); iv[7] ^= label; return ctr(key, iv, Buffer.alloc(n)); };
/** One direction. protect(rtp packet) → the packet to send; open(packet) → the plain packet, or null when it is forged, old or broken. */
export function createSrtp(master) {
  const mk = master.subarray(0, 16), ms = master.subarray(16, 30), ke = derive(mk, ms, 0, 16), ka = derive(mk, ms, 1, 20), ks = derive(mk, ms, 2, 14);
  const state = new Map(); // ssrc -> { roc, top, seen }
  const headerOf = (p) => { let n = 12 + (p[0] & 15) * 4; if (p[0] & 16) { if (p.length < n + 4) return -1; n += 4 + p.readUInt16BE(n + 2) * 4; } return n; };
  const ivOf = (ssrc, roc, seq) => { const iv = Buffer.alloc(16); ks.copy(iv); const x = Buffer.alloc(16); x.writeUInt32BE(ssrc, 4); x.writeUInt32BE(roc >>> 0, 8); x.writeUInt16BE(seq, 12); for (let i = 0; i < 16; i++) iv[i] ^= x[i]; return iv; };
  const tagOf = (p, roc) => { const r = Buffer.alloc(4); r.writeUInt32BE(roc >>> 0); return crypto.createHmac('sha1', ka).update(p).update(r).digest().subarray(0, 10); };
  return {
    protect(p) {
      const ssrc = p.readUInt32BE(8), seq = p.readUInt16BE(2), s = state.get(ssrc) ?? { roc: 0, top: seq }; if (seq < s.top && s.top - seq > 0x8000) s.roc++; s.top = seq; state.set(ssrc, s);
      const n = headerOf(p), out = Buffer.concat([p.subarray(0, n), ctr(ke, ivOf(ssrc, s.roc, seq), p.subarray(n))]); return Buffer.concat([out, tagOf(out, s.roc)]);
    },
    open(p) {
      if (p.length < 22 || p[0] >> 6 !== 2) return null; const body = p.subarray(0, p.length - 10), n = headerOf(body); if (n < 0 || n > body.length) return null;
      const ssrc = p.readUInt32BE(8), seq = p.readUInt16BE(2), s = state.get(ssrc) ?? { roc: 0, top: seq, seen: new Set() };
      let roc = s.roc; if (s.top - seq > 0x8000) roc++; else if (seq - s.top > 0x8000) roc--; if (roc < 0) return null;
      const id = roc * 65536 + seq, newest = s.roc * 65536 + s.top; if (id <= newest - 1024 || s.seen.has(id)) return null;
      if (!crypto.timingSafeEqual(tagOf(body, roc), p.subarray(p.length - 10))) return null;
      s.seen.add(id); if (id > newest) { s.roc = roc; s.top = seq; } if (s.seen.size > 2048) for (const k of s.seen) if (k <= Math.max(id, newest) - 1024) s.seen.delete(k); state.set(ssrc, s);
      return Buffer.concat([body.subarray(0, n), ctr(ke, ivOf(ssrc, roc, seq), body.subarray(n))]);
    },
  };
}
