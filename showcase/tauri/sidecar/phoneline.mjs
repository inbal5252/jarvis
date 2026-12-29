// Real phone calls between Jarvis and his iPhone, free: Jarvis has a line of his own at sip.linphone.org, and the free Linphone app on the iPhone rings like
// for any call (Lock Screen, ringtone, Bluetooth). No phone number and nothing to pay; both sides need the internet. What is said goes the same way as in
// the phone app's own call (mobile.mjs), so everything that needs his OK there needs it here too: nothing is ever approved by a spoken yes on the line.
import crypto from 'node:crypto';
import { createIce } from './ice.mjs';
import { createSilero, weightBuffer } from './silero.mjs';
import { createSip } from './sip.mjs';
import { createSrtp, keyLine, newKey, readKey } from './srtp.mjs';
import { createOpus } from './opus.mjs';
import { wavOf } from './mobile.mjs';

const TONE = 101;
/** The offer, or the answer to `other`. */
export function writeSdp({ ice, key, other = null, tag = 1 }) {
  const { ip, port } = ice.address, m = other ? /^m=audio \d+ (\S+) (.+)$/m.exec(other) : null, pt = other ? opusIn(other) : 96, tel = other ? Number(/^a=rtpmap:(\d+) telephone-event\/48000/mi.exec(other)?.[1] ?? /^a=rtpmap:(\d+) telephone-event/mi.exec(other)?.[1] ?? NaN) : TONE, mid = other ? /^a=mid:(\S+)/m.exec(audioOf(other))?.[1] : 'as', group = other ? /^a=group:BUNDLE [^\r\n]*/m.exec(other)?.[0] && mid : mid, /* one way for the sound and its reports: without the group Linphone wants a second port for the reports, and never finishes its search for the way */ hold = other ? /^a=(sendonly|inactive|recvonly)\r?$/m.exec(audioOf(other))?.[1] : null, id = Date.now();
  return [
    'v=0', `o=jarvis ${ice.origin?.() ?? `${id} ${id}`} IN IP4 ${ip}`, 's=Jarvis', `c=IN IP4 ${ip}`, 't=0 0', ...(group ? [`a=group:BUNDLE ${mid}`] : []),
    ...(other ? rest(other).before : []), `m=audio ${port} ${m?.[1] ?? 'RTP/SAVP'} ${[pt, ...(Number.isFinite(tel) ? [tel] : [])].join(' ')}`,
    `a=rtpmap:${pt} opus/48000/2`, `a=fmtp:${pt} useinbandfec=1; maxplaybackrate=48000`, ...(Number.isFinite(tel) ? [`a=rtpmap:${tel} telephone-event/${other && /telephone-event\/8000/i.test(other) && !/telephone-event\/48000/i.test(other) ? 8000 : 48000}`] : []), 'a=ptime:20',
    ...(mid ? [`a=mid:${mid}`] : []), ...(group ? [`a=extmap:${midExt(other) ?? 1} ${MID_URI}`] : []), ...(!other || /^a=rtcp-mux/m.test(audioOf(other)) ? ['a=rtcp-mux'] : []), keyLine(key, tag), ...ice.lines(), `a=${{ sendonly: 'recvonly', recvonly: 'sendonly', inactive: 'inactive' }[hold] ?? 'sendrecv'}`,
    ...(other ? rest(other).after : []), '',
  ].join('\r\n');
}
const parts = (sdp) => sdp.split(/^(?=m=)/m), audioOf = (sdp) => parts(sdp).find((x) => x.startsWith('m=audio')) ?? '';
const rest = (sdp) => { const l = parts(sdp).filter((x) => x.startsWith('m=')), i = l.findIndex((x) => x.startsWith('m=audio')), no = (x) => x.split(/\r?\n/)[0].replace(/^(m=\S+) \d+/, '$1 0'); return { before: l.slice(0, i).map(no), after: l.slice(i + 1).map(no) }; }; // a camera or anything else: refused, the voice stays
/** With BUNDLE, Linphone sorts the sound by a label (RFC 8843) in each packet. Without it every packet is thrown away: Jarvis was silent on 24 December, 18:53. */
export const MID_URI = 'urn:ietf:params:rtp-hdrext:sdes:mid';
export const midExt = (sdp) => { const m = new RegExp(`^a=extmap:(\\d+)(?:/\\w+)? ${MID_URI}`, 'mi').exec(audioOf(sdp ?? '')); return m ? Number(m[1]) : null; };
/** The label for this side's packets: { id, mid } when the other side's description bundles, else null. */
export const labelOf = (sdp) => (/^a=group:BUNDLE /m.test(sdp ?? '') ? { id: midExt(sdp) ?? 1, mid: /^a=mid:(\S+)/m.exec(audioOf(sdp))?.[1] ?? 'as' } : null);
export const opusIn = (sdp) => { const n = /^a=rtpmap:(\d+) opus\/48000/mi.exec(audioOf(sdp))?.[1]; return n ? Number(n) : null; };

