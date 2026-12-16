// Wi-Fi off or flaky: Live's connect is bounded (token fetch, handshakes, one resume retry, all in one budget), says so
// at once when the network is plainly gone, and never keeps a socket that opened after it gave up. Run: npm test
import assert from 'node:assert/strict';
import { GeminiLive, dnsProbe } from '../geminilive.mjs';

class WS { // a socket that never opens, or opens when told
  static made = [];
  constructor(url) { this.url = url; this.readyState = 0; this.l = {}; WS.made.push(this); }
  addEventListener(t, f) { (this.l[t] ??= []).push(f); }
  emit(t, ev) { for (const f of this.l[t] ?? []) f(ev); }
  send() {}
  close() { this.readyState = 3; this.closed = true; }
}
const mk = (extra = {}) => new GeminiLive({ getKey: async () => 'KEY', model: 'gemini-3.8-live', WebSocketImpl: WS, connectMs: 60, connectBudgetMs: 250, ...extra });
const time = async (p) => { const t = Date.now(); let err = null; try { await p; } catch (e) { err = e; } return { err, ms: Date.now() - t }; };

// 1. Everything hangs: the handshake never completes and the token fetch ignores its signal. It still ends, inside the budget.
{
  WS.made.length = 0;
  const s = mk({ fetchImpl: () => new Promise(() => {}) });
  const { err, ms } = await time(s.connect());
  assert.ok(err?.live, 'a message that can be shown as it is');
  assert.equal(err.kind, 'connect');
  assert.match(err.message, /internet/i);
  assert.ok(ms < 700, `bounded: ${ms} ms`);
  assert.ok(WS.made.every((w) => w.closed), 'no socket is left open');
}
// 2. A token fetch that honours its signal fails at connectMs (not at the budget).
{
  WS.made.length = 0;
  const s = mk({ connectMs: 80, connectBudgetMs: 2000, fetchImpl: (url, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(Object.assign(new Error('timed out'), { name: 'TimeoutError' })))) });
  const { err, ms } = await time(s.connect());
  assert.equal(err?.kind, 'connect');
  assert.ok(ms < 1000, `${ms} ms: ~2 x connectMs, not the 2 s budget`);
}
// 3. A socket that opens only after the connect gave up is closed at once and never kept as the session's socket.
{
  WS.made.length = 0;
  const s = mk({ connectMs: 1000, connectBudgetMs: 80, fetchImpl: () => new Promise(() => {}) });
  const { err } = await time(s.connect());
  assert.equal(err?.kind, 'connect');
  for (const w of WS.made) { w.readyState = 1; w.emit('open', {}); }
  assert.equal(s.ws, null, 'the late socket is not adopted');
  assert.ok(WS.made.every((w) => w.closed));
}
// 4. Offline (the probe says no network): fails at once with its own kind, opens no socket, asks no server.
{
  WS.made.length = 0;
  let fetched = 0;
  const s = mk({ probe: async () => false, fetchImpl: async () => { fetched++; } });
  const { err, ms } = await time(s.connect());
  assert.equal(err?.kind, 'offline'); assert.match(err.message, /no internet connection/i);
  assert.ok(ms < 100, `${ms} ms`);
  assert.equal(WS.made.length, 0); assert.equal(fetched, 0);
  // and the mic's start (audioStart) rejects the same way, with the mic flag cleared
  const r = await time(s.audioStart());
  assert.equal(r.err?.kind, 'offline'); assert.equal(s.micOn, false);
}
// 5. A probe that throws or says yes does not block the connect (it ends at the budget here: nothing answers).
{
  const s = mk({ probe: async () => { throw new Error('x'); }, fetchImpl: () => new Promise(() => {}) });
  assert.equal((await time(s.connect())).err?.kind, 'connect');
}
// 6. The abort of a caller's signal still stops a connect, and an aborted turn's signal does not close an open socket later.
{
  WS.made.length = 0;
  const ac = new AbortController();
  const s = mk({ connectMs: 1000, connectBudgetMs: 3000, fetchImpl: () => new Promise(() => {}) });
  const p = time(s.connect(ac.signal));
  setTimeout(() => ac.abort(), 30);
  const { err, ms } = await p;
  assert.ok(err && ms < 500, `${ms} ms`);
}
{
  WS.made.length = 0;
  const ac = new AbortController();
  const s = mk({ connectMs: 1000, connectBudgetMs: 3000 });
  const p = s.connect(ac.signal);
  await new Promise((r) => setTimeout(r, 10));
  const w = WS.made[0]; w.readyState = 1; w.emit('open', {});
  await new Promise((r) => setTimeout(r, 10));
  w.emit('message', { data: JSON.stringify({ setupComplete: {} }) });
  await p;
  ac.abort(); // the turn that started it is stopped: the session's socket stays
  assert.equal(w.closed, undefined, 'an open socket is not closed by the old signal');
  s.close();
}
// 7. A connect attempt that was given up on never closes a newer connection: its stale chain stops before touching the socket.
{
  WS.made.length = 0;
  const s = mk({ connectMs: 1000, connectBudgetMs: 3000 });
  const live = new WS('wss://x'); live.readyState = 1; s.ws = live;
  const ac = new AbortController(); ac.abort();
  const { err } = await time(s.connectOnce(ac.signal, true));
  assert.ok(err, 'the stale attempt stops');
  assert.equal(live.closed, undefined, 'the newer socket is still open');
  assert.equal(s.ws, live);
}
// The probe itself: false only for the lookup failures Wi-Fi off gives; a slow or odd answer is "unknown" (true).
assert.equal(await dnsProbe('h', 50, async () => 'ok')(), true);
assert.equal(await dnsProbe('h', 50, async () => { throw Object.assign(new Error('x'), { code: 'ENOTFOUND' }); })(), false);
assert.equal(await dnsProbe('h', 50, async () => { throw Object.assign(new Error('x'), { code: 'EAI_AGAIN' }); })(), false);
assert.equal(await dnsProbe('h', 50, async () => { throw Object.assign(new Error('x'), { code: 'EWEIRD' }); })(), true);
assert.equal(await dnsProbe('h', 30, () => new Promise(() => {}))(), true, 'slow DNS: not "offline"');
console.log('liveconnect tests: passed');
