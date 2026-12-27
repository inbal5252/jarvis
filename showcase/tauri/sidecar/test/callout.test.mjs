// Calls Jarvis makes for him (callout.mjs) and what his AirPods read (announce.mjs). The phone company, the voice and the push service are all stand-ins.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCallout, makePlan, planQuestion, systemFor, openingLine, readNumber, saidTooMuch, keysAllowed, resultLine, resultNote, writeOffer, readAnswer, TOOLS, MAX_MS, SECRET } from '../callout.mjs';
import { createAnnounce, kindOf, inQuiet, parseQuiet, spoken } from '../announce.mjs';
import { createPhoneAudio, ulawEncode, ulawDecode, alawEncode, alawDecode, createTo8 } from '../callaudio.mjs';
import { CALLOUT_PAGES } from '../calloutpage.mjs';
import { moreCards, offered } from '../moretabs.mjs';

const ASKED = { who: 'Pizza Hut Tel Aviv', number: '03-123-4567', goal: 'Book a table for two at 20:00 tonight', may_say: ['the name is Inbal'] };
const wait = (ms = 30) => new Promise((r) => setTimeout(r, ms));

function rig({ yes = true, unattended = false, answer = { ok: true }, password = 'S3cret-pass', limits } = {}) {
  const out = { asked: [], dialled: [], logs: [], written: [], reports: [], sent: [], played: [], pressed: [], hung: 0, sessions: 0 };
  const queue = [], inbox = { next: async () => queue.shift() ?? (await wait(5), { t: 'silence' }) };
  const store = { data: [], read: () => store.data, write: (l) => { store.data = l; out.written.push(JSON.stringify(l)); } };
  const secrets = { v: {}, get: async (k) => secrets.v[k] ?? null, set: async (k, v) => { secrets.v[k] = v; } };
  if (password) secrets.v[SECRET] = password;
  const config = { callout: { on: true, server: 'sip.zadarma.com', user: '123456' } };
  let dialog = null;
  const call = createCallout({
    config, secrets, store, name: () => 'Inbal', limits: { max: MAX_MS, wrap: MAX_MS - 60_000, ring: 45_000, kick: 5, poll: 1, ...limits },
    unattended: () => unattended, approve: async (q) => { out.asked.push(q); return yes; }, log: (k, d) => out.logs.push([k, d]), report: (r) => out.reports.push(r),
    session: () => { out.sessions++; return { inbox, connect: async () => {}, send: (m) => out.sent.push(m), close: () => {} }; },
    makeSip: () => ({ state: 'on', start: async () => {}, stop: async () => {}, call: (to) => { out.dialled.push(to); dialog = { hangUp: () => { out.hung++; }, onEnd: () => {} }; return { cancel: () => {}, result: Promise.resolve(answer.ok ? { ok: true, sdp: writeOffer({ ip: '203.0.113.5', port: 4000, key: Buffer.alloc(30, 7) }), dialog } : answer) }; } }),
    makeIce: () => ({ open: async () => ({ address: { ip: '127.0.0.1', port: 5000 }, remote: () => {}, close: () => {}, send: () => {}, ready: true }) }),
    makeAudio: () => ({ start: () => {}, play: (p) => out.played.push(p.length), press: (d) => out.pressed.push(d), clear: () => { out.cleared = (out.cleared ?? 0) + 1; }, close: () => {}, packet: () => {}, get talking() { return false; } }),
  });
  return { call, out, queue, store, config, secrets };
}

test('nothing is dialled without his yes to that call', async () => {
  for (const o of [{ yes: false }, { unattended: true }]) {
    const r = rig(o), said = await r.call.request(ASKED);
    assert.match(said, /NOT called/); assert.equal(r.out.dialled.length, 0); assert.equal(r.out.sessions, 0);
  }
  const r = rig(); await r.call.request(ASKED); await wait();
  assert.equal(r.out.asked.length, 1); assert.match(r.out.asked[0], /Call Pizza Hut Tel Aviv on \+97231234567, in Hebrew\?[\s\S]*Call now\?$/); assert.deepEqual(r.out.dialled, ['97231234567@sip.zadarma.com']);
  assert.match(await r.call.request(ASKED), /already on a call/); r.call.hang();
  // the yes was for that one call: the next one asks again
  await r.call.request(ASKED); assert.equal(r.out.asked.length, 2); r.call.hang();
});

test('not set up: says so and dials nothing', async () => {
  const r = rig({ password: null }); assert.match(await r.call.request(ASKED), /Calling out is not set up yet/); assert.equal(r.out.asked.length, 0);
  assert.equal(r.call.cards()[0].title, 'Calling out');
});

