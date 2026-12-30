// Live moves to the second Gemini key when the main one hits its limit (Inbal, 30 Dec: "when usage runs out on a Gemini
// model, it should switch to the second API key"). Run: npm test
import assert from 'node:assert/strict';
import { GeminiLive } from '../geminilive.mjs';

function mockWS(script) {
  const made = [];
  class WS {
    constructor(url, opts) { this.opts = opts; this.sent = []; this.readyState = 0; this.l = {}; made.push(this); queueMicrotask(() => { this.readyState = 1; this.emit('open', {}); }); }
    addEventListener(t, f) { (this.l[t] ??= []).push(f); }
    emit(t, ev) { for (const f of this.l[t] ?? []) f(ev); }
    server(o) { this.emit('message', { data: JSON.stringify(o) }); }
    send(d) { const m = JSON.parse(d); this.sent.push(m); queueMicrotask(() => script(this, m)); }
    close(code = 1000, reason = '') { if (this.readyState === 3) return; this.readyState = 3; this.emit('close', { code, reason }); }
  }
  WS.made = made;
  return WS;
}
const keyOf = (ws) => JSON.stringify(ws.opts ?? {}).match(/"x-goog-api-key":"([^"]+)"/)?.[1];
const collect = async (it) => { const out = []; try { for await (const e of it) out.push(e); } catch (e) { out.err = e; } return out; };
const reply = (sock) => { sock.server({ serverContent: { outputTranscription: { text: 'Hello.' } } }); sock.server({ serverContent: { turnComplete: true } }); };

{ // The main key is full: the same typed request is sent again on the second key, and it answers.
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (m.clientContent?.turnComplete) return keyOf(sock) === 'main' ? sock.close(4429, 'RESOURCE_EXHAUSTED') : reply(sock);
  });
  const logs = [];
  const s = new GeminiLive({ getKey: async () => 'main', backupKey: async () => 'second', model: 'gemini-3.8-live', system: 's', WebSocketImpl: WS, frameSettleMs: 0, silenceMs: 3000, log: (k, d) => logs.push([k, d]) });
  const out = await collect(s.turn('hello there'));
  assert.equal(out.err, undefined, String(out.err?.message));
  assert.deepEqual(WS.made.map(keyOf), ['main', 'second']);
  assert.ok(out.some((e) => e.type === 'text'), 'the second key answered');
  assert.ok(logs.some(([k, d]) => k === 'live_key' && d.lane === 'backup'));
  // The next request stays on the second key (the main one rests).
  await collect(s.turn('and again'));
  assert.equal(keyOf(WS.made.at(-1)), 'second');
  s.close?.();
}
{ // No second key saved: the usual "rate limiting" message, nothing else tried.
  const WS = mockWS((sock, m) => { if (m.setup) return sock.server({ setupComplete: {} }); if (m.clientContent?.turnComplete) sock.close(4429, 'RESOURCE_EXHAUSTED'); });
  const s = new GeminiLive({ getKey: async () => 'main', model: 'gemini-3.8-live', system: 's', WebSocketImpl: WS, frameSettleMs: 0, silenceMs: 3000 });
  const out = await collect(s.turn('hello'));
  assert.match(String(out.err?.message), /rate limiting/);
  assert.ok(WS.made.every((w) => keyOf(w) === 'main'));
  s.close?.();
}
console.log('livekeys ok');
process.exit(0);
