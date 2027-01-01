// The draft card (roamies/draftcard.js) and the brain's side of it (approvalreview.mjs): what the card may change, and that
// only his yes sends, with his fixes in exactly the arguments they came from. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { approvalReview, applyReviewEdits, messageReview, answerText, answerEdits } from '../approvalreview.mjs';

const mailCall = () => ({ tools: [{ tool_slug: 'GMAIL_FETCH_EMAILS', arguments: { query: 'x' } }, { tool_slug: 'GMAIL_SEND_EMAIL', arguments: { recipient_email: 'reader@example.com', subject: 'Late', body: 'Hi,\nrunning late.' } }] });

test('a mail review says where each word came from, and which can be fixed', () => {
  const r = approvalReview('composio', JSON.stringify(mailCall()));
  assert.equal(r.kind, 'email'); assert.equal(r.app, 'Gmail');
  const to = r.fields.find((f) => f.label === 'To');
  assert.deepEqual([to.tool, to.key, to.edit], [1, 'recipient_email', true], 'the send is the second call in the batch');
  assert.equal(approvalReview('composio', JSON.stringify({ tools: [{ tool_slug: 'GMAIL_FETCH_EMAILS', arguments: { query: 'send' } }] })), null, 'a read is never an approval');
});

test('his fixes go into the call he approved, and nothing else changes', () => {
  const call = mailCall(), r = approvalReview('composio', JSON.stringify(call));
  const i = (l) => r.fields.findIndex((f) => f.label === l);
  const n = applyReviewEdits(call, r, [{ i: i('Subject'), text: 'Running late' }, { i: i('Message'), text: 'Hi,\r\nten minutes late.' }, { i: 99, text: 'nothing' }]);
  assert.equal(n, 2);
  assert.deepEqual(call.tools[1].arguments, { recipient_email: 'reader@example.com', subject: 'Running late', body: 'Hi,\nten minutes late.' });
  assert.deepEqual(call.tools[0].arguments, { query: 'x' }, 'the read beside it is untouched');
});

test('what can never change through the card', () => {
  const cal = { tools: [{ tool_slug: 'GOOGLECALENDAR_CREATE_EVENT', arguments: { summary: 'Dentist', start_datetime: '2027-01-05T10:00:00', attendees: ['a@example.com'] } }] };
  const r = approvalReview('c', JSON.stringify(cal)), at = (l) => r.fields.findIndex((f) => f.label === l);
  assert.equal(r.fields[at('Starts')].edit, undefined, 'times are shown, not typed over');
  assert.equal(applyReviewEdits(cal, r, [{ i: at('Starts'), text: '2030-01-01' }]), 0);
  assert.equal(applyReviewEdits(cal, r, [{ i: at('Title'), text: '   ' }]), 0, 'a title is never emptied');
  assert.equal(applyReviewEdits(cal, r, [{ i: at('Title'), text: 'x'.repeat(16001) }]), 0, 'too long is refused');
  assert.equal(applyReviewEdits(cal, r, [{ i: at('Title'), text: 'Dentist, Dr Levi' }]), 1);
  assert.equal(cal.tools[0].arguments.summary, 'Dentist, Dr Levi');
  assert.equal(applyReviewEdits(cal, r, 'yes'), 0); assert.equal(applyReviewEdits(null, r, []), 0);
});

test('a list of addresses stays a list', () => {
  const call = { to: ['a@example.com', 'b@example.com'], subject: 's', body: 'b' };
  const r = approvalReview('gmail: send_email', JSON.stringify(call)), i = r.fields.findIndex((f) => f.label === 'To');
  assert.equal(r.fields[i].text, 'a@example.com, b@example.com');
  applyReviewEdits(call, r, [{ i, text: 'a@example.com; c@example.com' }]);
  assert.deepEqual(call.to, ['a@example.com', 'c@example.com']);
});

