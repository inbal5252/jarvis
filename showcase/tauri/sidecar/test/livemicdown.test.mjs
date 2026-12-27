// Item 11: a take never starts on a dead Live socket, and the owner is told when Live is down. Run: npm test
import assert from 'node:assert/strict';
import { createLiveMic } from '../livemic.mjs';

const b64 = (n = 4000) => Buffer.alloc(n, 1).toString('base64');
function rig({ audioStart = async () => {}, open = true } = {}) {
  const r = { sent: [], logs: [], trouble: [], silent: 0, kinds: [], told: [], turns: 0, ended: 0, discarded: 0, open };
  r.session = {
    get open() { return r.open; },
    audioStart: () => audioStart(r),
    sendAudio: (b) => { if (!r.open) return false; r.sent.push(b.length); return true; },
    audioEnd: () => { r.ended++; }, discardAudio: () => { r.discarded++; },
  };
  r.mic = createLiveMic({ session: () => r.session, active: () => true, startTurn: () => { r.turns++; }, log: (k, d) => r.logs.push([k, d]), onDown: (why, kind) => { r.told.push(why); r.kinds.push(kind); }, onTrouble: (line) => r.trouble.push(line), onSilent: () => { r.silent++; } });
  return r;
}

// Healthy: a take sends audio and starts the turn (unchanged).
{
  const r = rig(); r.mic.begin(); r.mic.chunk(b64()); r.mic.chunk(b64());
  assert.equal(await r.mic.end({ spoke: true }), true); assert.equal(r.turns, 1); assert.equal(r.ended, 1); assert.deepEqual(r.told, []);
}
// The socket could not be opened: no turn, no audioEnd, and the owner is told (once).
{
  const r = rig({ audioStart: async () => { throw Object.assign(new Error('Gemini Live closed the connection (1011).'), { kind: 'close', live: true }); } });
  r.mic.begin(); r.mic.chunk(b64());
  assert.equal(await r.mic.end({ spoke: true }), false);
  assert.equal(r.turns, 0, 'no turn on a socket that never opened'); assert.equal(r.ended, 0);
  assert.equal(r.told.length, 1); assert.match(r.told[0], /Live/); assert.match(r.told[0], /did not hear/i);
  assert.ok(r.logs.some(([k]) => k === 'live_mic_error'));
}
// Offline: the capsule hears it as soon as the connect fails (while he is still talking), and he is told once, at the end.
{
  const r = rig({ audioStart: async () => { throw Object.assign(new Error("There is no internet connection, so I can't reach Gemini Live."), { kind: 'offline', live: true }); } });
  r.mic.begin(); r.mic.chunk(b64());
  await new Promise((res) => setTimeout(res, 5));
  assert.deepEqual(r.trouble, ['No internet connection'], 'said at once, before the take ends'); assert.deepEqual(r.told, []);
  assert.equal(await r.mic.end({ spoke: true }), false);
  assert.equal(r.trouble.length, 1, 'only once'); assert.equal(r.told.length, 1); assert.match(r.told[0], /no internet connection/i);
  assert.equal(r.turns, 0);
}
// onDown also says WHICH failure it was, so only a network failure starts the "connection is back" watch.
for (const kind of ['offline', 'key', 'limit', 'setup', 'connect']) {
  const r = rig({ audioStart: async () => { throw Object.assign(new Error('x'), { kind, live: true }); } });
  r.mic.begin(); r.mic.chunk(b64()); await r.mic.end({ spoke: true });
  assert.deepEqual(r.kinds, [kind], kind);
}
{
  const r = rig(); r.mic.begin(); r.mic.chunk(b64()); r.open = false; r.mic.chunk(b64()); await r.mic.end({ spoke: true });
  assert.deepEqual(r.kinds, ['dropped']);
}
// A take cancelled before the failure arrives stays silent.
{
  const r = rig({ audioStart: async () => { await new Promise((res) => setTimeout(res, 20)); throw Object.assign(new Error('x'), { kind: 'connect', live: true }); } });
  r.mic.begin(); r.mic.cancel();
  await new Promise((res) => setTimeout(res, 40));
  assert.deepEqual(r.trouble, []); assert.deepEqual(r.told, []);
}
// The socket dropped DURING the take (open at the start, closed at the end): no turn, told.
{
  const r = rig(); r.mic.begin(); r.mic.chunk(b64()); r.open = false; r.mic.chunk(b64());
  assert.equal(await r.mic.end({ spoke: true }), false);
  assert.equal(r.turns, 0); assert.equal(r.ended, 0); assert.equal(r.told.length, 1); assert.ok(r.logs.some(([k, d]) => k === 'live_mic_error' && d.kind === 'dropped'));
}
// A silent take is not an error and tells nobody.
{
  const r = rig(); r.mic.begin(); r.mic.chunk(b64(100));
  assert.equal(await r.mic.end({ spoke: false }), false); assert.deepEqual(r.told, []); assert.equal(r.turns, 0);
}
// A silent take (no voice, or under 0.1 s) tells the overlay at once, so its "Thinking" does not wait for an answer that is never coming.
{
  const r = rig(); r.mic.begin(); r.mic.chunk(b64(100)); await r.mic.end({ spoke: false });
  assert.equal(r.silent, 1);
  const q = rig(); q.mic.begin(); q.mic.chunk(b64(100)); await q.mic.end({ spoke: true }); // a quick tap: under 0.1 s of audio
  assert.equal(q.silent, 1);
  const real = rig(); real.mic.begin(); real.mic.chunk(b64()); real.mic.chunk(b64()); await real.mic.end({ spoke: true });
  assert.equal(real.silent, 0, 'a take that was answered is not silent');
  const c = rig(); c.mic.begin(); c.mic.cancel(); await c.mic.end({ spoke: false });
  assert.equal(c.silent, 0, 'a cancelled take already closed the capsule');
  const down = rig({ audioStart: async () => { throw Object.assign(new Error('x'), { kind: 'offline', live: true }); } }); down.mic.begin(); await down.mic.end({ spoke: false });
  assert.equal(down.silent, 0, 'a take that could not connect says so instead');
}
// The socket failed EARLY (while the owner was still holding the key): still reported when the take ends, and a cancelled take stays silent.
{
  const r = rig({ audioStart: async () => { throw Object.assign(new Error('x'), { kind: 'connect' }); } });
  r.mic.begin(); await new Promise((x) => setTimeout(x, 20)); r.mic.chunk(b64());
  assert.equal(await r.mic.end({ spoke: true }), false); assert.equal(r.turns, 0); assert.equal(r.told.length, 1);
  const c = rig({ audioStart: async () => { throw new Error('x'); } });
  c.mic.begin(); await new Promise((x) => setTimeout(x, 20)); c.mic.cancel(); assert.deepEqual(c.told, []);
}
// C-2: after a failed connect, the NEXT take reconnects (calls audioStart again) and starts its turn.
{
  let tries = 0;
  const r = rig({ audioStart: async () => { tries++; if (tries <= 2) throw Object.assign(new Error('x'), { kind: 'connect' }); } }); // the take, and its one second chance
  r.mic.begin(); r.mic.chunk(b64()); assert.equal(await r.mic.end({ spoke: true }), false);
  assert.equal(r.mic.open, false, 'the failed take is closed');
  r.mic.begin(); assert.equal(tries, 3, 'take 2 reconnects'); r.mic.chunk(b64());
  assert.equal(await r.mic.end({ spoke: true }), true); assert.equal(r.turns, 1); assert.equal(r.told.length, 1);
}
console.log('live mic down tests: passed');
