// A small telephone (SIP, RFC 3261) for one line: signs in, rings one person, and is rung by that person. Built for the free sip.linphone.org service and the
// Linphone app on his iPhone, which shows the call like any other call, also on the Lock Screen. The sound itself is in phoneline.mjs, ice.mjs and srtp.mjs.
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import tls from 'node:tls';

// Free services whose server has another name, for when DNS can't be asked.
const KNOWN_HOSTS = { 'sip2sip.info': 'proxy.sipthor.net' };
const rnd = (n = 6) => crypto.randomBytes(n).toString('hex'), SHORT = { v: 'via', f: 'from', t: 'to', i: 'call-id', m: 'contact', l: 'content-length', c: 'content-type', k: 'supported' };
export function parseSip(text) {
  const cut = text.indexOf('\r\n\r\n'), lines = text.slice(0, cut < 0 ? undefined : cut).replace(/\r\n[ \t]+/g, ' ').split('\r\n'), first = lines.shift() ?? '', h = {};
  for (const l of lines) { const i = l.indexOf(':'); if (i < 1) continue; const k = l.slice(0, i).trim().toLowerCase(); (h[SHORT[k] ?? k] ??= []).push(l.slice(i + 1).trim()); }
  const s = /^SIP\/2\.0 (\d{3}) ?(.*)$/.exec(first), r = s ? null : /^([A-Z]+) (\S+) SIP\/2\.0$/.exec(first); if (!s && !r) return null;
  return { status: s ? Number(s[1]) : 0, reason: s?.[2] ?? '', method: r?.[1] ?? /^\d+ ([A-Z]+)/.exec(h.cseq?.[0] ?? '')?.[1] ?? '', uri: r?.[2] ?? '', h, body: cut < 0 ? '' : text.slice(cut + 4), get: (k) => h[k]?.[0] ?? '' };
}
export const uriOf = (v) => /<([^>]+)>/.exec(v)?.[1] ?? String(v).split(';')[0].trim(), tagIn = (v) => /;tag=([^;>\s]+)/.exec(v)?.[1] ?? null;
/** "sip:Name@Host;x=y" → "name@host" */
export const who = (v) => { const m = /sips?:([^@;>]+)@([^;>:\s]+)/i.exec(v); return m ? `${decodeURIComponent(m[1])}@${m[2]}`.toLowerCase() : ''; };
const splitTop = (v) => v.split(/,(?=\s*<)/).map((x) => x.trim());

