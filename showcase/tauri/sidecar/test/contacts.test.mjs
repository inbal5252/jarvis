// contacts.mjs: the address book itself is asked first and no app opens for it; the Contacts app only when macOS has not allowed that, and it is closed again.
// The script is run here against a small stand-in for JavaScript for Automation ($, ObjC, Application), so its logic is really executed.
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { closest, createContacts, frameMatches, rememberContacts, SCRIPT, sound } from '../contacts.mjs';

const ns = (v) => ({ __js: v, isNil: () => v === null || v === undefined, ...(Array.isArray(v) ? { count: v.length, objectAtIndex: (i) => v[i] } : {}) });
const nil = { isNil: () => true, __js: undefined };
const card = ({ given = '', family = '', nick = '', org = '', phones = [], emails = [] }) => ({ isNil: () => false, givenName: ns(given), familyName: ns(family), nickname: ns(nick), organizationName: ns(org), phoneNumbers: ns(phones.map(([l, v]) => ({ label: l ? ns(l) : nil, value: { stringValue: ns(v) } }))), emailAddresses: ns(emails.map(([l, v]) => ({ label: ns(l), value: ns(v) }))) });
function mac({ status = 3, people = [], me = null, open = false, broken = false, appPeople = null }) {
  const log = [];
  const app = { running: () => open, quit: () => { log.push('quit'); open = false; }, myCard: () => { log.push('app'); if (!me) throw new Error("Can't get myCard. (-1728)"); return old(me); },
    people: { whose: ({ name: { _contains: q } }) => () => { log.push('app'); return (appPeople ?? people).filter((p) => `${p.given} ${p.family ?? ''}`.toLowerCase().includes(q.toLowerCase())).map(old); }, name: () => { log.push('app'); return (appPeople ?? people).map((p) => `${p.given} ${p.family ?? ''}`.trim()); } } };
  const old = (p) => ({ name: () => `${p.given} ${p.family ?? ''}`.trim(), phones: () => (p.phones ?? []).map(([l, v]) => ({ label: () => l, value: () => v })), emails: () => (p.emails ?? []).map(([l, v]) => ({ label: () => l, value: () => v })) });
  const store = { unifiedMeContactWithKeysToFetchError: () => { log.push('store'); return me ? card(me) : nil; }, containersMatchingPredicateError: () => ns([{ identifier: ns('box1') }]),
    unifiedContactsMatchingPredicateKeysToFetchError: (p) => { log.push('store'); return ns(p.all ? people.map(card) : people.filter((x) => `${x.given} ${x.family ?? ''}`.toLowerCase().split(' ').some((w) => w.startsWith(p.name.toLowerCase().split(' ')[0]))).map(card)); } };
  const $ = Object.assign((v) => (v === undefined ? nil : ns(v)), { CNContactStore: { authorizationStatusForEntityType: () => { if (broken) throw new Error('no such class'); return status; }, alloc: { init: store } }, CNContact: { predicateForContactsMatchingName: (n) => ({ name: n.__js }), predicateForContactsInContainerWithIdentifier: () => ({ all: true }) } });
  const ObjC = { import: () => {}, unwrap: (x) => (x && typeof x === 'object' && '__js' in x ? x.__js : x) };
  const exec = async (cmd, args) => {
    assert.equal(cmd, 'osascript'); const at = args.indexOf('--');
    try { const run = vm.runInNewContext(`${args[args.indexOf('-e') + 1]}; run`, { $, ObjC, JSON, Number, String, Application: () => { log.push('Application'); return app; } }); return { code: 0, stdout: run(args.slice(at + 1)), stderr: '' }; } catch (e) { return { code: 1, stdout: '', stderr: String(e.message) }; }
  };
  return { book: createContacts({ exec, platform: 'darwin' }), log };
}
const erez = { given: 'Erez', family: 'Cohen', phones: [['_$!<Mobile>!$_', '054-123-4567']], emails: [['home', 'e@x.com']] }, guy = { given: 'גיא', phones: [['', '050-1112222']] };
{ // allowed: read from the address book, the app is never touched
  const m = mac({ people: [erez, guy], me: { given: 'Inbal', phones: [['iPhone', '052-0000000']] } });
  assert.deepEqual(await m.book.find('erez'), { ok: true, matches: [{ name: 'Erez Cohen', phones: [{ label: 'Mobile', value: '054-123-4567' }], emails: [{ label: 'home', value: 'e@x.com' }] }], more: false });
  assert.equal((await m.book.me()).me.name, 'Inbal'); assert.equal(await m.book.status(), 3); assert.ok(!m.log.includes('Application'), 'the Contacts app was not started');
  const near = await m.book.find('Arez'); assert.deepEqual(near.matches, []); assert.deepEqual(near.near.map((p) => p.name), ['Erez Cohen']); assert.equal(near.near[0].phones[0].value, '054-123-4567');
  assert.match(frameMatches(near), /closest names in his contacts: Erez Cohen/); assert.ok(!m.log.includes('Application'));
}
{ // no card marked as his: said honestly, and still without the app
  const m = mac({ people: [erez] }), r = await m.book.me(); assert.equal(r.noCard, true); assert.ok(!m.log.includes('Application'));
}
for (const how of [{ status: 0 }, { status: 2 }, { broken: true }]) { // not allowed, or the bridge does not know the class: the app is asked, and closed again
  const m = mac({ ...how, people: [erez], me: { given: 'Inbal' } }); assert.equal((await m.book.find('erez')).matches[0].name, 'Erez Cohen'); assert.deepEqual(m.log, ['Application', 'app', 'quit']);
  const was = mac({ ...how, people: [erez], open: true }); await was.book.find('erez'); assert.deepEqual(was.log, ['Application', 'app'], 'an open Contacts stays open');
  const s = mac(how); await s.book.status(); assert.deepEqual(s.log, [], 'asking whether it is allowed starts nothing');
}
{ const r = await mac({ status: 0, people: [] }).book.me(); assert.equal(r.ok, false); assert.equal(r.noCard, true); }
// how names sound
for (const [a, b] of [['Erez', 'ארז'], ['Arez', 'Erez'], ['Guy', 'גיא'], ['Inbal', 'ענבל'], ['Itzik', 'איציק'], ['Shira', 'שירה'], ['Jonathan', 'יונתן'], ['Vered', 'ורד'], ['Cohen', 'כהן'], ['Tzvi', 'צבי'], ['Rachel', 'רחל']]) assert.equal(sound(a), sound(b), `${a} and ${b}`);
const names = ['ארז כהן', 'Amit Palida', 'Guy Levi', 'Mom', 'Michael Stone', 'Dana Levi', 'Dan Cohen', 'Yonatan B', 'Eli Katz'];
assert.deepEqual(closest('Arez', names), ['ארז כהן']); assert.deepEqual(closest('Amit Falida', names), ['Amit Palida']); assert.deepEqual(closest('Micheal', names), ['Michael Stone']); assert.equal(closest('Dana Levy', names)[0], 'Dana Levi');
for (const q of ['Bob', 'Xavier', 'Leo', 'my boss', '']) assert.deepEqual(closest(q, names), [], q);
{ const m = mac({ people: [erez] }), b = rememberContacts(m.book); await b.find('Erez'); const n = m.log.length; await b.find('erez'); assert.equal(m.log.length, n, 'remembered'); assert.equal(await b.status(), 3); }
assert.ok(SCRIPT.length < 6000);
console.log('contacts: the address book first, no app opened, the closest names offered: passed');
{ // sending: a name that is not there word for word is asked about, never guessed
  const { createSendWord } = await import('../sendword.mjs'), sent = [], m = mac({ people: [erez, { given: 'Dana', family: 'Levi', phones: [['mobile', '052-7654321']] }] });
  const w = createSendWord({ contacts: rememberContacts(m.book), address: (p) => (p.phones[0] ? { address: p.phones[0].value } : null), deliver: async (j) => { sent.push(j); return 'Outcome: SENT. ok'; } });
  assert.equal(await w.handle('send a message to Arez saying I am late'), 'I can’t find Arez in your contacts. Do you mean Erez Cohen?'); assert.equal(await w.handle('yes'), 'Sent to Erez Cohen.'); assert.equal(sent.at(-1).text, 'I am late');
  assert.match(await w.handle('text Arez I am late'), /^I can’t find Arez in your contacts\. Do you mean Erez Cohen\?$/); assert.equal(await w.handle('no, Dana'), 'Sent to Dana Levi.'); assert.equal(sent.at(-1).text, 'I am late');
  assert.match(await w.handle('send a message to Arez'), /Do you mean Erez Cohen/); assert.equal(await w.handle('no'), 'OK. I sent nothing.'); assert.equal(w.waiting(), false);
  assert.match(await w.handle('send a message to Xavier'), /^I can’t find Xavier in your contacts\. Say the name as it is saved there/); await w.handle('cancel');
  assert.equal(await w.handle('tell Arez dinner is ready'), null, 'a sentence that only might be a message is left to the model'); assert.equal(sent.length, 2);
  // the next words are the message, whatever they sound like; a new question where a name was asked for is a new question
  assert.equal(await w.handle('text Erez'), 'What should I say to Erez Cohen?'); assert.equal(await w.handle('call me when you can'), 'Sent to Erez Cohen.'); assert.equal(sent.at(-1).text, 'call me when you can');
  assert.match(await w.handle('send a message to Xavier'), /can’t find Xavier/); assert.equal(await w.handle('what is the capital of Peru'), null); assert.equal(w.waiting(), false);
  assert.match(await w.handle('send a message to Arez'), /Do you mean/); assert.equal(await w.handle('what is the weather'), null); assert.equal(w.waiting(), false);
  w.handle('text Erez'); w.drop(); assert.equal(await w.handle('good morning'), null, 'left alone when the conversation is over');
  let t = 0; const late = createSendWord({ now: () => t, contacts: m.book, address: (p) => ({ address: p.phones[0].value }), deliver: async (j) => { sent.push(j); return 'Outcome: SENT. ok'; } }); await late.handle('text Erez'); t = 60_000; assert.equal(await late.handle('what is the weather'), null, 'a minute later it is a question again');
}
console.log('contacts and sending: a close name is asked about: passed');
