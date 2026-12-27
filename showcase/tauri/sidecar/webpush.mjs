// Notifications on his iPhone from the phone app (mobile.mjs): the Web Push standard, sent straight from this Mac to Apple's push service.
//  - The text is encrypted for his phone alone (RFC 8291); Apple only passes it on. The Mac signs each one with its own key (RFC 8292), made here once.
//  - Only the browser makers' own push addresses are ever used, so a made-up address can't send anything anywhere else.
import crypto from 'node:crypto';

const b64 = (b) => Buffer.from(b).toString('base64url'), un = (s) => Buffer.from(String(s ?? ''), 'base64url');
const hmac = (key, ...parts) => { const h = crypto.createHmac('sha256', key); for (const p of parts) h.update(p); return h.digest(); };
const HOSTS = /(?:^|\.)(?:push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com)$/;

/** A subscription as the phone sends it → { endpoint, p256dh, auth }, or null when it is not a real one. */
export function readSubscription(s) {
  try {
    const u = new URL(String(s?.endpoint)); if (u.protocol !== 'https:' || u.port || u.username || !HOSTS.test(u.hostname) || u.href.length > 1000) return null;
    const p = un(s.keys?.p256dh), a = un(s.keys?.auth); return p.length === 65 && p[0] === 4 && a.length === 16 ? { endpoint: u.href, p256dh: b64(p), auth: b64(a) } : null;
  } catch { return null; }
}
/** The text, encrypted for one phone (aes128gcm, one record). */
export function encryptPush(text, { p256dh, auth }, { salt = crypto.randomBytes(16), ecdh = null } = {}) {
  const me = ecdh ?? crypto.createECDH('prime256v1'); if (!ecdh) me.generateKeys();
  const mine = me.getPublicKey(), his = un(p256dh), one = Buffer.from([1]);
  const ikm = hmac(hmac(un(auth), me.computeSecret(his)), 'WebPush: info\0', his, mine, one), prk = hmac(salt, ikm);
  const key = hmac(prk, 'Content-Encoding: aes128gcm\0', one).subarray(0, 16), nonce = hmac(prk, 'Content-Encoding: nonce\0', one).subarray(0, 12);
  const c = crypto.createCipheriv('aes-128-gcm', key, nonce), size = Buffer.alloc(4); size.writeUInt32BE(4096);
  return Buffer.concat([salt, size, Buffer.from([mine.length]), mine, c.update(Buffer.concat([Buffer.from(text, 'utf8'), Buffer.from([2])])), c.final(), c.getAuthTag()]);
}
export function newPushKey() { const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' }); return JSON.stringify(privateKey.export({ format: 'jwk' })); }
const pub = (jwk) => b64(Buffer.concat([Buffer.from([4]), un(jwk.x), un(jwk.y)]));

/** createPush({ key: { get(), set(v) }, contact() }) → { publicKey(), send(sub, { title, body }) → 'sent' | 'gone' | 'failed' } */
export function createPush({ key, contact = () => 'https://localhost', fetchImpl = fetch, now = Date.now } = {}) {
  let jwk = null, making = null;
  const mine = () => (making ??= (async () => { let v = await key.get(); if (!v) { v = newPushKey(); await key.set(v); } return (jwk = JSON.parse(v)); })().catch((e) => { making = null; throw e; }));
  return {
    publicKey: async () => pub(await mine()),
    async send(sub, { title, body, ring = null, quiet = false, url = null }) { // ring: a call; it is worth nothing a minute later
      const s = readSubscription({ endpoint: sub?.endpoint, keys: sub }); if (!s) return 'gone';
      await mine();
      const part = (o) => b64(JSON.stringify(o)), t = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(s.endpoint).origin, exp: Math.floor(now() / 1000) + 12 * 3600, sub: contact() })}`;
      const sig = crypto.sign('sha256', Buffer.from(t), { key: crypto.createPrivateKey({ key: jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' });
      const r = await fetchImpl(s.endpoint, { method: 'POST', redirect: 'error', headers: { authorization: `vapid t=${t}.${b64(sig)}, k=${pub(jwk)}`, 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: ring ? '40' : '86400', urgency: 'high' }, body: encryptPush(JSON.stringify({ title: String(title).slice(0, 80), body: String(body).slice(0, 300), ...(ring ? { ring: String(ring).slice(0, 40) } : {}), ...(quiet ? { quiet: true } : {}), ...(url ? { url: String(url).slice(0, 200) } : {}) }), s), signal: AbortSignal.timeout(15_000) }).catch(() => null);
      return r?.ok ? 'sent' : r?.status === 404 || r?.status === 410 ? 'gone' : 'failed';
    },
  };
}