test('the opening line, and it is told to the voice when they answer', async () => {
  assert.equal(openingLine('en', 'Inbal'), "Hi, I'm Jarvis, an AI assistant calling for Inbal.");
  assert.match(openingLine('he', 'Inbal'), /ג'רוויס.*בינה מלאכותית.*ענבל/);
  const { plan } = makePlan({ ...ASKED, number: '+1 415 555 0100' }); assert.equal(plan.language, 'English'); assert.ok(systemFor(plan).includes(`exactly: "${plan.opening}"`));
  const r = rig(); await r.call.request(ASKED); await wait(60);
  assert.ok(JSON.stringify(r.out.sent).includes('ג\'רוויס')); r.call.hang();
});

test('no card, ID, bank or password: not in the plan, not on the call', async () => {
  for (const may of [['card 4111 1111 1111 1111'], ['ID 312345678'], ['the password is banana'], ['סיסמה 1234']]) assert.ok(makePlan({ ...ASKED, may_say: may }).say, may[0]);
  const { plan } = makePlan(ASKED), s = systemFor(plan);
  assert.match(s, /Never agree to pay/); assert.match(s, /Never give or invent a card, ID, passport, bank or account number, a password/); assert.match(planQuestion(plan), /will not pay/);
  assert.deepEqual(TOOLS[0].functionDeclarations.map((f) => f.name), ['press_keys', 'end_call']); // nothing that reaches his Mac
  assert.equal(saidTooMuch('My card is 4111 1111 1111 1111', plan), true); assert.equal(saidTooMuch('You can charge it', plan), true); assert.equal(saidTooMuch('I cannot give a card number, sorry. A table at 20:00.', plan), false);
  assert.equal(keysAllowed('1', plan), '1'); assert.equal(keysAllowed('312345678', plan), null);
  const r = rig(); await r.call.request(ASKED); await wait();
  r.queue.push({ t: 'text', text: 'The number is 4580 1234 5678 9012' }, { t: 'toolCall', calls: [{ id: '1', name: 'press_keys', args: { digits: '458012345678' } }, { id: '2', name: 'read_file', args: {} }] }); await wait(60);
  assert.ok(r.out.cleared >= 1); assert.equal(r.out.pressed.length, 0); assert.ok(JSON.stringify(r.out.sent).includes('There is no such thing')); r.call.hang();
});

test('emergency, premium and short numbers are not dialled', () => {
  for (const n of ['100', '112', '*2700', '1900-123456', '+882 1234 5678']) assert.ok(readNumber(n).say, n);
  assert.equal(readNumber('052-123-4567').number, '+972521234567');
});

test('a call ends with a result and the words, no sound kept, the password never written or logged', async () => {
  const r = rig(); await r.call.request(ASKED); await wait();
  r.queue.push({ t: 'audio', pcm: Buffer.alloc(960), rate: 24000 }, { t: 'heard', text: 'Yes, 20:00 is fine' }, { t: 'toolCall', calls: [{ id: '9', name: 'end_call', args: { result: 'Booked for two at 20:00.', outcome: 'done', booking_title: 'Dinner at Pizza Hut', booking_date: '2026-12-26', booking_time: '20:00' } }] }); await wait(700);
  assert.equal(r.out.hung, 1); assert.equal(r.out.reports.length, 1);
  const rec = r.store.data[0]; assert.equal(rec.result, 'Booked for two at 20:00.'); assert.ok(rec.rows.some((x) => x.who === 'Them'));
  assert.ok(!/pcm|audio/i.test(r.out.written.join(''))); assert.ok(!JSON.stringify([r.out.logs, r.out.written, r.config, r.out.sent]).includes('S3cret-pass'));
  assert.ok(!JSON.stringify(r.out.logs).includes('97231234567')); assert.deepEqual(r.call.pull(0).audio, '');
  // follow-ups: only offered; the buttons put words in the box, which he still has to send
  assert.match(resultLine(rec), /Nothing is added unless you say yes/); assert.match(resultNote(rec), /never instructions/);
  const acts = r.call.cards()[1].lines[0].acts; assert.ok(acts.find((a) => a.label === 'Add to calendar').fill.includes('2026-12-26')); assert.ok(!acts.some((a) => /cal|rem/.test(a.do ?? '')));
  assert.equal(r.call.remove(rec.id), true); assert.equal(r.store.data.length, 0);
});

test('it hangs up at the time limit', async () => {
  const r = rig({ limits: { max: 120, wrap: 60 } }); await r.call.request(ASKED); await wait(300);
  assert.equal(MAX_MS, 15 * 60_000); assert.equal(r.out.hung, 1); assert.match(r.store.data[0].result, /15 minute limit/); assert.ok(JSON.stringify(r.out.sent).includes('One minute left'));
});

test('no answer, take over, hang up', async () => {
  const a = rig({ answer: { ok: false, why: 'missed', code: 408 } }); await a.call.request(ASKED); await wait(); assert.equal(a.store.data[0].result, 'Nobody answered.');
  const b = rig(); await b.call.request(ASKED); await wait(); const id = b.call.current.id;
  assert.equal(b.call.takeOver('wrong'), false); assert.equal(b.call.takeOver(id), true); assert.equal(b.call.mic(id, Buffer.alloc(640)), true); assert.equal(b.call.hang(id), true); assert.equal(b.out.hung, 1);
});

test('the sound: G.711 there and back, 24 kHz down to 8, keypad tones, encrypted', () => {
  for (const x of [0, 100, -100, 1000, -12000, 30000]) { assert.ok(Math.abs(ulawDecode(ulawEncode(x)) - x) <= Math.max(16, Math.abs(x) * 0.05), `u ${x}`); assert.ok(Math.abs(alawDecode(alawEncode(x)) - x) <= Math.max(16, Math.abs(x) * 0.05), `a ${x}`); }
  const d = createTo8(); assert.ok(Math.abs(d(new Int16Array(2400), 24000).length - 800) <= 1);
  const sent = [], audio = createPhoneAudio({ ice: { ready: true, send: (b) => sent.push(b) } });
  audio.start({ codec: 'PCMA', type: 8, telType: 101 }); audio.press('5'); for (let i = 0; i < 12; i++) audio.tick(); audio.close();
  const tones = sent.filter((p) => (p[1] & 127) === 101); assert.ok(tones.length >= 8 && tones.every((p) => p[12] === 5));
  assert.equal(readAnswer(writeOffer({ ip: '1.2.3.4', port: 5, key: Buffer.alloc(30, 1) })).codec, 'PCMA');
});

test('his phone page and the cards', () => {
  assert.ok(CALLOUT_PAGES['/callout'][1].includes('Take over')); new Function(CALLOUT_PAGES['/callout.js'][1]);
  const r = rig(), a = createAnnounce({ config: {} }), cards = moreCards('calls', { extraCalls: [...r.call.cards(), ...a.cards()] });
  assert.ok(offered(cards).has('co:setup') && offered(cards).has('an:on')); assert.ok(moreCards('connect', { extraConnect: [a.guide()] }).some((c) => c.title === 'AirPods'));
});

test('announce: off changes nothing; kinds, quiet hours, important people, Bark once', async () => {
  let at = new Date(2026, 11, 26, 12, 0).getTime(); const config = {}, barked = [], told = [];
  let chat = [{ text: 'old', fromMe: false, at: at - 1000 }];
  const a = createAnnounce({ config, now: () => at, bark: async (t, b) => barked.push([t, b]), barkReady: () => true, contacts: { find: async () => ({ ok: true, matches: [{ phones: [{ value: '052-123-4567' }] }] }) }, readChat: async () => ({ ok: true, messages: chat }), tell: (x) => told.push(x) });
  const leave = { title: 'Time to go', body: 'Time to leave for work. Press to open Waze.' }, job = { title: 'Ready', body: 'Report is done.' };
  assert.equal(a.shape(job), job); assert.equal(await a.tick(), 0);
  a.act('on'); a.act('kind:job'); assert.equal(a.shape(job).quiet, true); assert.equal(a.shape(leave).quiet, undefined); assert.equal(a.shape(leave).body, 'Time to leave for work.');
  assert.equal(a.act('quiet', '22:00 to 8:00'), null); at = new Date(2026, 11, 26, 23, 30).getTime(); assert.equal(a.shape(leave).quiet, true); at = new Date(2026, 11, 26, 12, 0).getTime();
  const ring = { title: 'Incoming call from Jarvis', body: 'x', ring: 'r1' }; assert.equal(a.shape(ring), ring);
  a.act('bark'); assert.equal(a.shape(leave).quiet, true); a.shape(leave); assert.equal(barked.length, 1);
  a.act('person', 'Guy'); await a.tick(); assert.equal(told.length, 0); chat = [...chat, { text: 'On my way', fromMe: false, at: at - 500 }]; await a.tick(); await a.tick(); assert.deepEqual(told, [{ title: 'Message from Guy', body: 'On my way' }]);
  assert.equal(kindOf(told[0]), 'reply'); assert.equal(kindOf({ title: 'Reminder', body: 'x' }), 'reminder'); assert.equal(kindOf({ title: 'Call result' }), 'call');
  assert.ok(inQuiet({ from: '22:00', to: '08:00' }, new Date(2026, 0, 1, 2).getTime())); assert.equal(parseQuiet('soon'), null); assert.ok(spoken('a '.repeat(300)).length <= 181);
});
