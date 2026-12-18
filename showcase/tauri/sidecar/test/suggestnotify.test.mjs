// N3: suggestions go out as a native notification too (the chip stays), and deliver() can leave speech or the notification out. Run: npm test
import assert from 'node:assert/strict';
const { createSuggestions, handleSuggestionMessage } = await import('../suggest.mjs');
const log = { chip: [], notify: [], speak: [], run: [] };
const S = createSuggestions({ showChip: (c) => log.chip.push(c), notify: (m) => log.notify.push(m), speak: (t) => log.speak.push(t), run: (t) => log.run.push(t) });

// default: chip + notification + (quiet, Live off) read aloud, exactly as before
assert.ok(S.deliver({ id: 's1', text: 'Your 3pm starts soon: want me to open the notes?', task: 'open the notes' }));
assert.equal(log.chip.length, 1); assert.equal(log.notify.length, 1); assert.equal(log.speak.length, 1);
assert.equal(log.notify[0].type, 'notify_native'); assert.equal(log.notify[0].id, 's1');
// a reminder-like item: no speech when aloud is off, and the item's kind/ref travel to the notification so a click can be mapped
assert.ok(S.deliver({ id: 'r1', text: 'Pay rent', task: null, kind: 'reminder', ref: 'c7' }, { aloud: false }));
assert.equal(log.speak.length, 1, 'not read aloud'); assert.equal(log.notify[1].kind, 'reminder'); assert.equal(log.notify[1].ref, 'c7');
// native:false (the notification is off or unavailable): the chip only
assert.ok(S.deliver({ id: 'r2', text: 'Call Dan', task: null }, { aloud: false, native: false }));
assert.equal(log.notify.length, 2, 'no notification'); assert.equal(log.chip.length, 3);
// a click on the notification starts the stored task once; unknown ids do nothing
assert.equal(handleSuggestionMessage({ type: 'proactive_accept', id: 's1' }, S), true);
assert.deepEqual(log.run, ['open the notes']);
assert.equal(handleSuggestionMessage({ type: 'proactive_accept', id: 's1' }, S), false, 'once only');
assert.equal(handleSuggestionMessage({ type: 'proactive_accept', id: 'zzz' }, S), false);
assert.equal(handleSuggestionMessage({ type: 'proactive_accept', id: { x: 1 } }, S), false);
console.log('suggest notify tests: passed');
