// Ordinary numbers stay readable to the model; keys, private keys, card numbers (Luhn) and SSN-shaped values are redacted.
import assert from 'node:assert/strict';
import { z } from 'zod';
import { redactSensitive, hasSensitiveNumber, luhn } from '../sensitive.mjs';
import { runLiveTool } from '../livetools.mjs';
import { parseBrain } from '../brain.mjs';

const keep = ['+1 (555) 555-0142', '12345678', 'Call 972-54-123-4567 today', 'Total $1,299.00 for order 8841-22 on 2026-12-15, score 3-2', 'tracking 1234567890123', '+972 54 123 4567', 'phone 5555550142', 'IBAN-less 20261215 120000', 'Order 1234567890123456 shipped'];
for (const s of keep) assert.equal(redactSensitive(s), s, s);
assert.equal(redactSensitive('card 4242 4242 4242 4242 ok'), 'card [REDACTED] ok');
assert.equal(redactSensitive('4242-4242-4242-4242'), '[REDACTED]');
assert.equal(redactSensitive('4242424242424242'), '[REDACTED]');
assert.equal(redactSensitive('amex 3782 822463 10005'), 'amex [REDACTED]'); // 15 digits, Luhn
assert.equal(redactSensitive('on 2026-12-15 pay 4242 4242 4242 4242'), 'on 2026-12-15 pay [REDACTED]');
assert.equal(redactSensitive('SSN 123-45-6789 here'), 'SSN [REDACTED] here');
assert.match(redactSensitive('key sk-abcdefghijklmnopqrstuvwxyz123456 end'), /key \[REDACTED\] end/);
assert.match(redactSensitive('-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----'), /\[REDACTED\]/);
assert.ok(luhn('4242424242424242') && !luhn('4242424242424241'));
assert.equal(hasSensitiveNumber('call +1 (555) 555-0142'), false);
assert.equal(hasSensitiveNumber('4242 4242 4242 4242'), true); assert.equal(hasSensitiveNumber('123-45-6789'), true);

// through the Live tool path: the model gets the phone number, not the card
const tools = [{ name: 'read_window', description: 'x', parameters: z.object({}), execute: async () => 'Call +1 (555) 555-0142, ref 12345678, card 4242 4242 4242 4242' }];
const r = await runLiveTool(tools, { id: '1', name: 'read_window', args: {} });
assert.equal(r.text, 'Call +1 (555) 555-0142, ref 12345678, card [REDACTED]');
// memory folding: a phone number is an ordinary fact; a card number or a named secret is dropped
const j = JSON.stringify({ facts: [{ text: 'Inbal\'s dentist is on +972 54 123 4567.' }, { text: 'Inbal\'s card is 4242 4242 4242 4242.' }, { text: 'Inbal\'s password is hunter2.' }] });
assert.deepEqual(parseBrain(j).facts.map((f) => f.text), ['Inbal\'s dentist is on +972 54 123 4567.']);
for (const bad of ['Inbal\'s account is acct 1234567890123.', 'Inbal\'s IBAN is GB82 WEST 1234 5698 7654 32.', 'Inbal\'s key is abcdefghijklmnopqrstuvwxyzabcdefgh.']) assert.deepEqual(parseBrain(JSON.stringify({ facts: [{ text: bad }] })).facts, [], bad);
for (const ok of ['Inbal\'s phone is +1 (555) 555-0142.', 'Inbal\'s phone is 054-123-4567.', 'Inbal\'s order was 12345678.']) assert.equal(parseBrain(JSON.stringify({ facts: [{ text: ok }] })).facts.length, 1, ok);
console.log('sensitive ok');
