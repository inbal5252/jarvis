// While his iPhone rings or he is on a call the Mac says nothing (26 December: news was spoken from the Mac while the phone rang).
import assert from 'node:assert/strict'; import test from 'node:test';
import { createCallQuiet } from '../callquiet.mjs'; import { createCallMe } from '../callme.mjs'; import { livePlayback } from '../geminilive.mjs';
import { createTailscale } from '../mobile.mjs'; import { kindOf } from '../ice.mjs';
const zz = (ms = 5) => new Promise((r) => setTimeout(r, ms));
function rig({ answers = true } = {}) {
  const x = { pushed: [], rung: [], inCall: [], quietPush: [], taken: [], busy: false, away: true, t: new Date(2026, 11, 26, 19).getTime() }, config = {};
  const tel = { on: true, ready: true, ring: ({ onAnswer }) => { let done; const result = new Promise((r) => { done = r; }); x.answer = () => { x.busy = true; onAnswer(); done('answered'); }; x.miss = () => done('missed'); return { result, cancel() {} }; } };
  x.quiet = createCallQuiet({ ringing: () => x.call.ringing(), active: () => x.busy, tell: (t) => x.inCall.push(t), push: (t) => x.quietPush.push(t) });
  x.call = createCallMe({ config, now: () => x.t, tel, push: async (m) => { x.pushed.push(m); return 1; }, speak: async (p) => { x.rung.push(p); }, away: () => x.away, idle: async () => 0, onCall: () => x.busy, tellCall: (t) => x.inCall.push(t), held: () => x.quiet.take(), taken: (id) => x.taken.push(id), limits: { lineTry: 1, from: 8, to: 22, wait: 1, away: 1, gap: 0, perDay: 9 } });
  return x;
}
const audio = { kind: 'speech', id: 's1', rate: 24000, pcm: 'AAAA' };
test('news while it rings is not for the Mac: it is said on the phone when he answers', async () => {
  const x = rig(); assert.equal(x.quiet.blocks(audio), false);
  assert.equal(x.call.worked({ title: 'Mics', line: 'I found three microphones.' }), true); await zz(); assert.equal(x.call.ringing(), true);
  assert.equal(x.quiet.blocks(audio), true); assert.equal(x.quiet.blocks({ kind: 'speech', id: 's1', end: true }), false); assert.equal(x.quiet.blocks({ kind: 'say', text: 'x' }), false);
  assert.equal(x.call.worked({ title: 'Flights', line: 'The flight is 90 dollars.' }), true); assert.equal(x.quiet.line('Your timer is done.'), true); assert.deepEqual(x.inCall, []); assert.equal(x.quiet.line('Calling your phone.'), true);
  x.answer(); await zz(20); assert.equal(x.rung.length, 1); assert.match(x.rung[0], /three microphones.*90 dollars.*timer is done/); assert.doesNotMatch(x.rung[0], /Calling your phone/);
});
test('not answered: a notification only, nothing left for the Mac to say', async () => {
  const x = rig(); x.call.worked({ title: 'Mics', line: 'I found three.' }); await zz(); assert.equal(x.quiet.line('Your timer is done.'), true); x.miss(); await zz(20);
  assert.equal(x.pushed.at(-1).body, 'Mics is done'); assert.equal(x.call.ringing(), false); x.quiet.tick(); x.quiet.tick(); assert.deepEqual(x.quietPush, ['Your timer is done.']); assert.deepEqual(x.rung, []); assert.deepEqual(x.inCall, []);
});
test('a job done while he is on the line is said there, also when he counts as home; no second ring', async () => {
  const x = rig(); x.busy = true; x.away = false;
  assert.equal(x.call.worked({ title: 'Mics', line: 'I found three.' }), true); await zz(); assert.deepEqual(x.inCall, ['I found three.']); assert.equal(x.call.ringing(), false);
  assert.equal(x.quiet.line('A reminder.'), true); assert.deepEqual(x.inCall, ['I found three.', 'A reminder.']); x.busy = false; assert.equal(x.quiet.line('A reminder.'), false); assert.equal(x.quiet.blocks(audio), false);
});
test('a “call me when it is done” rings once, and an agent that waits for him is marked as told by the ring', async () => {
  const x = rig(); await x.call.run({ kind: 'done', what: 'mics' }); assert.equal(x.call.finished('mics search'), true); assert.equal(x.call.ringing(), true); assert.equal(x.call.finished('other'), false);
  const y = rig(), c = createCallMe({ config: {}, now: () => new Date(2026, 11, 26, 19).getTime(), push: async () => 1, speak: async () => {}, away: () => true, waiting: () => [{ id: 'agent:a1', title: 'Shop' }], taken: (id) => y.taken.push(id), limits: { from: 8, to: 22, wait: 1, away: 1, gap: 0, perDay: 9, every: 5e3, times: 1 } });
  await c.tick(); assert.deepEqual(y.taken, ['agent:a1']); await c.act({ id: c.view().ring.id, do: 'decline' });
});
test('Live audio with a call’s sink goes there only, never to the speakers', () => {
  const sent = [], got = [], p = livePlayback({ emit: (m) => sent.push(m), stop: () => {}, id: 'x', muted: false, sink: (b) => got.push(b.length) });
  p.pcm(Buffer.alloc(8), 24000); p.end(); assert.deepEqual(got, [8]); assert.deepEqual(sent, []);
});
test('over the home network or not: only the way Tailscale is using now, and the iPhone’s own hotspot is not home', async () => {
  const status = { Peer: { a: { TailscaleIPs: ['100.100.1.2'], CurAddr: '192.168.1.20:41641' }, b: { TailscaleIPs: ['100.100.1.3'], CurAddr: '' }, c: { TailscaleIPs: ['100.100.1.4'], CurAddr: '172.20.10.1:5' } } };
  const ts = createTailscale({ exists: () => true, exec: (bin, args, o, cb) => cb(null, JSON.stringify(status), '') });
  assert.equal(await ts.lan('100.100.1.2'), true); for (const ip of ['100.100.1.3', '100.100.1.4', '100.100.9.9']) assert.equal(await ts.lan(ip), false, ip); assert.equal(kindOf('172.20.10.3'), 'hotspot'); assert.equal(kindOf('172.20.1.3'), 'home');
});