/** The answer to a digest question, with MD5 or SHA-256, whichever the server offers. */
export function digest(challenge, { user, pass, method, uri, nc = 1, cnonce = rnd(8) }) {
  const f = {}; for (const m of challenge.replace(/^Digest\s+/i, '').matchAll(/(\w+)=(?:"([^"]*)"|([^,\s]+))/g)) f[m[1].toLowerCase()] = m[2] ?? m[3];
  const algo = (f.algorithm ?? 'MD5').toUpperCase(), name = { MD5: 'md5', 'SHA-256': 'sha256' }[algo]; if (!name) return null; const H = (s) => crypto.createHash(name).update(s).digest('hex');
  const qop = (f.qop ?? '').split(',').map((x) => x.trim()).includes('auth') ? 'auth' : null, n = String(nc).padStart(8, '0'), a1 = H(`${user}:${f.realm}:${pass}`), a2 = H(`${method}:${uri}`), response = qop ? H(`${a1}:${f.nonce}:${n}:${cnonce}:${qop}:${a2}`) : H(`${a1}:${f.nonce}:${a2}`);
  return `Digest username="${user}", realm="${f.realm}", nonce="${f.nonce}", uri="${uri}", response="${response}", algorithm=${algo}${f.opaque ? `, opaque="${f.opaque}"` : ''}${qop ? `, qop=${qop}, nc=${n}, cnonce="${cnonce}"` : ''}`;
}

/**
 * createSip({ user, pass, domain, name, mayCall(address) -> bool, onCall(call), onState(state, why) })
 *   states: 'connecting' | 'on' | 'refused' | 'offline'. register: false rings out only (his own account used for both sides must not answer itself).
 * call(to, sdp) → { result: Promise<{ ok, sdp } | { ok: false, why: 'declined' | 'missed' | 'busy' | 'offline' | 'failed', code }>, cancel(), hangUp(), onEnd }
 */
export function createSip({ user, pass, domain = 'sip.linphone.org', host = null, port = null, plain = false, tlsOptions = {}, name = 'Jarvis', register = true, mayCall = () => false, onCall = () => {}, onState = () => {}, log = () => {}, expires = 600, beat = 28_000, silent = 150_000, answer = 10_000 }) {
  const me = `sip:${user}@${domain}`, scheme = plain ? 'tcp' : 'tls', wait = new Map(), dialogs = new Map(), callId = `${rnd(10)}@jarvis`; let sock = null, buf = Buffer.alloc(0), state = 'off', want = false, back = 1000, regTimer = null, pingTimer = null, retry = null, cseq = 1, up = null, lastIn = 0, asking = false;
  const set = (s, why = null) => { if (state === s) return; state = s; log('line', { event: s, ...(why ? { why } : {}) }); try { onState(s, why); } catch { /* only for the screen */ } };
  const contact = () => `<sip:${user}@${sock?.localAddress?.replace(/^::ffff:/, '') ?? '127.0.0.1'}:${sock?.localPort ?? 0};transport=${scheme}>`, via = (branch) => `SIP/2.0/${scheme.toUpperCase()} ${sock?.localAddress?.replace(/^::ffff:/, '') ?? '127.0.0.1'}:${sock?.localPort ?? 0};rport;branch=${branch}`;
  const write = (l, body = '') => { if (!sock?.writable) return false; sock.write(`${l.filter(Boolean).join('\r\n')}\r\nContent-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`); return true; };
  const ALLOW = 'Allow: INVITE, ACK, CANCEL, BYE, UPDATE, INFO, OPTIONS';

  // Where the server of another free service is (sip2sip.info is served by proxy.sipthor.net): its DNS says (SRV), as the standard asks; sip.linphone.org is itself.
  let found = null, finding = false;
  async function where() {
    if (host || plain || domain === 'sip.linphone.org') return { host: host ?? domain, port: port ?? (plain ? 5060 : 5061) };
    if (found) return found; let f = null;
    try { const r = await Promise.race([dns.resolveSrv(`_sips._tcp.${domain}`), new Promise((_, no) => { setTimeout(no, 3000).unref?.(); })]); const b = [...r].sort((x, y) => x.priority - y.priority || y.weight - x.weight)[0]; if (b?.name) f = { host: b.name.replace(/\.$/, ''), port: b.port || 5061 }; } catch { /* no SRV: the known ones, then the domain itself */ }
    return (found = f ?? { host: KNOWN_HOSTS[domain] ?? domain, port: port ?? 5061 });
  }
  function connect() {
    if (!want || sock || finding) return up; clearTimeout(retry); set('connecting'); buf = Buffer.alloc(0); finding = true;
    up = where().then((to) => new Promise((res) => {
      finding = false; if (!want) return res(false);
      // The certificate may name the service (sip2sip.info) or the server it lives on (proxy.sipthor.net): either is it.
      const same = (_n, cert) => { const a = tls.checkServerIdentity(domain, cert); return a && to.host !== domain ? tls.checkServerIdentity(to.host, cert) : a; };
      let opened = 0, got = 0; const s = plain ? net.connect({ host: to.host, port: to.port }) : tls.connect({ host: to.host, port: to.port, servername: domain, minVersion: 'TLSv1.2', checkServerIdentity: same, ...tlsOptions }); sock = s; s.setKeepAlive(true, 30_000); s.setTimeout(15_000, () => { if (state === 'connecting') s.destroy(); });
      s.once(plain ? 'connect' : 'secureConnect', () => { opened = Date.now(); lastIn = Date.now(); clearInterval(pingTimer); 
        // Empty lines keep the way through the router open. Linphone's server does not answer them, so silence proves nothing: after a while it is asked something it must
        // answer (the sign-in again), and only without that answer is the line dead. (Taking silence for an answer cut the line every 112 seconds on 24 December.)
        pingTimer = setInterval(() => { s.write('\r\n\r\n'); if (asking || Date.now() - lastIn < silent || state !== 'on' || !register) return; asking = true; void signIn(expires, answer).finally(() => { asking = false; }); }, beat); pingTimer.unref?.(); if (register) void signIn(); else set('on'); res(true); });
      s.on('data', (d) => { lastIn = Date.now(); got += d.length; feed(d); }); s.on('error', (e) => { log('line', { event: 'net', code: String(e?.code ?? 'error').slice(0, 40) }); });
      s.on('close', () => { if (sock !== s) return; sock = null; clearInterval(pingTimer); clearTimeout(regTimer); for (const [, w] of wait) w({ status: 0, method: '', h: {}, get: () => '', body: '' }); wait.clear(); res(false); if (!want) return; if (opened) log('line', { event: 'closed', ms: Date.now() - opened, got, signedIn: state === 'on' });
        // Waits longer each time, until a sign-in has worked: a line that opens and is shut at once was tried every second (24 December from 19:00, 50 times a minute),
        // and a server that is asked that often stops letting him in. Only a working sign-in starts the waits over.
        set('offline'); retry = setTimeout(connect, back); retry.unref?.(); back = Math.min(back * 2, 120_000); });
    })); return up;
  }
  function feed(d) {
    buf = Buffer.concat([buf, d]); if (buf.length > 262_144) { sock?.destroy(); return; }
    for (;;) { let i = 0; while (buf[i] === 13 || buf[i] === 10) i++; if (i) buf = buf.subarray(i); const e = buf.indexOf('\r\n\r\n'); if (e < 0) return; const head = buf.toString('utf8', 0, e), n = Number(/^(?:content-length|l)\s*:\s*(\d+)/im.exec(head)?.[1] ?? 0); if (buf.length < e + 4 + n) return; const m = parseSip(`${head}\r\n\r\n${buf.toString('utf8', e + 4, e + 4 + n)}`); buf = buf.subarray(e + 4 + n); if (m) { try { m.status ? answered(m) : asked(m); } catch (err) { log('line', { event: 'bad_message', error: String(err?.message ?? err).slice(0, 80) }); } } }
  }
  const answered = (m) => { const b = /branch=([^;,\s]+)/.exec(m.get('via'))?.[1]; const w = wait.get(b); if (w) w(m); else if (m.method === 'INVITE' && m.status >= 200 && m.status < 300) dialogs.get(m.get('call-id'))?.ok2?.(m); };
  /** One request, answered: signs it when the server asks. on(m): every answer below 200 too. */
  function ask(method, uri, lines, { body = '', type = null, on = () => {}, seq, ms = 32_000, sent = () => {} } = {}) {
    return new Promise((res) => {
      let n = seq, tries = 0, t = null;
      const go = (auth) => { const branch = `z9hG4bK${rnd(8)}`; const arm = (x) => { clearTimeout(t); t = setTimeout(() => { wait.delete(branch); res({ status: 408, h: {}, get: () => '', body: '' }); }, x); t.unref?.(); };
        wait.set(branch, (m) => { if (m.status && m.status < 200) { if (method === 'INVITE') arm(150_000); on(m); return; } clearTimeout(t); wait.delete(branch);
          if (method === 'INVITE' && m.status >= 300) write([`ACK ${uri} SIP/2.0`, `Via: ${via(branch)}`, 'Max-Forwards: 70', ...lines.filter((l) => /^(?:From|Call-ID|Route):/i.test(l)), `To: ${m.get('to')}`, `CSeq: ${n} ACK`]);
          const c = m.h?.['www-authenticate'] ?? m.h?.['proxy-authenticate']; if ((m.status === 401 || m.status === 407) && c && tries++ < 2) { const best = c.find((x) => /SHA-256/i.test(x) && !/SHA-256-sess/i.test(x)) ?? c[0], d = digest(best, { user, pass, method, uri }); if (d) { n++; go(`${m.status === 401 ? 'Authorization' : 'Proxy-Authorization'}: ${d}`); return; } }
          res({ ...m, get: m.get, seq: n }); });
        sent({ branch, seq: n }); if (!write([`${method} ${uri} SIP/2.0`, `Via: ${via(branch)}`, 'Max-Forwards: 70', ...lines, `CSeq: ${n} ${method}`, auth, 'User-Agent: Jarvis', type && `Content-Type: ${type}`], body)) { wait.delete(branch); res({ status: 0, h: {}, get: () => '', body: '' }); return; } arm(ms); };
      go(null);
    });
  }
  const regTag = rnd();
  async function signIn(sec = expires, ms = 32_000) {
    clearTimeout(regTimer); const on = sock, r = await ask('REGISTER', `sip:${domain}`, [`From: "${name}" <${me}>;tag=${regTag}`, `To: <${me}>`, `Call-ID: ${callId}`, `Contact: ${contact()}`, `Expires: ${sec}`, ALLOW], { seq: cseq, ms }); cseq = (r.seq ?? cseq) + 1; if (!want || !sec) return; if (r.status === 408 && on && on === sock) { on.destroy(); return; } // no answer at all: a new line
    if (r.status >= 200 && r.status < 300) { back = 1000; set('on'); const got = Number(/;expires=(\d+)/i.exec(r.h.contact?.find((c) => c.includes(user)) ?? '')?.[1] ?? r.get('expires')) || sec; regTimer = setTimeout(signIn, Math.max(30, got * .8) * 1000); regTimer.unref?.(); }
    else if (r.status === 401 || r.status === 403 || r.status === 404 || r.status === 407) set('refused', String(r.status)); // the name or the password: his to fix, so not tried again and again
    else { set('offline', String(r.status)); regTimer = setTimeout(signIn, 30_000); regTimer.unref?.(); }
  }
  /** What both kinds of call share once they are up. */
  function dialog({ id, local, remote, target, route, seq }) {
    const d = { over: false, onEnd: () => {}, onOffer: null, remote, local, end(why) { if (d.over) return; d.over = true; dialogs.delete(id); try { d.onEnd(why); } catch { /* theirs */ } },
      hangUp() { if (d.over) return; const uri = d.target; void ask('BYE', uri, [`From: ${d.local}`, `To: ${d.remote}`, `Call-ID: ${id}`, ...d.route.map((r) => `Route: ${r}`)], { seq: ++d.seq, ms: 5000 }); d.end('here'); },
      /** The same call described anew (the way for the sound was chosen): → his answer's description, or null when he keeps the old one. */
      async reoffer(sdp) {
        if (d.over) return null; const m = await ask('INVITE', d.target, [`From: ${d.local}`, `To: ${d.remote}`, `Call-ID: ${id}`, `Contact: ${contact()}`, ALLOW, ...d.route.map((r) => `Route: ${r}`)], { seq: ++d.seq, body: sdp, type: 'application/sdp', ms: 10_000 });
        d.seq = Math.max(d.seq, m.seq ?? 0); if (!(m.status >= 200 && m.status < 300)) { log('line', { event: 'way_kept', code: m.status }); return null; } const c = m.get('contact'); if (c) d.target = uriOf(c); d.ack(m); d.mine = sdp; return m.body || null;
      },
      ack(m) { write([`ACK ${d.target} SIP/2.0`, `Via: ${via(`z9hG4bK${rnd(8)}`)}`, 'Max-Forwards: 70', ...d.route.map((r) => `Route: ${r}`), `From: ${d.local}`, `To: ${d.remote}`, `Call-ID: ${id}`, `CSeq: ${/^\d+/.exec(m.get('cseq'))?.[0] ?? d.seq} ACK`]); }, target, route, seq };
    dialogs.set(id, d); return d;
  }
  const reply = (m, code, reason, { to = null, extra = [], body = '', type = null } = {}) => write([`SIP/2.0 ${code} ${reason}`, ...m.h.via.map((v) => `Via: ${v}`), ...(m.h['record-route'] ?? []).map((r) => `Record-Route: ${r}`), `From: ${m.get('from')}`, `To: ${to ?? m.get('to')}`, `Call-ID: ${m.get('call-id')}`, `CSeq: ${m.get('cseq')}`, ...extra, type && `Content-Type: ${type}`], body);
  function asked(m) {
    const id = m.get('call-id'), d = dialogs.get(id);
    if (m.method === 'ACK') { d?.acked?.(m); return; }
    if (m.method === 'CANCEL') { reply(m, 200, 'OK'); d?.cancelled?.(); return; }
    if (m.method === 'BYE') { reply(m, d ? 200 : 481, d ? 'OK' : 'No such call'); d?.end('there'); return; }
    if (m.method === 'OPTIONS') { reply(m, 200, 'OK', { extra: [ALLOW, 'Accept: application/sdp'] }); return; }
    if (d && (m.method === 'INVITE' || m.method === 'UPDATE') && tagIn(m.get('to'))) { // the same call with a new way for the sound, or on hold
      const c = m.get('contact'); if (c) d.target = uriOf(c); const sdp = m.body && d.onOffer ? d.onOffer(m.body) : null; reply(m, 200, 'OK', { extra: [`Contact: ${contact()}`, ALLOW], ...(sdp || m.method === 'INVITE' ? { body: sdp ?? d.mine ?? '', type: 'application/sdp' } : {}) }); return;
    }
    if (m.method === 'INFO' && d) { reply(m, 200, 'OK'); return; }
    if (m.method === 'INVITE') {
      if (d) { reply(m, 482, 'Loop Detected'); return; }
      const from = who(m.get('from')); if (!mayCall(from)) { log('line', { event: 'stranger' }); reply(m, 403, 'Forbidden', { to: `${m.get('to')};tag=${rnd()}` }); return; }
      const to = `${m.get('to')};tag=${rnd()}`; reply(m, 100, 'Trying'); reply(m, 180, 'Ringing', { to, extra: [`Contact: ${contact()}`] });
      const n = dialog({ id, local: to, remote: m.get('from'), target: uriOf(m.get('contact')), route: (m.h['record-route'] ?? []).flatMap(splitTop), seq: 1 }); let done = false, again = null; const stop = () => { clearTimeout(again); again = null; };
      n.cancelled = () => { if (done) return; done = true; reply(m, 487, 'Request Terminated', { to }); n.end('cancelled'); }; n.acked = stop;
      n.accept = (sdp) => { if (done) return false; done = true; n.mine = sdp; let gap = 500, t0 = Date.now(); const say = () => { reply(m, 200, 'OK', { to, extra: [`Contact: ${contact()}`, ALLOW], body: sdp, type: 'application/sdp' }); if (Date.now() - t0 > 30_000) { n.hangUp(); return; } again = setTimeout(say, gap); again.unref?.(); gap = Math.min(4000, gap * 2); }; say(); return true; };
      n.refuse = (code = 486, why = 'Busy Here') => { if (done) return; done = true; reply(m, code, why, { to }); n.end('refused'); };
      n.offer = m.body; onCall(n); return;
    }
    reply(m, m.method === 'NOTIFY' || m.method === 'MESSAGE' ? 200 : 405, 'OK', { to: tagIn(m.get('to')) ? null : `${m.get('to')};tag=${rnd()}` });
  }
  return {
    get state() { return state; }, get address() { return `${user}@${domain}`; },
    start() { want = true; return connect(); },
    async stop() { want = false; clearTimeout(retry); clearTimeout(regTimer); for (const d of [...dialogs.values()]) d.hangUp(); if (sock && register && state === 'on') await Promise.race([signIn(0), new Promise((r) => setTimeout(r, 1500))]); clearInterval(pingTimer); sock?.destroy(); sock = null; set('off'); },
    call(to, sdp, { ms = 45_000 } = {}) {
      const uri = `sip:${to}`, id = `${rnd(10)}@jarvis`, from = `"${name}" <${me}>;tag=${rnd()}`; let now = null, rang = false, cancelled = null, d = null, finished = false, timer = null; const c = { onEnd: () => {}, hangUp: () => d?.hangUp(), get rang() { return rang; }, get dialog() { return d; } };
      c.cancel = (why = 'cancelled') => { if (finished || cancelled) return; cancelled = why; if (now) write([`CANCEL ${uri} SIP/2.0`, `Via: ${via(now.branch)}`, 'Max-Forwards: 70', `From: ${from}`, `To: <${uri}>`, `Call-ID: ${id}`, `CSeq: ${now.seq} CANCEL`]); };
      c.result = (async () => {
        if (!sock) await Promise.race([connect(), new Promise((r) => setTimeout(r, 8000))]); if (!sock) return { ok: false, why: 'offline', code: 0 };
        timer = setTimeout(() => c.cancel('missed'), ms); timer.unref?.();
        const ack = (m, seq) => { const target = uriOf(m.get('contact')) || uri, route = (m.h['record-route'] ?? []).flatMap(splitTop).reverse(); write([`ACK ${target} SIP/2.0`, `Via: ${via(`z9hG4bK${rnd(8)}`)}`, 'Max-Forwards: 70', ...route.map((r) => `Route: ${r}`), `From: ${from}`, `To: ${m.get('to')}`, `Call-ID: ${id}`, `CSeq: ${seq} ACK`]); return { target, route }; };
        const m = await ask('INVITE', uri, [`From: ${from}`, `To: <${uri}>`, `Call-ID: ${id}`, `Contact: ${contact()}`, ALLOW], { seq: 1, body: sdp, type: 'application/sdp', ms: 20_000, sent: (x) => { now = x; }, on: (x) => { if (x.status === 180 || x.status === 183 || x.status === 110) { if (!rang) log('line', { event: 'rings' }); rang = true; } } });
        finished = true; clearTimeout(timer);
        if (m.status >= 200 && m.status < 300) { const seq = m.seq, w = ack(m, seq); d = dialog({ id, local: from, remote: m.get('to'), target: w.target, route: w.route, seq }); d.mine = sdp; d.onEnd = (x) => c.onEnd(x); d.ok2 = (x) => { if (tagIn(x.get('to')) === tagIn(d.remote)) d.ack(x); }; if (cancelled) { d.hangUp(); return { ok: false, why: cancelled, code: 487 }; } return { ok: true, sdp: m.body, dialog: d }; }
        return { ok: false, code: m.status, why: cancelled ?? (m.status === 603 || m.status === 486 || m.status === 600 ? (rang ? 'declined' : 'busy') : m.status === 408 || m.status === 480 || m.status === 487 ? 'missed' : m.status === 0 ? 'offline' : 'failed') };
      })(); return c;
    },
  };
}
