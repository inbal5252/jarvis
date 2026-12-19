// A turnComplete of the tool-call segment that lands right after a fast tool's response must not end the take.
import assert from 'node:assert/strict';
import { GeminiLive } from '../geminilive.mjs';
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
  WS.made = made; return WS;
}
const collect = async (it) => { const out = []; for await (const e of it) out.push(e); return out; };
const audio = (sock) => sock.server({ serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: Buffer.alloc(4).toString('base64') } }] } } });
const WS = mockWS((sock, m) => {
  if (m.setup) return sock.server({ setupComplete: {} });
  if (m.clientContent?.turnComplete) return sock.server({ toolCall: { functionCalls: [{ id: 'a', name: 'noop', args: {} }] } });
  if (m.toolResponse) {
    sock.server({ serverContent: { turnComplete: true } }); // the stale end, right after the response
    setTimeout(() => { audio(sock); sock.server({ serverContent: { outputTranscription: { text: 'Done it.' } } }); sock.server({ serverContent: { turnComplete: true } }); }, 20);
  }
});
const s = new GeminiLive({ getKey: async () => 'k', model: 'gemini-3.8-live', system: 's', WebSocketImpl: WS });
const ev = await collect(s.turn('do it', { runTool: async () => ({ text: 'ok' }) }));
assert.equal(ev.filter((e) => e.type === 'text').map((e) => e.text).join(''), 'Done it.');
assert.ok(ev.some((e) => e.type === 'audio'));
s.close();
console.log('fastend ok');
