// A take Live cannot make out used to leave "Thinking" up for the whole 45 s silence limit. Now a spoken take that gets no
// sign of an answer at all (no words heard, no audio, no text, no tool) within the first-response time ends as "unclear";
// any message from the server (his words as heard, a thought) restarts that clock, and a real long answer is untouched.
import assert from 'node:assert/strict';
import { GeminiLive } from '../geminilive.mjs';

const pcm = (n) => Buffer.alloc(n * 2, 1);
function mockWS(script) {
  const made = [];
  class WS {
    constructor() { this.sent = []; this.readyState = 0; this.l = {}; made.push(this); queueMicrotask(() => { this.readyState = 1; this.emit('open', {}); }); }
    addEventListener(t, f) { (this.l[t] ??= []).push(f); }
    emit(t, ev) { for (const f of this.l[t] ?? []) f(ev); }
    server(o) { this.emit('message', { data: JSON.stringify(o) }); }
    send(d) { const m = JSON.parse(d); this.sent.push(m); queueMicrotask(() => script(this, m)); }
    close(code = 1000) { if (this.readyState === 3) return; this.readyState = 3; this.emit('close', { code, reason: '' }); }
  }
  WS.made = made;
  return WS;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const audioMsg = (n) => ({ serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: Buffer.alloc(n).toString('base64') } }] } } });
const collect = async (it) => { const out = []; for await (const e of it) out.push(e); return out; };
const mk = (WS, extra = {}) => new GeminiLive({ getKey: async () => 'k', model: 'gemini-3.8-live', system: 's', WebSocketImpl: WS, firstResponseMs: 120, silenceMs: 600, ...extra });
const take = async (s) => { await s.audioStart(); s.sendAudio(pcm(10)); s.audioEnd(); };
const time = async (p) => { const t = Date.now(); let err = null, out = null; try { out = await p; } catch (e) { err = e; } return { err, out, ms: Date.now() - t }; };
const quiet = (sock, m) => { if (m.setup) sock.server({ setupComplete: {} }); }; // hears the take and says nothing

// 1. Nothing at all: "unclear" at the first-response time, not "silence" at 45 s; the socket stays (the conversation goes on).
{
  const WS = mockWS(quiet), s = mk(WS);
  await take(s);
  const { err, ms } = await time(collect(s.turn(null, { audio: true })));
  assert.equal(err?.kind, 'unclear'); assert.ok(err.live);
  assert.match(err.message, /didn't catch that/i);
  assert.ok(ms >= 100 && ms < 450, `${ms} ms`);
  assert.equal(WS.made[0].readyState, 1, 'the session is not torn down');
  s.close();
}
// 2. His words arrive at 70 ms (inside the window) and then the model is slow: no "unclear" (he was heard); the normal silence limit applies.
{
  const WS = mockWS(quiet), s = mk(WS, { silenceMs: 400 });
  await take(s);
  setTimeout(() => WS.made[0].server({ serverContent: { inputTranscription: { text: 'open the dictionary' } } }), 70);
  const { err, ms } = await time(collect(s.turn(null, { audio: true })));
  assert.equal(err?.kind, 'silence', 'heard, then nothing for the long limit');
  assert.ok(ms >= 380, `${ms} ms: it did not give up at the first-response time`);
  s.close();
}
// 3. Real thinking: his words, then an answer after 300 ms (longer than the first-response time): fine.
{
  const WS = mockWS(quiet), s = mk(WS);
  await take(s);
  setTimeout(() => WS.made[0].server({ serverContent: { inputTranscription: { text: 'hello' } } }), 50);
  setTimeout(() => { const w = WS.made[0]; w.server(audioMsg(4)); w.server({ serverContent: { outputTranscription: { text: 'Hi.' }, turnComplete: true } }); }, 350);
  const { err, out } = await time(collect(s.turn(null, { audio: true })));
  assert.equal(err, null);
  assert.ok(out.some((e) => e.type === 'audio') && out.some((e) => e.type === 'heard'));
  s.close();
}
// 4. Any sign of life restarts the clock: the model is thinking (a thought part: a native-audio model with no transcript yet) at 90 ms,
// the answer comes at 200 ms (110 ms later: past the 120 ms window counted from the start of the turn, inside it counted from the thought).
{
  const WS = mockWS(quiet), s = mk(WS);
  await take(s);
  setTimeout(() => WS.made[0].server({ serverContent: { modelTurn: { parts: [{ text: 'let me think', thought: true }] } } }), 90);
  setTimeout(() => { const w = WS.made[0]; w.server(audioMsg(4)); w.server({ serverContent: { outputTranscription: { text: 'Hi.' }, turnComplete: true } }); }, 200);
  const { err } = await time(collect(s.turn(null, { audio: true })));
  assert.equal(err, null, 'a thought from the model is a sign of life');
  s.close();
}
// 4b. Without any sign of life the same 200 ms is too long (so the test above really tests the restart).
{
  const WS = mockWS(quiet), s = mk(WS);
  await take(s);
  setTimeout(() => { const w = WS.made[0]; w.server(audioMsg(4)); w.server({ serverContent: { outputTranscription: { text: 'Hi.' }, turnComplete: true } }); }, 200);
  assert.equal((await time(collect(s.turn(null, { audio: true })))).err?.kind, 'unclear');
  s.close();
}
// 5. A typed turn is not an audio turn: only the long silence limit applies to it.
{
  const WS = mockWS(quiet), s = mk(WS, { silenceMs: 300 });
  const { err, ms } = await time(collect(s.turn('hi')));
  assert.equal(err?.kind, 'silence'); assert.ok(ms >= 280, `${ms} ms`);
  s.close();
}
// 6. After an "unclear", the next take works on the same socket.
{
  const WS = mockWS((sock, m) => { quiet(sock, m); if (m.realtimeInput?.activityEnd && sock.sent.filter((x) => x.realtimeInput?.activityEnd).length === 2) { sock.server(audioMsg(4)); sock.server({ serverContent: { outputTranscription: { text: 'Yes?' }, turnComplete: true } }); } });
  const s = mk(WS);
  await take(s);
  assert.equal((await time(collect(s.turn(null, { audio: true })))).err?.kind, 'unclear');
  await take(s);
  const r = await time(collect(s.turn(null, { audio: true })));
  assert.equal(r.err, null); assert.ok(r.out.some((e) => e.type === 'text'));
  assert.equal(WS.made.length, 1, 'one socket throughout');
  s.close();
}
console.log('liveunclear tests: passed');
