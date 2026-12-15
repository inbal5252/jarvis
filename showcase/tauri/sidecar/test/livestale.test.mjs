// Gemini Live: leftovers of an earlier turn (a late turnComplete, a late audio chunk) must not leak into the next turn,
// and an empty turnComplete right after the send is a stale one. Mock WebSocket, as in livev2.test.mjs.
import assert from 'node:assert/strict';
import { GeminiLive } from '../geminilive.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function mockWS({ script }) {
  const made = [];
  class WS {
    constructor(url, opts) { this.url = url; this.opts = opts; this.sent = []; this.readyState = 0; this.l = {}; made.push(this); queueMicrotask(() => { this.readyState = 1; this.emit('open', {}); }); }
    addEventListener(t, f) { (this.l[t] ??= []).push(f); }
    emit(t, ev) { for (const f of this.l[t] ?? []) f(ev); }
    server(o) { this.emit('message', { data: JSON.stringify(o) }); }
    send(d) { const m = JSON.parse(d); this.sent.push(m); queueMicrotask(() => script(this, m)); }
    close(code = 1000) { if (this.readyState === 3) return; this.readyState = 3; this.emit('close', { code, reason: '' }); }
  }
  WS.made = made;
  return WS;
}
const say = (sock, text) => { sock.server({ serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: Buffer.from(text).toString('base64') } }] }, outputTranscription: { text } } }); };
const end = (sock) => sock.server({ serverContent: { turnComplete: true } });
const collect = async (it) => { const out = []; for await (const e of it) out.push(e); return out; };
const mk = (WS, extra = {}) => new GeminiLive({ getKey: async () => 'k', model: 'gemini-4-live', system: 's', WebSocketImpl: WS, silenceMs: 3000, ...extra });
const texts = (evs) => evs.filter((e) => e.type === 'text').map((e) => e.text).join('');
const pcms = (evs) => evs.filter((e) => e.type === 'audio').map((e) => e.pcm.toString()).join('|');

// a normal turn is unchanged
{
  const WS = mockWS({ script: (s, m) => { if (m.setup) s.server({ setupComplete: {} }); else if (m.clientContent) { say(s, 'hello'); end(s); } } });
  const live = mk(WS);
  const evs = await collect(live.turn('hi'));
  assert.equal(texts(evs), 'hello'); assert.equal(pcms(evs), 'hello');
  live.close();
}
// leftovers (a late audio chunk and turnComplete) arriving between turns do not leak into the next one
{
  let n = 0;
  const WS = mockWS({ script: (s, m) => { if (m.setup) s.server({ setupComplete: {} }); else if (m.clientContent) { n++; say(s, `answer${n}`); end(s); } } });
  const live = mk(WS);
  assert.equal(texts(await collect(live.turn('one'))), 'answer1');
  const sock = WS.made[0];
  say(sock, 'late-chunk'); end(sock); await sleep(20); // stragglers of turn one
  const evs = await collect(live.turn('two'));
  assert.equal(texts(evs), 'answer2'); assert.ok(!pcms(evs).includes('late-chunk'));
  live.close();
}
// an empty end 50 ms after the send is stale: ignored, and the real answer is delivered in THIS turn
{
  const WS = mockWS({ script: (s, m) => { if (m.setup) s.server({ setupComplete: {} }); else if (m.clientContent) { setTimeout(() => end(s), 50); setTimeout(() => { say(s, 'real'); end(s); }, 150); } } });
  const live = mk(WS);
  assert.equal(texts(await collect(live.turn('hi'))), 'real');
  live.close();
}
// two turns in a row, each with its own answer (the second reply is not consumed by the first, nor the first repeated)
{
  let n = 0;
  const WS = mockWS({ script: (s, m) => { if (m.setup) s.server({ setupComplete: {} }); else if (m.clientContent) { const k = ++n; setTimeout(() => { say(s, `a${k}`); end(s); end(s); }, 650); } } }); // a doubled end: the 2nd is a leftover
  const live = mk(WS);
  assert.equal(texts(await collect(live.turn('q1'))), 'a1');
  assert.equal(texts(await collect(live.turn('q2'))), 'a2');
  live.close();
}
// a real close between turns is kept (not swallowed): the turn reconnects instead of waiting
{
  let n = 0;
  const WS = mockWS({ script: (s, m) => { if (m.setup) s.server({ setupComplete: {} }); else if (m.clientContent) { n++; say(s, `r${n}`); end(s); } } });
  const live = mk(WS);
  await collect(live.turn('one'));
  WS.made[0].close(1011);
  assert.equal(texts(await collect(live.turn('two'))), 'r2');
  assert.equal(WS.made.length, 2);
  live.close();
}
// an interrupted end is never treated as stale
{
  const WS = mockWS({ script: (s, m) => { if (m.setup) s.server({ setupComplete: {} }); else if (m.clientContent) setTimeout(() => s.server({ serverContent: { interrupted: true } }), 20); } });
  const live = mk(WS, { staleEndMs: 5 });
  // ended at once (not waited out as stale); with nothing said it is an honest 'empty' error after the one resend
  const err = await collect(live.turn('hi')).then(() => null, (e) => e);
  assert.equal(err?.kind, 'empty');
  assert.equal(WS.made.length, 2, 'resent once');
  live.close();
}
// talk key pressed mid-answer: audioStart must not drop a finished tool result or the end of the running turn
{
  const WS = mockWS({ script: (s, m) => { if (m.setup) s.server({ setupComplete: {} }); } });
  const live = mk(WS);
  await live.audioStart();
  live.turning = true; // an answer is running (its generator is suspended at a yield)
  live.inbox.push({ t: 'toolDone', id: 'c1', r: { text: 'x' } }); live.inbox.push({ t: 'end' });
  await live.audioStart();
  assert.deepEqual(live.inbox.items.map((x) => x.t), ['toolDone', 'end']);
  live.turning = false; live.inbox.push({ t: 'audio', pcm: Buffer.alloc(2), rate: 24000 });
  await live.audioStart(); // idle: leftovers go
  assert.deepEqual(live.inbox.items.map((x) => x.t), []);
  live.close();
}
console.log('livestale ok');
