// Six times in the log (16 to 22 Dec): after a quiet spell the old line was refused, the retry opened a new one, and rotateSoon() closed that one 0.2 s later.
import assert from 'node:assert/strict';
import { GeminiLive } from '../geminilive.mjs';
import { createLiveMic } from '../livemic.mjs';
const made = [];
class WS {
  constructor() { this.sent = []; this.readyState = 0; this.l = {}; this.n = made.push(this); setTimeout(() => { if (this.readyState) return; this.readyState = 1; this.emit('open', {}); }, 20); }
  addEventListener(t, f) { (this.l[t] ??= []).push(f); }
  emit(t, ev) { for (const f of this.l[t] ?? []) f(ev); }
  server(o) { if (this.readyState === 1) this.emit('message', { data: JSON.stringify(o) }); }
  send(d) { const m = JSON.parse(d); this.sent.push(m); if (m.setup) { this.early = 0; if (m.setup.sessionResumption?.handle) return setTimeout(() => this.close(1008), 10); setTimeout(() => { this.ready = true; this.server({ setupComplete: {} }); }, 400); } else if (!this.ready) this.early++; }
  close(code = 1000) { if (this.readyState === 3) return; this.readyState = 3; this.emit('close', { code, reason: '' }); }
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const run = async (age) => {
  made.length = 0; const logs = [], told = []; let turns = 0;
  const s = new GeminiLive({ getKey: async () => 'k', model: 'gemini-4-live', system: 's', WebSocketImpl: WS, manualActivity: true, log: (k) => logs.push(k), frames: { on: () => true, frame: async () => ({ mimeType: 'image/jpeg', data: 'x' }) } });
  s.handle = 'old'; s.handleAt = Date.now() - age; s.history = [{ user: 'a', model: 'b' }]; s.active = Date.now();
  const mic = createLiveMic({ session: () => s, active: () => true, startTurn: () => { turns++; }, log: (k) => logs.push(k), onDown: (w) => told.push(w) });
  mic.begin(); const t = setInterval(() => { mic.chunk(Buffer.alloc(3200).toString('base64')); s.syncFrames(); }, 50);
  await wait(900); clearInterval(t); const ok = await mic.end({ spoke: true }); await wait(300);
  const r = { ok, turns, told, logs, sockets: made.length, early: made.map((w) => w.early), open: s.open, live: made.filter((w) => w.readyState === 1).length }; s.close(); return r;
};
{ // the old line is refused: one retry, never closed by another, and nothing sent before it is ready
  const r = await run(60_000);
  assert.deepEqual([r.ok, r.turns, r.told.length], [true, 1, 0], JSON.stringify(r)); assert.equal(r.sockets, 2, 'the refused one and its retry, no third'); assert.ok(!r.logs.includes('live_take_resent'), 'his words went straight through');
  assert.equal(r.early.reduce((a, b) => a + b, 0), 0, 'nothing is sent before the line is set up'); assert.equal(r.live, 1);
}
{ // a line quiet for longer than Google keeps it: not even tried, so the first word costs one connection
  const r = await run(20 * 60_000); assert.equal(r.sockets, 1); assert.ok(!r.logs.includes('live_resume_failed')); assert.equal(r.ok, true);
}
console.log('liverace ok');
