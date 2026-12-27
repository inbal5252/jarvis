import assert from 'node:assert/strict';
import { test } from 'node:test';
import { amountIn, createFinds, packagesIn, parseFind, perMonth, subsIn, waitingOn } from '../mailfinds.mjs';

const NOW = Date.parse('2026-12-27T18:00:00Z'), D = 864e5;
const mail = (x) => ({ id: String(Math.random()), thread: '', name: 'Dana Levi', address: 'dana@example.com', subject: 'Trip', text: 'Are you coming on Friday?', at: NOW - 3 * D, to: '', ...x });

test('only whole sentences ask for it', () => {
  for (const t of ['Who am I ignoring?', "Hey Jarvis, who's waiting for my answer?", 'who do I need to answer', 'who should I text back', 'Tell me who is waiting on me', "Who haven't I answered yet?"]) assert.equal(parseFind(t), 'waiting', t);
  for (const t of ['Where are my packages?', 'where is my order', 'When will my package arrive?', 'Jarvis, track my package', 'do I have any packages coming']) assert.equal(parseFind(t), 'packages', t);
  for (const t of ['What am I subscribed to?', 'list my subscriptions', 'what am I paying for every month']) assert.equal(parseFind(t), 'subs', t);
  for (const t of ['who is waiting for the bus', 'where are my keys', 'who should I answer first in this quiz', 'explain subscriptions', 'order me a pizza', 'what do I think', 'who is Dana']) assert.equal(parseFind(t), null, t);
});

test('waiting: a person with a question, two days or more, and not what he already answered', async () => {
  const w = waitingOn({ now: NOW, mails: [mail({ thread: 'a' }), mail({ thread: 'b', name: 'Noa', address: 'noa@example.com' }), mail({ name: 'Shop', address: 'no-reply@shop.com' }), mail({ name: 'Fresh', address: 'f@example.com', at: NOW - D }), mail({ name: 'Letter', address: 'l@example.com', text: 'Do you like it? Unsubscribe here' }), mail({ name: 'Fact', address: 'x@example.com', subject: 'Note', text: 'Thanks, all good.' })], sent: [mail({ thread: 'b', at: NOW - 2 * D, to: 'noa@example.com' })],
    chats: [{ name: '+972500000000', address: '+972500000000', messages: [{ fromMe: true, text: 'hi', at: NOW - 6 * D }, { text: 'מתי אתה מגיע?', at: NOW - 5 * D }, { text: 'hello', at: NOW - 5 * D + 5 }] }, { name: 'Bank', address: 'bank', messages: [{ text: 'Did you do this?', at: NOW - 4 * D }] }] });
  assert.deepEqual(w.map((x) => [x.name, x.via, x.wrote]), [['+972500000000', 'Messages', true], ['bank', 'Messages', false], ['Dana Levi', 'email', undefined]]);
  const f = (nameFor) => createFinds({ now: () => NOW, chats: async () => [{ address: '+972500000000', messages: [{ fromMe: true, text: 'hi', at: NOW - 6 * D }, { text: 'coming?', at: NOW - 5 * D }] }, { address: 'bank', messages: [{ text: 'Did you?', at: NOW - 4 * D }] }], nameFor }).said('who am I ignoring');
  assert.match(await f(async (a) => (a[0] === '+' ? 'Erez' : null)), /^One person is waiting for your answer: Erez, 5 days\. Shall .*Gmail is not connected/); assert.match(await f(async () => null), /the number ending in 0000, 5 days/);
});

test('packages: one line per parcel, with its newest news', () => {
  const p = packagesIn([mail({ name: 'Amazon', address: 'ship@amazon.com', subject: 'Your order has shipped', text: 'Order #114-5551234 Tracking number: 1Z999AA10123456784. Arriving Tuesday', at: NOW - 3 * D }), mail({ name: 'UPS', address: 'x@ups.com', subject: 'Out for delivery', text: 'Package 1Z999AA10123456784 is out for delivery', at: NOW - 1000 }), mail({ name: 'KSP', address: 'a@ksp.co.il', subject: 'החבילה נשלחה', text: 'בדרך אליך', at: NOW - 2 * D }), mail({ name: 'Old', address: 'o@o.com', subject: 'Your parcel was delivered', text: '', at: NOW - 6 * D }), mail({ name: 'Ad', address: 'ad@ad.com', subject: '50% off, free delivery on all', text: 'shipped' })], { now: NOW });
  assert.deepEqual(p.map((x) => [x.shop, x.step]), [['Amazon', 'out for delivery'], ['KSP', 'on its way']]); assert.equal(p[0].track, '1Z999AA10123456784'); assert.equal(p[0].due, 'Tuesday');
});

test('subscriptions: amounts, monthly or yearly, and cancelled ones left out', () => {
  assert.deepEqual([amountIn('Items $4.00\nTotal: $1,234.50'), amountIn('סה"כ 49.90 ₪'), amountIn('19,99 €'), amountIn('no money 2026')], [{ n: 1234.5, cur: 'USD' }, { n: 49.9, cur: 'ILS' }, { n: 19.99, cur: 'EUR' }, null]);
  const s = subsIn([mail({ name: 'Netflix', address: 'a@netflix.com', subject: 'Receipt', text: 'Total $15.49', at: NOW - 2 * D }), mail({ name: 'Netflix', address: 'a@netflix.com', subject: 'Receipt', text: 'Total $15.49', at: NOW - 32 * D }), mail({ name: 'Notion Team', address: 'n@notion.so', subject: 'Your subscription renewed', text: 'You paid $96.00 per year' }), mail({ name: 'Shoes', address: 's@s.com', subject: 'Receipt', text: 'Total $80' }), mail({ name: 'Gone', address: 'g@g.com', subject: 'Your subscription has been cancelled', text: '$9' }), mail({ name: 'Apple', address: 'no_reply@email.apple.com', subject: 'Your receipt from Apple', text: 'subscription to Headspace, renews. Total $12.99' })]);
  assert.deepEqual(s.map((x) => [x.name, x.amount.n, x.every]), [['Notion', 96, 'year'], ['Netflix', 15.49, 'month'], ['Headspace', 12.99, 'month']]); assert.equal(perMonth(s), '$36.48');
});

test('said, brief and cards; no Gmail and a failed read are said plainly', async () => {
  const f = createFinds({ now: () => NOW, gmail: () => true, read: async (_s, a) => ({ messages: /in:inbox/.test(a.query) ? [{ id: '1', threadId: 't', sender: 'Dana Levi <dana@example.com>', subject: 'Trip', messageText: 'Are you coming?', messageTimestamp: new Date(NOW - 3 * D).toISOString() }] : [] }), chats: async () => [] });
  assert.match(await f.said('who am I ignoring'), /One person is waiting for your answer: Dana Levi, 3 days, about “Trip”/); assert.match(await f.brief(), /^Waiting for his answer: Dana Levi \(3 days\)\.$/); assert.equal(f.cards()[0].lines.length, 1); assert.equal(f.said('hello'), null);
  assert.match(await createFinds({ read: async () => { throw new Error('x'); } }).said('where are my packages'), /not connected/); assert.match(await createFinds({ gmail: () => true, read: async () => { throw new Error('x'); } }).said('where are my packages'), /could not read/);
});
