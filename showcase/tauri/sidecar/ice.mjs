// The way for a call's sound between the iPhone and this Mac (ICE, RFC 8445, one stream, RTP and RTCP together). Both sides name every address they have;
// each tries the other's until one works: the home network, the internet, or Tailscale, which both already have, so there is always one.
import crypto from 'node:crypto';
import dgram from 'node:dgram';
import dns from 'node:dns/promises';
import os from 'node:os';

const MAGIC = 0x2112a442, CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const attr = (type, v) => { const h = Buffer.alloc(4); h.writeUInt16BE(type, 0); h.writeUInt16BE(v.length, 2); return Buffer.concat([h, v, Buffer.alloc((4 - (v.length % 4)) % 4)]); };
export function stun(type, id, attrs, key = null) {
  let body = Buffer.concat(attrs); const head = (n) => { const h = Buffer.alloc(20); h.writeUInt16BE(type, 0); h.writeUInt16BE(n, 2); h.writeUInt32BE(MAGIC, 4); id.copy(h, 8); return h; };
  if (key) { body = Buffer.concat([body, attr(0x0008, crypto.createHmac('sha1', key).update(Buffer.concat([head(body.length + 24), body])).digest())]); const f = Buffer.alloc(4); f.writeUInt32BE((crc32(Buffer.concat([head(body.length + 8), body])) ^ 0x5354554e) >>> 0); body = Buffer.concat([body, attr(0x8028, f)]); }
  return Buffer.concat([head(body.length), body]);
}
export function readStun(b) {
  if (b.length < 20 || b[0] >> 6 !== 0 || b.readUInt32BE(4) !== MAGIC) return null; const a = new Map(); let i = 20, macAt = -1;
  while (i + 4 <= b.length) { const t = b.readUInt16BE(i), n = b.readUInt16BE(i + 2); if (i + 4 + n > b.length) return null; if (t === 0x0008 && macAt < 0) macAt = i; if (!a.has(t)) a.set(t, b.subarray(i + 4, i + 4 + n)); i += 4 + n + ((4 - (n % 4)) % 4); }
  return { type: b.readUInt16BE(0), id: Buffer.from(b.subarray(8, 20)), a, signed(key) { if (macAt < 0) return false; const c = Buffer.from(b.subarray(0, macAt)); c.writeUInt16BE(macAt - 20 + 24, 2); const m = a.get(0x0008); return m.length === 20 && crypto.timingSafeEqual(m, crypto.createHmac('sha1', key).update(c).digest()); } };
}
const mapped = (ip, port) => { const v = Buffer.alloc(8); v[1] = 1; v.writeUInt16BE(port ^ (MAGIC >>> 16), 2); v.writeUInt32BE((ip.split('.').reduce((n, x) => n * 256 + Number(x), 0) ^ MAGIC) >>> 0, 4); return attr(0x0020, v); };
const unmap = (v) => { if (!v || v.length < 8 || v[1] !== 1) return null; const n = (v.readUInt32BE(4) ^ MAGIC) >>> 0; return { ip: [24, 16, 8, 0].map((s) => (n >>> s) & 255).join('.'), port: v.readUInt16BE(2) ^ (MAGIC >>> 16) }; };
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
export const localIps = (nets = os.networkInterfaces()) => Object.values(nets).flat().filter((n) => n && (n.family === 'IPv4' || n.family === 4) && !n.internal && !n.address.startsWith('169.254.')).map((n) => n.address);

