// Fix C re-review R2 (sidecar side): a suggestion is spent (daily cap, 'spoken') only after the overlay confirms the chip was SHOWN. A decline (capsule busy,
// a reply on screen) keeps it queued and it is offered again with a bounded backoff; it expires by age. Real createProactive + newsDesk + createSuggestions
// + handleSuggestionMessage; the ack is the exact message host.js sends (chipack.test.mjs proves that side with the real host.js and notch.js).
import assert from 'node:assert/strict';
import fs from 'node:fs';
const { createSuggestions, handleSuggestionMessage, proactiveGates } = await import('../suggest.mjs');
const { createProactive } = await import('../proactive.mjs');
const { newsDesk } = await import('../agents.mjs');

let clock = Date.parse('2026-03-10T10:00:00');
const now = () => clock;
let store = {}, jobId = 'j1', jobTitle = 'Fetch news';
const job = { id: 'job:j1:x', title: 'Fetch news', lastRunAt: clock - 3_600_000, lastStatus: 'failed', nextRunAt: null };
const p = createProactive({ level: () => 2, now, gather: async () => ({ tasks: [], events: [], reminders: [], missions: [], jobs: [{ id: jobId, title: jobTitle, lastStatus: 'failed', lastRunAt: clock - 3_600_000, lastError: 'x' }] }), state: { load: () => store, save: (s) => { store = s; } } });
const shownChips = [], spoken = [], native = [];
const S = createSuggestions({ showChip: (c) => shownChips.push(c.id), notify: (m) => native.push(m.id), speak: (t) => spoken.push(t), run: () => {}, now, spend: (id) => p.markTold([id]), expire: (id) => p.dismissId(id) });
let last = null, live = true;
const base = { busy: false, queued: 0, barOpen: false, voice: false, saidPending: false, autoListen: false, asking: false, onboarding: false, intro: false, loggingIn: false };
const desk = newsDesk({
  gates: () => proactiveGates(base, { live }),
  news: () => { const n = p.news().filter((x) => !S.hold(x.id)); if (n[0]) last = n[0]; return n; }, markTold: () => {}, enqueue: () => {},
  say: (text) => { if (last) S.deliver({ ...last, text }, { live }); }, signedIn: () => false, userName: 'Inbal', textOf: (i) => i.map((x) => x.text).join(' '), now,
});
const tick = () => { desk.tick(); clock += 2000; desk.tick(); };
await p.refresh();
const id = p.pending()?.id; assert.ok(id, 'a suggestion is ready');

// offered: nothing is spent yet
tick();
assert.deepEqual(shownChips, [id], 'the chip went to the overlay'); assert.equal(p.today(), 0, 'not spent before the overlay says it was shown');
tick(); assert.deepEqual(shownChips, [id], 'not offered again while the answer is awaited');
// the capsule declined (a reply on screen / Live listening): still queued, not spent; offered again after the backoff, not before
assert.equal(handleSuggestionMessage({ type: 'suggestion_declined', id }, S, () => {}), true);
assert.equal(p.today(), 0); assert.ok(p.pending(), 'still queued');
clock += 10_000; tick(); assert.equal(shownChips.length, 1, 'the backoff holds it');
clock += 25_000; tick(); assert.equal(shownChips.length, 2, 'offered again after the first backoff');
assert.equal(native.length, 1, 'the native notification and the speech are not repeated on a retry');
// declined again: a longer wait (bounded)
handleSuggestionMessage({ type: 'suggestion_declined', id }, S, () => {});
clock += 35_000; tick(); assert.equal(shownChips.length, 2, 'second backoff is longer');
clock += 30_000; tick(); assert.equal(shownChips.length, 3);
// shown: now it is spent (cap, spoken, last)
assert.equal(handleSuggestionMessage({ type: 'suggestion_shown', id }, S, () => {}), true);
assert.equal(p.today(), 1, 'spent once it was shown'); assert.ok(store.spoken[id], 'recorded as spoken');
assert.equal(handleSuggestionMessage({ type: 'suggestion_shown', id }, S, () => {}), false, 'a repeated ack changes nothing'); assert.equal(p.today(), 1);
// unknown ids / bad acks do nothing
for (const bad of [{ type: 'suggestion_shown', id: 'nope' }, { type: 'suggestion_declined' }, { type: 'suggestion_shown', id: 5 }]) assert.equal(handleSuggestionMessage(bad, S, () => {}), false);

// no answer at all (an overlay that never acks): treated as declined after a while, then retried
store = {}; jobId = 'j2'; jobTitle = 'Other job'; clock += 3 * 36e5; shownChips.length = 0; await p.refresh();
const id2 = p.pending()?.id; assert.ok(id2); tick(); assert.equal(shownChips.length, 1);
clock += 20_000; tick(); clock += 40_000; tick(); assert.ok(shownChips.length >= 2, 'an unanswered offer is offered again');
assert.equal(p.today(), 0, 'never spent unseen');
// it expires by age: after the give-up time it is dropped, never repeated, and never counted
for (let i = 0; i < 40; i++) { clock += 60_000; tick(); }
const n = shownChips.length; for (let i = 0; i < 10; i++) { clock += 60_000; tick(); } assert.equal(shownChips.length, n, 'expired: not offered again');
assert.equal(p.today(), 0, 'an expired suggestion is not counted against the day');
await p.refresh(); assert.equal(p.news().length, 0, 'and not offered as new either');

// spoken aloud (Live off, quiet) counts as delivered: spent at once, the chip is a bonus
store = {}; jobId = 'j3'; jobTitle = 'Third job'; clock += 3 * 36e5; live = false; shownChips.length = 0; spoken.length = 0; await p.refresh();
tick(); assert.equal(spoken.length, 1); assert.equal(p.today(), 1, 'read aloud: it was delivered');
// the wiring in sidekick: the desk no longer spends before the chip is shown; the ack message is handled
const side = fs.readFileSync(new URL('../sidekick.mjs', import.meta.url), 'utf8');
assert.match(side, /spend: \(id\) => proactive\.markTold\(\[id\]\)/); assert.match(side, /\.filter\(\(x\) => !suggestions\.hold\(x\.id\)\)/);
assert.match(side, /m\.type === 'suggestion_shown' \|\| m\.type === 'suggestion_declined'/);
assert.doesNotMatch(side.slice(side.indexOf('const proactiveDesk')), /markTold: \(ids\) => proactive\.markTold/, 'the desk does not spend ahead of the ack');
console.log('suggestion offers (spend on shown, backoff, expiry): passed');
