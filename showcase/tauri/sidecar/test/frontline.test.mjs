// Live "where am I" line: ordinary windows keep their title and page; private ones keep the app name only. Runs on every platform. Run: npm test
import assert from 'node:assert/strict';
import { frontLine } from '../tools.mjs';
import { isPrivateFront } from '../context.mjs';

const l = frontLine({ app: 'Google Chrome', title: 'Inbox (3) - me@example.com - Gmail', url: 'https://mail.google.com/mail/u/0/?tab=rm&token=SECRET#inbox' }, 'Ken');
assert.match(l, /Right now Ken is in Google Chrome — "Inbox \(3\) - me@example.com - Gmail" \(mail\.google\.com\/mail\/u\/0\)/);
assert.match(l, /overrides any app or page from earlier/);
assert.ok(!/SECRET|tab=/.test(l), 'query string dropped');
assert.equal(frontLine({ app: 'Notes', url: 'file:///Users/x/secret.txt' }), '- Right now The user is in Notes. This was just checked and overrides any app or page from earlier messages; they can still ask about something elsewhere.');
assert.equal(frontLine({}), '');
assert.equal(frontLine(null), '');

// Private windows keep the app name only: no title, no address.
for (const f of [
  { app: '1Password', title: 'Vault' },
  { app: 'Safari', title: 'Sign in to Bank', url: 'https://bank.example/login' },
  { app: 'Chrome', title: 'x', url: 'https://a.example/', path: '/Users/x/.ssh/id_rsa' },
  { app: 'Code', title: 'key sk-abcdefghijklmnopqrstuvwx' },
]) {
  const p = frontLine(f);
  assert.match(p, new RegExp(`is in ${f.app}\\. This was just checked`), `${f.app} private`);
  assert.ok(!/Vault|Bank|bank\.example|sk-abc|a\.example/.test(p));
}

// An email address alone, or a secret-looking word only in a query string, is not private.
assert.equal(isPrivateFront({ app: 'Mail', windowTitle: 'Re: lunch - me@example.com' }), false);
assert.equal(isPrivateFront({ app: 'Chrome', windowTitle: 'Inbox', url: 'https://mail.google.com/mail/u/0/?token=abc#inbox' }), false);
assert.equal(isPrivateFront({ app: 'Chrome', windowTitle: 'Inbox', url: 'https://mail.google.com/mail/u/0/' }), false);
assert.equal(isPrivateFront({ app: 'Chrome', windowTitle: 'Log in', url: 'https://x.example/' }), true);
assert.equal(isPrivateFront({ app: 'Chrome', windowTitle: 'Home', url: 'https://x.example/signin?next=/' }), true);
console.log('front line tests: passed');
