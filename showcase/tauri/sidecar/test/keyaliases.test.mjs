// Short keypad labels by their other names (#AC-ring): asking to ring "AC" after a number was typed found nothing
// (the key reads "C"; its accessibility name is "All Clear"), and the guessed box landed on 7. Run: npm test
import assert from 'node:assert/strict';
import { keyAliases } from '../draw.mjs';

assert.deepEqual(keyAliases('AC'), ['All Clear', 'Clear', 'C']);
assert.deepEqual(keyAliases('c'), ['All Clear', 'Clear', 'AC']);
assert.ok(keyAliases('-').includes('Subtract'));
assert.ok(keyAliases('=').includes('Equals'));
assert.ok(keyAliases('±').includes('Change Sign'));
// Not a keypad label: nothing to try, so the usual "not found" answer stands.
for (const q of ['Save', 'Hello world', '', null, 'a much longer label text']) assert.deepEqual(keyAliases(q), []);
// The asked label itself is never repeated as its own alias.
assert.ok(!keyAliases('AC').includes('AC'));
console.log('keyaliases ok');
