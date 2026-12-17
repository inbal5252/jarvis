// checkFact: plain words like pin, token and secret are fine; a value after them, or a password-like word, is not. The refusal names the real reason.
import assert from 'node:assert/strict';
const { checkFact, SAFE } = await import('../safety.mjs');
for (const ok of ['the pin for the shed is in the garage', 'secret santa is on Friday', 'a token of appreciation for Dana', 'pin layout looks wrong on the board', 'the secret is in the cellar', 'Dana likes the token economy podcast'])
  assert.equal(checkFact(ok).level, SAFE, ok);
for (const bad of ['my pin is 4821', 'pin 4821', 'the token is abc123def456ghi', 'secret: swordfish99', 'the secret is swordfishes', 'my password is hunter2', 'otp 482913', 'api key AIzaSyA1234567890abcdefghijklmnop', 'card 4111 1111 1111 1111', '2fa code is 123456']) {
  const v = checkFact(bad);
  assert.notEqual(v.level, SAFE, bad);
}
const v = checkFact('my pin is 4821');
assert.match(v.reason, /looks like a secret/);
assert.ok(!/4821/.test(v.reason), 'the value is never echoed');
console.log('factsecret ok');
