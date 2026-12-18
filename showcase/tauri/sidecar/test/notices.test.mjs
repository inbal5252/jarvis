// N3/N4 sidecar side: opaque ids, validation, fallback when the shell cannot show a notification. Run: npm test
import assert from 'node:assert/strict';
const { createNotices } = await import('../notices.mjs');
let t = 1_000_000; const sent = [];
const N = createNotices({ send: (m) => sent.push(m), enabled: (k) => k !== 'off', now: () => t });

const secret = 'buy milk and call the bank about card 1234';
const id = N.post({ kind: 'reminder', ref: 'c42', body: secret });
assert.match(id, /^n[0-9a-f]{16}$/, 'opaque random id');
assert.deepEqual(Object.keys(sent[0]).sort(), ['body', 'id', 'title', 'type']); assert.equal(sent[0].type, 'notify_native'); assert.equal(sent[0].id, id);
assert.ok(!id.includes('c42') && !id.includes('milk'), 'the id says nothing');
assert.deepEqual(N.resolve(id), { id, kind: 'reminder', ref: 'c42' });
// validated: wrong shapes and unknown ids never resolve; no id → the newest recent one only
for (const bad of ['c42', 'n123', 'n' + 'g'.repeat(16), 42, {}, 'n0000000000000000', '../x']) assert.equal(N.resolve(bad), null, String(bad));
assert.equal(N.resolve(undefined).ref, 'c42'); t += 31 * 60_000; assert.equal(N.resolve(null), null, 'no id and nothing recent');
assert.equal(N.resolve(id).ref, 'c42', 'a known id still works within a day');
t += 25 * 3_600_000; assert.equal(N.resolve(id), null, 'expired');
// an id-less click never reaches a suggestion: only the newest recent REMINDER (a read-only effect) can be meant
{ const M = createNotices({ send: () => {}, now: () => t });
  M.post({ kind: 'reminder', ref: 'r1', body: 'b' }); const sid = M.post({ kind: 'suggestion', ref: 's9', body: 'b' });
  assert.equal(M.resolve(undefined).ref, 'r1', 'newer suggestion skipped'); assert.equal(M.resolve(sid).kind, 'suggestion', 'with its own id it still works');
  const S2 = createNotices({ send: () => {}, now: () => t }); S2.post({ kind: 'suggestion', ref: 's1', body: 'b' }); assert.equal(S2.resolve(undefined), null, 'only a suggestion: nothing without an id'); }
// body is flattened and capped; title capped
N.post({ kind: 'suggestion', ref: 's1', title: 'T'.repeat(200), body: 'a\n\n b '.repeat(200) });
assert.ok(sent.at(-1).body.length <= 240 && !/\n/.test(sent.at(-1).body) && sent.at(-1).title.length <= 60);
// switched off for a kind: nothing is sent, the caller falls back
const before = sent.length; assert.equal(N.post({ kind: 'off', ref: 'x', body: 'b' }), null); assert.equal(sent.length, before);
assert.equal(N.post({ kind: 'reminder', ref: '', body: 'b' }), null, 'a ref is needed');
// the shell says it failed (denied): that one's fallback runs once, later posts return null until one works again
let fell = 0; const id2 = N.post({ kind: 'reminder', ref: 'c9', body: 'b', onFail: (why) => { fell++; assert.equal(why, 'denied'); } });
N.result({ id: id2, ok: false, reason: 'denied' }); N.result({ id: id2, ok: false, reason: 'denied' });
assert.equal(fell, 1); assert.equal(N.available(), false);
assert.equal(N.post({ kind: 'reminder', ref: 'c10', body: 'b' }), null, 'unavailable: the chip or speech instead');
assert.ok(N.post({ kind: 'test', ref: 't', body: 'b', force: true }), 'a test may try anyway');
// the latch is not forever: after a pause one attempt goes through, and a success clears it
{ let u = 5_000_000; const sent2 = []; const R = createNotices({ send: (m) => sent2.push(m), now: () => u });
  const a = R.post({ kind: 'reminder', ref: 'a', body: 'b' }); R.result({ id: a, ok: false, reason: 'x' });
  assert.equal(R.post({ kind: 'reminder', ref: 'b', body: 'b' }), null, 'still latched at once'); u += 4 * 60_000; assert.equal(R.post({ kind: 'reminder', ref: 'b', body: 'b' }), null, 'and after 4 min');
  u += 2 * 60_000; const c = R.post({ kind: 'reminder', ref: 'c', body: 'b' }); assert.ok(c, 'after 5 min one attempt goes through');
  assert.equal(R.post({ kind: 'reminder', ref: 'd', body: 'b' }), null, 'only one attempt per pause');
  R.result({ id: c, ok: false }); assert.equal(R.post({ kind: 'reminder', ref: 'e', body: 'b' }), null, 'a failed retry latches again');
  u += 6 * 60_000; const f = R.post({ kind: 'reminder', ref: 'f', body: 'b' }); R.result({ id: f, ok: true }); assert.equal(R.available(), true); assert.ok(R.post({ kind: 'reminder', ref: 'g', body: 'b' }), 'a success clears it'); }
N.result({ ok: true }); assert.equal(N.available(), true); assert.ok(N.post({ kind: 'reminder', ref: 'c11', body: 'b' }));
// a throwing fallback or send never breaks
const N2 = createNotices({ send: () => { throw new Error('pipe'); } }); assert.equal(N2.post({ kind: 'reminder', ref: 'a', body: 'b' }), null);
const N3 = createNotices({ send: () => {} }); const i3 = N3.post({ kind: 'reminder', ref: 'a', body: 'b', onFail: () => { throw new Error('x'); } }); N3.result({ id: i3, ok: false });
console.log('notices tests: passed');