/** 24 (or 16, 8, 48) kHz → 48 kHz, a straight line between samples and a little smoothing. */
export function to48(pcm, rate) { const x = new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + (pcm.byteLength & ~1))); if (rate === 48000) return x; const k = 48000 / rate, n = Math.floor(x.length * k), out = new Int16Array(n); for (let i = 0; i < n; i++) { const p = i / k, a = Math.floor(p), f = p - a; out[i] = Math.round(x[a] * (1 - f) + (x[a + 1] ?? x[a]) * f); } return out; }
/** 48 → 16 kHz: a short low-pass filter, then every third sample. */
export function createDown() {
  const T = 33, w = Float32Array.from({ length: T }, (_, i) => { const n = i - 16, s = n === 0 ? 1 / 3 : Math.sin(Math.PI * n / 3) / (Math.PI * n); return s * (0.54 + 0.46 * Math.cos(Math.PI * n / 16)); }); let tail = new Float32Array(T - 1), phase = 0;
  return (x) => { const a = new Float32Array(tail.length + x.length); a.set(tail); for (let i = 0; i < x.length; i++) a[tail.length + i] = x[i] / 32768; const out = []; let i = phase; for (; i + T <= a.length; i += 3) { let s = 0; for (let j = 0; j < T; j++) s += w[j] * a[i + j]; out.push(s); } phase = i - (a.length - (T - 1)); tail = a.slice(a.length - (T - 1)); return Float32Array.from(out); };
}

/** Cuts what is heard into sentences. push(Float32Array at 16 kHz); onSpeech(ms so far) while he talks; onEnd(Int16Array) when he stops. */
export function createCutter({ vad = createSilero(weightBuffer()), quiet = 700, min = 200, most = 30_000, onSpeech = () => {}, onEnd = () => {} } = {}) {
  const STEP = 32; let box = new Float32Array(0), pre = [], kept = [], on = false, voiced = 0, still = 0;
  const clear = () => { kept = []; on = false; voiced = still = 0; };
  return {
    push(x) {
      const a = new Float32Array(box.length + x.length); a.set(box); a.set(x, box.length); let i = 0;
      for (; i + 512 <= a.length; i += 512) {
        const s = a.slice(i, i + 512), p = vad.step(s), talk = p > (on ? .3 : .5);
        if (talk) { voiced += STEP; still = 0; if (!on) { on = true; kept = pre; pre = []; } } else still += STEP;
        if (on) { kept.push(s); if (talk) onSpeech(voiced); if (still >= quiet || kept.length * STEP >= most) { const said = voiced >= min ? kept : null; clear(); if (said) { const out = new Int16Array(said.length * 512); said.forEach((c, k) => { for (let j = 0; j < 512; j++) out[k * 512 + j] = Math.max(-32768, Math.min(32767, c[j] * 32767)); }); onEnd(out); } } }
        else { pre.push(s); if (pre.length > 12) pre.shift(); }
      }
      box = a.slice(i);
    }, reset() { clear(); pre = []; box = new Float32Array(0); vad.reset(); },
  };
}

