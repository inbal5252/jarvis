// Push-to-talk on Gemini Live: automatic voice detection off, activityStart/activityEnd mark the take, answers made before the
// take ended are dropped, an abort never cuts a take in flight, and each turn logs one live_turn line.
import assert from 'node:assert/strict';
import { GeminiLive } from '../geminilive.mjs';

const pcm = (n) => Buffer.alloc(n * 2, 1);
function mockWS(script) {
  const made = [];
  class WS {
    constructor(url, opts) { this.url = url; this.sent = []; this.readyState = 0; this.l = {}; made.push(this); queueMicrotask(() => { this.readyState = 1; this.emit('open', {}); }); }
    addEventListener(t, f) { (this.l[t] ??= []).push(f); }
    emit(t, ev) { for (const f of this.l[t] ?? []) f(ev); }
    server(o) { this.emit('message', { data: JSON.stringify(o) }); }
    send(d) { const m = JSON.parse(d); this.sent.push(m); queueMicrotask(() => script(this, m)); }
    close(code = 1000) { if (this.readyState === 3) return; this.readyState = 3; this.emit('close', { code, reason: '' }); }
  }
  WS.made = made;
  return WS;
}
const audioMsg = (n) => ({ serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: Buffer.alloc(n).toString('base64') } }] } } });
const answer = (sock, n, said) => { sock.server(audioMsg(n)); sock.server({ serverContent: { outputTranscription: { text: said } } }); sock.server({ serverContent: { turnComplete: true } }); };
const collect = async (it) => { const out = []; for await (const e of it) out.push(e); return out; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const happy = (sock, m) => { if (m.setup) return sock.server({ setupComplete: {} }); if (m.realtimeInput?.activityEnd || m.realtimeInput?.audioStreamEnd) answer(sock, 4, 'Hi.'); };
const mk = (WS, extra = {}) => new GeminiLive({ getKey: async () => 'k', model: 'gemini-3.8-live', system: 's', WebSocketImpl: WS, ...extra });

// The setup turns automatic detection off (push-to-talk), unless manualActivity is false.
{
  const WS = mockWS(happy), s = mk(WS);
  await s.audioStart();
  assert.deepEqual(WS.made[0].sent[0].setup.realtimeInputConfig, { automaticActivityDetection: { disabled: true } });
  s.close();
  const WS2 = mockWS(happy), s2 = mk(WS2, { manualActivity: false });
  await s2.audioStart();
  assert.equal(WS2.made[0].sent[0].setup.realtimeInputConfig, undefined);
  s2.close();
}

// activityStart once, then the audio; audioEnd sends activityEnd and no audioStreamEnd; a second take starts again.
{
  const WS = mockWS(happy), s = mk(WS);
  await s.audioStart();
  assert.equal(s.sendAudio(pcm(10)), true); s.sendAudio(pcm(10));
  s.audioEnd(); s.audioEnd(); // a second end with no activity running sends nothing
  await sleep(5);
  const rt = WS.made[0].sent.slice(1).map((m) => Object.keys(m.realtimeInput)[0]);
  assert.deepEqual(rt, ['activityStart', 'audio', 'audio', 'activityEnd']);
  s.sendAudio(pcm(10));
  assert.deepEqual(Object.keys(WS.made[0].sent.at(-2).realtimeInput), ['activityStart']);
  s.close();
}

// Automatic mode is unchanged: no activity messages, audioStreamEnd at the end.
{
  const WS = mockWS(happy), s = mk(WS, { manualActivity: false });
  await s.audioStart(); s.sendAudio(pcm(10)); s.audioEnd();
  assert.deepEqual(WS.made[0].sent.slice(1).map((m) => Object.keys(m.realtimeInput)[0]), ['audio', 'audioStreamEnd']);
  s.close();
}

// A socket rotated mid-take starts its activity again on the next chunk.
{
  const WS = mockWS(happy), s = mk(WS);
  await s.audioStart(); s.sendAudio(pcm(10));
  await s.connect(); // a fresh socket
  s.sendAudio(pcm(10));
  assert.deepEqual(WS.made[1].sent.slice(1).map((m) => Object.keys(m.realtimeInput)[0]), ['activityStart', 'audio']);
  s.close();
}

// An answer that arrived before the take ended is not delivered to the audio turn; one after it is.
{
  const WS = mockWS((sock, m) => { if (m.setup) return sock.server({ setupComplete: {} }); if (m.realtimeInput?.activityEnd) answer(sock, 8, 'Real answer.'); });
  const s = mk(WS), logs = [];
  s.log = (k, d) => logs.push([k, d]);
  await s.audioStart(); s.sendAudio(pcm(10));
  answer(WS.made[0], 2, 'Early guess.'); // the model jumped in mid-take
  await sleep(10);
  s.audioEnd();
  const ev = await collect(s.turn(null, { audio: true }));
  assert.equal(ev.filter((e) => e.type === 'text').map((e) => e.text).join(''), 'Real answer.');
  assert.deepEqual(ev.filter((e) => e.type === 'audio').map((e) => e.pcm.length), [8]);
  s.close();
  // one diagnostic line per turn, no text in it
  const l = logs.filter(([k]) => k === 'live_turn');
  assert.equal(l.length, 1);
  assert.deepEqual(Object.keys(l[0][1]).sort(), ['audio', 'ended', 'firstMs', 'got', 'interrupted', 'kind', 'ms', 'replyChars', 'said', 'tools']);
  assert.equal(l[0][1].ended, 'end'); assert.equal(l[0][1].audio, true); assert.equal(l[0][1].got, true); assert.equal(l[0][1].tools, 0);
  assert.ok(typeof l[0][1].firstMs === 'number');
  assert.ok(!JSON.stringify(l).includes('Real answer'));
}

// Abort mid-take does not close the socket (and the take's activity goes on).
{
  const WS = mockWS(happy), s = mk(WS);
  await s.audioStart(); s.sendAudio(pcm(10));
  const ac = new AbortController();
  setTimeout(() => ac.abort(), 15);
  assert.deepEqual(await collect(s.turn(null, { audio: true, signal: ac.signal })), []);
  assert.equal(WS.made[0].readyState, 1);
  assert.equal(s.act, true);
  s.close();
}

// A failed turn is logged once with its kind.
{
  const WS = mockWS((sock, m) => { if (m.setup) sock.server({ setupComplete: {} }); });
  const s = mk(WS, { silenceMs: 20 }), logs = [];
  s.log = (k, d) => logs.push([k, d]);
  await assert.rejects(collect(s.turn('hi')), /stopped answering/);
  const l = logs.filter(([k]) => k === 'live_turn');
  assert.equal(l.length, 1);
  assert.equal(l[0][1].ended, 'silence'); assert.equal(l[0][1].kind, 'silence'); assert.equal(l[0][1].firstMs, null);
}

// The order seen in the real log: an old request is aborted (a new take interrupts it) right after audioStart, and again
// between audioEnd and the new turn. Neither may close the socket the take is streaming into.
{
  const WS = mockWS((sock, m) => { if (m.setup) return sock.server({ setupComplete: {} }); if (m.realtimeInput?.activityEnd) setTimeout(() => answer(sock, 8, 'Answer to the new take.'), 40); }); // the model takes a moment, as it does
  const s = mk(WS);
  await s.audioStart(); // the socket is open (as after an earlier turn)
  const old = new AbortController();
  const oldTurn = collect(s.turn('older question', { signal: old.signal })); // still waiting for its answer
  await sleep(10);
  await s.audioStart(); s.sendAudio(pcm(10)); // the new take begins...
  old.abort(); // ...and the interrupt of the old request lands right after audioStart
  await oldTurn;
  assert.equal(WS.made.length, 1); assert.equal(WS.made[0].readyState, 1, 'abort right after audioStart keeps the socket');
  s.sendAudio(pcm(10)); // the take goes on into the same socket
  s.audioEnd();
  const old2 = new AbortController();
  const oldTurn2 = collect(s.turn('another old one', { signal: old2.signal }));
  await sleep(5); old2.abort(); await oldTurn2; // abort between audioEnd and the new turn
  assert.equal(WS.made[0].readyState, 1, 'abort between audioEnd and the new turn keeps the socket');
  const ev = await collect(s.turn(null, { audio: true }));
  assert.equal(WS.made.length, 1);
  assert.equal(ev.filter((e) => e.type === 'text').map((e) => e.text).join(''), 'Answer to the new take.');
  assert.deepEqual(WS.made[0].sent.slice(1).filter((m) => m.realtimeInput).map((m) => Object.keys(m.realtimeInput)[0]), ['activityStart', 'audio', 'audio', 'activityEnd']);
  s.close();
}

// A take that ended on a socket that is gone: say so at once (not 45 s of silence), and log it.
{
  const WS = mockWS(happy), logs = [];
  const s = mk(WS, { log: (k, d) => logs.push([k, d]) });
  await s.audioStart(); s.sendAudio(pcm(10)); s.audioEnd();
  WS.made[0].close(1006); // the server dropped it before the turn started
  await sleep(5);
  await assert.rejects(collect(s.turn(null, { audio: true })), (e) => e.live && e.kind === 'lost_take' && e.message === 'I lost that, please say it again.');
  assert.deepEqual(logs.filter(([k]) => k === 'live_guard'), [['live_guard', { kind: 'lost_take' }]]);
  assert.equal(WS.made.length, 1, 'no new socket was opened to wait for nothing');
  s.close();
}
console.log('livemanual ok');
