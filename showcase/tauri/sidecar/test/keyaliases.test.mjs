// Short keypad labels by their other names (#AC-ring): asking to ring "AC" after a number was typed found nothing
// (the key reads "C"; its accessibility name is "All Clear"), and the guessed box landed on 7. Run: npm test
import assert from 'node:assert/strict';
import { keyAliases, namedControl, resolveTargets } from '../draw.mjs';

assert.deepEqual(keyAliases('AC'), ['All Clear', 'Clear', 'C']);
assert.deepEqual(keyAliases('c'), ['All Clear', 'Clear', 'AC']);
assert.ok(keyAliases('-').includes('Subtract'));
assert.ok(keyAliases('=').includes('Equals'));
assert.ok(keyAliases('±').includes('Change Sign'));
// Not a keypad label: nothing to try, so the usual "not found" answer stands.
for (const q of ['Save', 'Hello world', '', null, 'a much longer label text']) assert.deepEqual(keyAliases(q), []);
// The asked label itself is never repeated as its own alias.
assert.ok(!keyAliases('AC').includes('AC'));
// A Live model's guessed spot for a control it names (30 Dec: ringed Delete for "the AC button"): the named control wins.
assert.equal(namedControl({}, 'The AC button is right here on the keypad.'), 'AC');
assert.equal(namedControl({ label: 'AC button' }, ''), 'AC');
assert.equal(namedControl({}, 'Click this button.'), null);
assert.equal(namedControl({}, 'Not the 7 key, the AC button'), null); // two names: keep the guess
const AC = [10, 20, 40, 30], GUESS = [500, 500, 10, 10];
const look = (has) => ({ text: async (t) => { if (has && t === 'AC') return { bounds: AC, text: 'All Clear', role: 'button' }; throw new Error('not found'); }, pixel: async () => GUESS.slice(0, 2), refine: async () => GUESS, snap: async () => null, windows: async () => [] });
const beat = [{ say: 'The AC button is right here.', marks: [{ kind: 'ring', at: { x: 38, y: 542, w: 50, h: 45 } }] }];
const [found] = (await resolveTargets(beat, look(true))).beats ?? await resolveTargets(beat, look(true));
const rectOf = (r) => JSON.stringify(r).match(/"rect":\[([^\]]+)\]/)?.[1];
assert.equal(rectOf(found), AC.join(','), 'named control used');
assert.equal(rectOf(await resolveTargets(beat, look(false))), GUESS.join(','), 'no such control: the guess as before');
console.log('keyaliases ok');