/** The RTP header extension that carries the label: 0xBEDE, one-byte elements, padded to 32 bits. */
export function labelBytes(l) { if (!l) return null; const m = Buffer.from(String(l.mid)).subarray(0, 16), n = Math.ceil((1 + m.length) / 4), b = Buffer.alloc(4 + n * 4); b.writeUInt16BE(0xbede, 0); b.writeUInt16BE(n, 2); b[4] = (l.id << 4) | (m.length - 1); m.copy(b, 5); return b; }
/** The sound of one call. play(pcm, rate) queues his voice; clear() stops it at once; onAudio(Float32Array 16 kHz) is what the iPhone sends. */
export function createMedia({ ice, onAudio = () => {}, makeOpus = createOpus, now = () => performance.now() }) {
  const opus = makeOpus(), down = createDown(), ssrc = crypto.randomBytes(4).readUInt32BE(), silence = new Int16Array(960); let out = null, into = null, pt = 96, tag = null, seq = crypto.randomInt(1, 30000), ts = crypto.randomInt(1, 1e9), queue = [], timer = null, next = 0, playing = false, held = false, got = 0, lost = 0, last = -1, lastAt = 0, left = new Int16Array(0), first = true, flowing = false, ended = false, since = 0, soft = false, late = 0, worst = 0, beats = 0;
  // A little of his voice is gathered before it goes out, and again when it runs dry mid-sentence: the live voice comes in bursts at about the pace he speaks,
  // and sent the moment it came every short wait was a hole in a word (24 December, 20:08: "choppy, like skipping words"). End of a sentence: no wait.
  const LEAD = 15, LEAD_MS = 450;
  function packet() {
    if (!flowing && queue.length && (ended || queue.length >= LEAD || now() - since >= LEAD_MS)) flowing = true;
    let x = silence, real = false; if (flowing && queue.length && !held) { x = queue.shift(); real = true; if (soft) x = x.map((v) => v >> 1); } playing = real || queue.length > 0;
    if (flowing && !queue.length) { flowing = false; if (ended) ended = false; since = now(); }
    if (out && ice.ready) { const body = opus.encode(x), h = Buffer.alloc(tag ? 12 + tag.length : 12); h[0] = tag ? 0x90 : 0x80; if (tag) tag.copy(h, 12); h[1] = pt | (first ? 0x80 : 0); h.writeUInt16BE(seq & 0xffff, 2); h.writeUInt32BE(ts >>> 0, 4); h.writeUInt32BE(ssrc, 8); first = false; ice.send(out.protect(Buffer.concat([h, body]))); } seq++; ts += 960;
  }
  const beat = () => { const t = now(), d = t - next; if (beats++ > 5 && d > 60) { late++; worst = Math.max(worst, Math.round(d)); } let n = 0; while (next <= t && n++ < 10) { packet(); next += 20; } if (t - next > 400) next = t; timer = setTimeout(beat, Math.max(1, next - now())); };
  return {
    start({ key, theirs, type, label = null }) { out = createSrtp(key); into = createSrtp(theirs); pt = type; tag = labelBytes(label); if (!timer) { next = now(); beat(); } },
    retune(theirs, label) { if (theirs) into = createSrtp(theirs); if (label !== undefined) tag = labelBytes(label); },
    packet(b, r) {
      if (!into || b.length < 13 || (b[1] >= 192 && b[1] <= 223)) return; const p = into.open(b); if (!p) return; ice.heardFrom(r); lastAt = Date.now(); if ((p[1] & 127) !== pt) return; got++; const s = p.readUInt16BE(2); if (last >= 0) { const d = (s - last) & 0xffff; if (d > 0x8000) return; if (d > 1 && d < 50) { lost += d - 1; onAudio(new Float32Array(Math.min(5, d - 1) * 320)); } } last = s;
      let n = 12 + (p[0] & 15) * 4; if (p[0] & 16) n += 4 + p.readUInt16BE(n + 2) * 4; const end = p[0] & 32 ? p.length - p[p.length - 1] : p.length; if (end > n) onAudio(down(opus.decode(p.subarray(n, end))));
    },
    play(pcm, rate) { if (!queue.length && !flowing) since = now(); ended = false; const x = to48(pcm, rate), a = new Int16Array(left.length + x.length); a.set(left); a.set(x, left.length); let i = 0; for (; i + 960 <= a.length; i += 960) queue.push(a.slice(i, i + 960)); left = a.slice(i); },
    hold(on) { held = !!on; }, duck(on) { soft = !!on; }, finish() { if (left.length) { const f = new Int16Array(960); f.set(left); queue.push(f); left = new Int16Array(0); } ended = true; }, clear() { queue = []; left = new Int16Array(0); held = false; soft = false; flowing = false; ended = false; },
    get talking() { return queue.length > 0 || playing; }, get heardAt() { return lastAt; }, get stats() { return { got, lost, late, worst }; },
    close() { clearTimeout(timer); timer = null; queue = []; try { opus.close(); } catch { /* gone */ } },
  };
}
const beep = (hz, ms) => { const n = Math.round(48 * ms); return Buffer.from(Int16Array.from({ length: n }, (_, i) => 3200 * Math.sin(2 * Math.PI * hz * i / 48000) * Math.min(1, i / 240, (n - i) / 240)).buffer); };