test('a text message: iMessage words can be fixed, WhatsApp ones (already typed) cannot', () => {
  const im = messageReview({ app: 'iMessage', to: 'Guy', address: '+15550100', text: 'Late' });
  assert.equal(im.fields[0].text, 'Guy (+15550100)'); assert.equal(im.fields[0].edit, undefined, 'the person is chosen by code, never on the card');
  const box = { text: 'Late' }; applyReviewEdits(box, im, [{ i: 1, text: 'Ten minutes late' }, { i: 0, text: 'Someone else' }]); assert.deepEqual(box, { text: 'Ten minutes late' });
  const wa = messageReview({ app: 'WhatsApp', to: 'yourself', text: 'Late', edit: false });
  const b2 = { text: 'Late' }; assert.equal(applyReviewEdits(b2, wa, [{ i: 1, text: 'Other' }]), 0);
});

test('answers: plain words, or the card\u2019s yes with its fixes', () => {
  assert.equal(answerText('yes'), 'yes'); assert.equal(answerEdits('yes'), null);
  assert.equal(answerText({ text: 'yes', edits: [{ i: 1, text: 'x' }] }), 'yes'); assert.deepEqual(answerEdits({ text: null, edits: [] }), []);
  assert.equal(answerText(null), null);
});

test('the connections code asks with the review, applies fixes and checks the call again', () => {
  const src = fs.readFileSync(new URL('../mcp.mjs', import.meta.url), 'utf8');
  assert.match(src, /applyReviewEdits\(target, review, edits\) && recheck\) recheck\(\)/);
  assert.match(src, /Blocked for safety after your changes/);
  assert.match(src, /if \(!isYes\(answerText\(a\)\)\) return false;/, 'no yes, no send, whatever the card sent');
  const msg = fs.readFileSync(new URL('../messages.mjs', import.meta.url), 'utf8');
  assert.match(msg, /words\.length > MAX_TEXT/); assert.match(msg, /text: words, service: via/);
  const side = fs.readFileSync(new URL('../sidekick.mjs', import.meta.url), 'utf8');
  assert.match(side, /m\.type === 'answer'\) \{ const edits = Array\.isArray\(m\.edits\)/);
});

// The card's own words, run in a bare context (no page).
const R = {};
vm.runInNewContext(fs.readFileSync(new URL('../../../roamies/draftcard.js', import.meta.url), 'utf8'), { window: { Roamie: R } });
test('the line above the card, like VoiceOS', () => {
  const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));
  same(R.draftLead({ kind: 'email', fields: [{ label: 'To', text: 'jonah.cole@example.com' }] }), ['Here is the email', ' to Jonah, take a look.']);
  same(R.draftLead({ kind: 'message', fields: [{ label: 'To', text: 'Guy (+15550100)' }] }), ['Here is your message', ' to Guy, take a look.']);
  same(R.draftLead({ kind: 'calendar', fields: [] }), ['Here is the event', ', take a look before I add it.']);
  same(R.draftChips('a@x.com, b@y.com;c@z.com\n'), ['a@x.com', 'b@y.com', 'c@z.com']);
});
test('the overlay opens the card only for a yes/no with a review, and it takes clicks', () => {
  const host = fs.readFileSync(new URL('../../../roamies/host.js', import.meta.url), 'utf8');
  assert.match(host, /choices && !m\.mask && m\.review \? Roamie\.draftCard\?\.open/);
  assert.match(host, /send\(\{ type: 'answer', id, text, \.\.\.\(edits\?\.length \? \{ edits \} : \{\}\) \}\)/);
  assert.match(fs.readFileSync(new URL('../../../roamies/core.js', import.meta.url), 'utf8'), /R\.draftHit\?\.\(x, y\)/);
  assert.match(fs.readFileSync(new URL('../../../desktop.html', import.meta.url), 'utf8'), /roamies\/draftcard\.js/);
});

test('the card is as wide as its words need, inside its limits', () => {
  const ctx = vm.createContext({ window: { Roamie: {} } });
  vm.runInContext(fs.readFileSync(new URL('../../../roamies/draftcard.js', import.meta.url), 'utf8'), ctx);
  const { draftWidth } = ctx.window.Roamie;
  assert.equal(draftWidth(40), 360, 'never narrower than its buttons');
  assert.equal(draftWidth(320), 404);
  assert.equal(draftWidth(2000), 480, 'never wider than a mail');
});