/** onPacket(buffer, { address, port }): everything that is not ICE. stunServer: 'host:port' | null */
export function createIce({ onPacket, stunServer = 'stun.linphone.org:3478', ips = localIps, log = () => {}, onWay = () => {} }) {
  const sock = dgram.createSocket('udp4'), ufrag = crypto.randomBytes(4).toString('hex'), pwd = crypto.randomBytes(16).toString('hex'), tie = crypto.randomBytes(8), open = new Map(), peers = new Map(), sid = Date.now();
  let remote = null, controlling = false, chosen = null, picked = false, fixed = null, seen = null, timer = null, closed = false, mine = [], mapWait = null, base = 0, agreed = null, version = 0; // agreed: my own address on the way both sides settled on
  const send = (b, to) => { if (!closed && to?.port) sock.send(b, to.port, to.address, () => {}); }, keyOf = (r) => `${r.address}:${r.port}`;
  sock.on('error', () => {});
  sock.on('message', (b, r) => {
    const m = b[0] < 4 ? readStun(b) : null; if (!m) { onPacket(b, r); return; }
    if (m.type === 0x0101) { // an answer to one of ours
      const w = open.get(m.id.toString('hex')); if (!w) return; open.delete(m.id.toString('hex')); if (w.map) { w.map(unmap(m.a.get(0x0020))); return; }
      if (!remote || !m.signed(remote.pwd)) return; const p = peers.get(w.key); if (!p) return; p.ok = true; p.mine = unmap(m.a.get(0x0020)) ?? p.mine;
      if (controlling ? w.use : p.asked) settle(p); else if (controlling && !picked) { picked = true; check(p, true); } return;
    }
    if (m.type !== 0x0001 || !m.signed(pwd) || String(m.a.get(0x0006) ?? '').split(':')[0] !== ufrag) return;
    send(stun(0x0101, m.id, [mapped(r.address, r.port)], pwd), r); let p = peers.get(keyOf(r)); if (!p) peers.set(keyOf(r), p = { address: r.address, port: r.port, tries: 0 });
    if (m.a.has(0x0025)) { p.asked = true; if (!controlling && p.ok) settle(p); } if (!p.ok && remote) check(p);
  });
  function settle(p) {
    if (chosen === p) return; chosen = p; log('line', { event: 'path', kind: kindOf(p.address) });
    // I called, so I chose: his iPhone sends to the address in my first description until it is told the chosen one (it does not look at the search itself).
    // Said once, "this one" can come before his iPhone has tried the way itself, and Linphone forgets it then: said again.
    if (controlling) for (const ms of [250, 700, 1500, 3000]) setTimeout(() => { if (!closed && chosen === p) check(p, true); }, ms).unref?.();
    if (controlling && p.mine) { const said = address(); if (said.ip !== p.mine.ip || said.port !== p.mine.port) { agreed = mine.find((c) => c.ip === p.mine.ip && c.port === p.mine.port) ?? { ...p.mine, kind: 'host' }; onWay(); } }
  }
  const address = () => { const c = agreed ?? mine.find((x) => x.kind === 'srflx') ?? mine[0]; return c ? { ip: c.ip, port: c.port } : { ip: '127.0.0.1', port: base }; };
  function check(p, use = false) {
    if (!remote) return; p.tries++; const id = crypto.randomBytes(12); open.set(id.toString('hex'), { key: keyOf(p), use }); if (open.size > 400) open.delete(open.keys().next().value);
    send(stun(0x0001, id, [attr(0x0006, Buffer.from(`${remote.ufrag}:${ufrag}`)), attr(0x0024, u32(1862270975)), attr(controlling ? 0x802a : 0x8029, tie), ...(use ? [attr(0x0025, Buffer.alloc(0))] : [])], remote.pwd), p);
  }
  return {
    /** Opens the port and learns the address the internet sees. */
    async open() {
      await new Promise((res, rej) => { sock.once('error', rej); sock.bind(0, '0.0.0.0', () => { sock.off('error', rej); res(); }); }); base = sock.address().port; mine = ips().map((ip) => ({ ip, port: base, kind: 'host' }));
      if (stunServer) { const [h, port] = stunServer.split(':'); const at = await Promise.race([dns.lookup(h, { family: 4 }).then((x) => x.address, () => null), new Promise((r) => { setTimeout(r, 1200, null).unref?.(); })]); if (at) { const got = await new Promise((r) => { mapWait = setTimeout(r, 1200, null); const ask = () => { const id = crypto.randomBytes(12); open.set(id.toString('hex'), { map: r }); send(stun(0x0001, id, []), { address: at, port: Number(port) }); }; ask(); setTimeout(ask, 400).unref?.(); }); clearTimeout(mapWait); if (got && !mine.some((c) => c.ip === got.ip)) mine.push({ ip: got.ip, port: got.port, kind: 'srflx', from: mine[0]?.ip ?? '0.0.0.0' }); } }
      return this;
    },
    /** The address for the c= line: what the internet sees when known, else the first own one. */
    get address() { return address(); }, get port() { return base; },
    /** The o= line: one number for the whole call, and a version that goes up with every new description. */
    origin: () => `${sid} ${sid + version++}`,
    lines() { return [`a=ice-ufrag:${ufrag}`, `a=ice-pwd:${pwd}`, ...(agreed ? [agreed] : mine).map((c, i) => `a=candidate:${i + 1} 1 UDP ${((c.kind === 'host' ? 126 : 100) * 2 ** 24 + (65535 - i) * 256 + 255) >>> 0} ${c.ip} ${c.port} typ ${c.kind}${c.kind === 'srflx' ? ` raddr ${c.from} rport ${base}` : ''}`), ...(agreed && controlling && chosen ? [`a=remote-candidates:1 ${chosen.address} ${chosen.port}`] : [])]; },
    /** The other side's SDP. offerer: this side offered, so it decides which way is used. */
    remote(sdp, offerer) {
      const g = (re) => re.exec(sdp)?.[1], uf = g(/^a=ice-ufrag:(\S+)/m), pw = g(/^a=ice-pwd:(\S+)/m), m = /^m=audio (\d+)/m.exec(sdp), part = m ? sdp.slice(m.index) : sdp, ip = /^c=IN IP4 ([\d.]+)/m.exec(part)?.[1] ?? g(/^c=IN IP4 ([\d.]+)/m);
      fixed = ip && m && Number(m[1]) ? { address: ip, port: Number(m[1]) } : null; controlling = offerer || /^a=ice-lite/m.test(sdp); if (!uf || !pw) return;
      // He called: his iPhone chose the way and now names it (a=remote-candidates: my address on it). The answer must give that same address. With another one in it, his
      // iPhone sends his voice there from then on: on 24 December every call he made went silent after a second and a half, because the answer named the address the internet sees.
      const said = /^a=remote-candidates:1 ([\d.]+) (\d+)/m.exec(part); if (!offerer) agreed = said ? mine.find((c) => c.ip === said[1] && c.port === Number(said[2])) ?? { ip: said[1], port: Number(said[2]), kind: 'host' } : null;
      const fresh = remote?.ufrag !== uf; remote = { ufrag: uf, pwd: Buffer.from(pw) }; if (fresh) { chosen = null; picked = false; }
      for (const c of part.matchAll(/^a=candidate:\S+ 1 UDP \d+ ([\d.]+) (\d+) typ/gim)) { const p = { address: c[1], port: Number(c[2]), tries: 0 }; if (!peers.has(keyOf(p))) peers.set(keyOf(p), p); }
      clearInterval(timer); const t0 = Date.now(); const go = () => { for (const p of peers.values()) if (!p.ok && p.tries < 40) check(p); if (chosen && Date.now() - t0 > 5000) { clearInterval(timer); timer = setInterval(() => check(chosen, controlling), 10_000); timer.unref?.(); } }; go(); timer = setInterval(go, 250); timer.unref?.();
    },
    /** Real sound came from there: until a way is chosen, answer where it comes from. */
    heardFrom(r) { seen = { address: r.address, port: r.port }; },
    send(b) { send(b, chosen ?? seen ?? fixed); }, get ready() { return !!(chosen ?? seen ?? fixed); }, get path() { return chosen ? kindOf(chosen.address) : null; },
    close() { closed = true; clearInterval(timer); clearTimeout(mapWait); try { sock.close(); } catch { /* closed */ } },
  };
}
/** Only the kind of way goes to the log, never an address. */
export const kindOf = (ip) => (/^172\.20\.10\./.test(ip) ? 'hotspot' : /* the iPhone's own hotspot: not home */ /^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(ip) ? 'tailscale' : /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|127\.)/.test(ip) ? 'home' : 'internet');