export const SECRET = 'line-password';
/** "Name", "sip:name@sip.linphone.org" → "name@sip.linphone.org", or null */
export function readAddress(t) { const s = String(t ?? '').trim().replace(/^sips?:/i, '').replace(/[;?].*$/, '').toLowerCase(), m = /^([a-z0-9][a-z0-9._+-]{0,63})(?:@([a-z0-9.-]+\.[a-z]{2,}))?$/.exec(s); return m ? `${m[1]}@${m[2] ?? 'sip.linphone.org'}` : null; }

/**
 * createPhoneLine({ config, save, secrets, attach(sink) → { hear(wav), interrupt(), detach() }, begin({ mine }) , onIncoming(), changed, log })
 *   config.line: { on, mine: his Linphone address, jarvis: Jarvis's } ; the password is in the key store
 *   ring({ onAnswer }) → { result: Promise<'answered' | 'declined' | 'missed' | 'busy' | 'failed' | 'offline'>, cancel() }
 */
export function createPhoneLine({ config, save = () => {}, secrets, attach, read = async () => null, onIncoming = () => {}, onOver = () => {}, changed = () => {}, log = () => {}, sipOptions = {}, iceOptions = {}, maxMs = 30 * 60_000, silentMs = 25_000 }) {
  let sip = null, call = null, why = null; const cfg = () => config.line ?? {}, one = () => cfg().mine && cfg().mine === cfg().jarvis;
  function talk(dialog, ice, media) { // a call that is up, whoever started it
    const t0 = Date.now(); let barge = 0, over = false, say = Promise.resolve(); const me = call = { dialog, ice, media, at: t0 }, sink = attach({ sound: ({ pcm, rate, end, turn = null }) => { if (over) return; if (turn != null) { if (turn === me.drop) return; me.turn = turn; } if (pcm) media.play(pcm, rate); if (end) media.finish(); }, tell: (t) => { say = say.then(async () => { if (over) return; let any = false; const r = await read(String(t), (pcm, rate) => { if (!over) { any = true; media.play(pcm, rate); } }).catch(() => null); if (over) return; if (r?.pcm) { any = true; media.play(r.pcm, r.rate); } if (any) media.finish(); }); }, hangUp: () => me.stop('goodbye') });
    // Hold output after 320 ms of confirmed speech. The 20 ms RTP clock sends silence on the next packet, while recognition
    // decides whether to discard the old answer or resume it. Short coughs never reach the threshold.
    let paused = 0, pauseT = null, lastVoice = 0;
    const goOn = () => { clearTimeout(pauseT); if (!paused) return; paused = 0; media.hold(false); };
    const guardPause = () => { if (!paused) return; if (Date.now() - lastVoice < 1500) { pauseT = setTimeout(guardPause, 1500); pauseT.unref?.(); } else goOn(); };
    const cutter = createCutter({ onSpeech: (ms) => {
      if (media.talking && !paused && ms - barge >= 320) {
        paused = Date.now(); lastVoice = paused; media.hold(true); log('line', { event: 'barge_hold', voicedMs: ms - barge });
        clearTimeout(pauseT); pauseT = setTimeout(guardPause, 6000); pauseT.unref?.();
      }
      if (paused) lastVoice = Date.now();
      if (!media.talking) barge = ms;
    },
      onEnd: (pcm) => {
        barge = 0; const was = paused; if (!was) { media.play(beep(760, 70), 48000); media.finish(); }
        void Promise.resolve(sink.hear(wavOf(Buffer.from(pcm.buffer)), { cut: !!was })).then((r) => { if (!was || paused !== was) return; log('line', { event: 'barge_result', words: !!r?.words, heldMs: Date.now() - was }); if (r?.words) { clearTimeout(pauseT); paused = 0; media.clear(); me.drop = me.turn; } else goOn(); }, () => goOn());
      } });
    me.audio = (x) => cutter.push(x);
    const guard = setInterval(() => { const t = Date.now(); if (t - t0 > maxMs) me.stop('long'); else if (t - (media.heardAt || t0) > silentMs) me.stop('lost'); }, 2000); guard.unref?.();
    me.stop = (reason = 'here') => { if (over) return; over = true; clearInterval(guard); const s = media.stats; dialog.hangUp(); sink.detach(); media.close(); ice.close(); if (call === me) call = null; log('line', { event: 'over', why: reason, s: Math.round((Date.now() - t0) / 1000), path: ice.path ?? 'direct', got: s.got, lost: s.lost, late: s.late, worst: s.worst }); changed(); onOver(); };
    dialog.onEnd = (x) => me.stop(x === 'there' ? 'he' : x); changed(); return me;
  }
  async function setUp() { let me = null, way = () => {}; const media = {}, ice = await createIce({ log, ...iceOptions, onWay: () => way(), onPacket: (b, r) => media.it?.packet(b, r) }).open(); media.it = createMedia({ ice, onAudio: (x) => me?.audio?.(x) }); return { ice, media: media.it, key: newKey(), bind: (m) => { me = m; }, onWay: (f) => { way = f; } }; }
  const tune = (s, sdp, offered) => { const theirs = readKey(sdp), pt = opusIn(sdp); if (!theirs || pt == null) return null; s.ice.remote(sdp, offered); s.media.start({ key: s.key, theirs: theirs.key, type: pt, label: labelOf(sdp) }); s.theirs = theirs.key.toString('hex'); return theirs; };
  const reoffer = (s) => (sdp) => { const theirs = readKey(sdp); if (!theirs) return null; s.ice.remote(sdp, false); s.media.retune(null, labelOf(sdp)); if (theirs.key.toString('hex') !== s.theirs) { s.theirs = theirs.key.toString('hex'); s.media.retune(theirs.key); } return writeSdp({ ice: s.ice, key: s.key, other: sdp, tag: theirs.tag }); };
  async function incoming(d) {
    if (call || ringing) { d.refuse(); return; } const s = await setUp().catch(() => null); if (!s || d.over) { s?.media.close(); s?.ice.close(); d.refuse(480, 'Temporarily Unavailable'); return; }
    const theirs = d.offer ? tune(s, d.offer, false) : null; if (!theirs) { log('line', { event: 'no_match' }); d.refuse(488, 'Not Acceptable Here'); s.media.close(); s.ice.close(); return; }
    d.onOffer = reoffer(s); d.accept(writeSdp({ ice: s.ice, key: s.key, other: d.offer, tag: theirs.tag })); log('line', { event: 'answered', by: 'jarvis' }); s.bind(talk(d, s.ice, s.media)); onIncoming();
  }
  let ringing = null;
  const line = {
    async start() {
      await line.stop(); const c = cfg(); if (!c.on || !c.mine || !c.jarvis) return false; const pass = await Promise.resolve(secrets.get(SECRET)).catch(() => null); if (!pass) return false; const [user, domain] = c.jarvis.split('@');
      sip = createSip({ user, domain, pass, name: 'Jarvis', register: !one(), log, mayCall: (a) => a === cfg().mine, onCall: (d) => { void incoming(d); }, onState: (st, w) => { why = w; changed(); }, ...sipOptions }); void sip.start(); return true;
    },
    async stop() { const s = sip; sip = null; call?.stop?.('off'); ringing?.cancel('cancelled'); if (s) await s.stop(); },
    /** Saves and signs in. password only when it is given; → { ok, say } */
    async set({ mine, jarvis, password } = {}) {
      const a = readAddress(mine ?? cfg().mine), b = readAddress(jarvis ?? cfg().jarvis); if (!a) return { ok: false, say: 'Your phone address is missing or has a character I can’t use.' }; if (!b) return { ok: false, say: 'My phone address is missing or has a character I can’t use.' };
      if (password) await secrets.set(SECRET, String(password)); else if (!(await Promise.resolve(secrets.get(SECRET)).catch(() => null))) return { ok: false, say: 'The password of my phone account is missing.' };
      config.line = { on: true, mine: a, jarvis: b }; save(); await line.start(); for (let i = 0; i < 60 && ['connecting', 'off'].includes(sip?.state ?? 'off'); i++) await new Promise((r) => setTimeout(r, 200)); changed();
      return sip?.state === 'on' ? { ok: true, say: one() ? 'Connected. I can ring you now. To ring me too, I need an account of my own.' : 'Connected. I can ring you, and the call button rings me.' } : { ok: false, say: sip?.state === 'refused' ? 'The phone service did not accept my name or password. Check both and try again.' : 'I could not reach the phone service. Check the internet and try again.' };
    },
    async off() { config.line = { ...cfg(), on: false }; save(); await line.stop(); await Promise.resolve(secrets.set(SECRET, '')).catch(() => {}); changed(); return { ok: true, say: 'Off. Calls go through the Jarvis app again.' }; },
    view: () => ({ on: !!cfg().on, state: sip?.state ?? 'off', why, mine: cfg().mine ?? null, jarvis: cfg().jarvis ?? null, one: !!one(), busy: !!call, since: call?.at ?? null, href: sip?.state === 'on' && !one() ? `sip-linphone:${cfg().jarvis}` : null }),
    get ready() { return !!cfg().on && sip?.state === 'on'; }, get busy() { return !!call; }, get ringing() { return !!ringing; }, hangUp: () => { call?.stop?.('goodbye'); },
    ring({ ms = 45_000, onAnswer = () => {} } = {}) {
      let c = null, stopped = null; const me = ringing = { cancel: (w = 'cancelled') => { stopped = w; c?.cancel(w); } };
      me.result = (async () => {
        if (!line.ready) return 'offline'; if (call) return 'busy'; const s = await setUp(), shut = () => { s.media.close(); s.ice.close(); }; if (stopped) { shut(); return stopped; }
        c = sip.call(cfg().mine, writeSdp({ ice: s.ice, key: s.key }), { ms }); log('line', { event: 'ringing' }); const r = await c.result; if (!r.ok) { shut(); log('line', { event: 'not_answered', why: r.why, code: r.code, rang: c.rang }); return r.why === 'missed' && !c.rang ? 'failed' : r.why; }
        s.onWay(() => { void r.dialog.reoffer(writeSdp({ ice: s.ice, key: s.key })).then((sdp) => { const theirs = sdp ? readKey(sdp) : null; if (!theirs) return; s.ice.remote(sdp, true); s.media.retune(null, labelOf(sdp)); if (theirs.key.toString('hex') !== s.theirs) { s.theirs = theirs.key.toString('hex'); s.media.retune(theirs.key); } }).catch(() => {}); });
        if (!tune(s, r.sdp, true)) { r.dialog.hangUp(); shut(); log('line', { event: 'no_match' }); return 'failed'; }
        r.dialog.onOffer = reoffer(s); log('line', { event: 'answered', by: 'him' }); s.bind(talk(r.dialog, s.ice, s.media)); onAnswer(); return 'answered';
      })().catch((e) => { log('line', { event: 'error', error: String(e?.message ?? e).slice(0, 80) }); return 'failed'; }).finally(() => { if (ringing === me) ringing = null; }); return me;
    },
  };
  return line;
}
