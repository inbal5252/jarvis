import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isNewsAsk, parseMailMe, parseScreenAsk, tidy, unslash } from '../phrases.mjs';
import { parseFind, perMonth, subsIn } from '../mailfinds.mjs';
import { parseRewrite } from '../voicewrite.mjs';
import { parseTime } from '../timeuse.mjs';
import { parsePicks } from '../morningfinds.mjs';
import { parseCheck } from '../quietcheck.mjs';
import { parseLens } from '../lens.mjs';

test('1 Jan: "/" typed for "?" is read by every parser', () => {
  assert.equal(tidy('who am i ignoring/'), 'who am i ignoring');
  assert.equal(parseFind('who am i ignoring/'), 'waiting');
  assert.equal(parseFind('what am i subscribed to/'), 'subs');
  assert.equal(parseFind('where are my packages/'), 'packages');
  assert.equal(parseTime('where did my time go/').do, 'all');
  assert.equal(parsePicks('what did you find for me/').do, 'list');
  assert.equal(parseCheck('what do you check for me/').do, 'list');
  assert.equal(parseLens('where are my keys/').do, 'where');
  assert.ok(parseRewrite('make this shorter/'));
  assert.equal(unslash('who am i ignoring/'), 'who am i ignoring');
  for (const t of ['open ~/Documents/', 'open https://example.com/', 'go to /']) assert.equal(unslash(t), t);
});
test('mail to himself, in either word order', () => {
  for (const t of ['write an email to myself that says hello.', 'send myself an email that says hello', 'send me an email saying hello', 'send an email to my own address saying hello', 'send myself an email: hello/']) assert.equal(parseMailMe(t)?.text, 'hello', t);
  assert.equal(parseMailMe('send myself an email').text, '');
  for (const t of ['send me an email from Dana when it comes', 'send Dana an email', 'send me an email address list']) assert.equal(parseMailMe(t), null, t);
});
test('the screens and the camera', () => {
  for (const [t, w] of [['open the studio', 'studio'], ['open the dashboard, home.', 'home'], ['open home', 'home'], ['open the camera/', 'camera'], ['how do i turn on the camera/', 'camera']]) assert.equal(parseScreenAsk(t), w, t);
  for (const t of ['open the home app', 'open the camera roll', 'turn off the camera']) assert.equal(parseScreenAsk(t), null, t);
});
test('a news question', () => {
  assert.ok(isNewsAsk('what is the latest news about the iphone/'));
  for (const t of ['any news from my agents', 'how do i boil an egg']) assert.equal(isNewsAsk(t), false, t);
});
test('a subscription with no price in its mail is listed, and left out of the total', () => {
  const now = Date.now(), m = (name, text) => ({ name, address: 'a@x.com', subject: 'Your subscription renewed', text, at: now - 864e5, id: name, thread: name });
  const s = subsIn([m('Spotify', 'Total $10.00'), m('Github', 'Thanks for your membership.')]);
  assert.deepEqual(s.map((x) => [x.name, x.amount?.n ?? null]), [['Spotify', 10], ['Github', null]]);
  assert.equal(perMonth(s), '$10');
});
