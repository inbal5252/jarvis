// What the testing list of 25 December found: Chrome links in a profile with no sign-ins, his number lost inside a sentence, "this week"
// health questions told to export data, NVIDIA's picture service refusing a field, and the phone line answering Jarvis's own voice.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromeOpenArgs, chromeProfiles, findProfile, profileFor } from '../chromeprofiles.mjs';
import { numberIn } from '../sendword.mjs';
import { healthDayLine, healthSummary, parseHealthDay } from '../healthday.mjs';
import { createPictures } from '../pictures.mjs';
import { createMobile } from '../mobile.mjs';

test('links open in his own Chrome, in the profile he chose or used last', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-')), f = path.join(d, 'Local State');
  fs.writeFileSync(f, JSON.stringify({ profile: { last_used: 'Profile 1', info_cache: { Default: { name: 'Work', user_name: 'inbal@work.com' }, 'Profile 1': { name: 'Inbal', user_name: 'inbo5252@gmail.com' }, 'Guest Profile': { name: 'Guest' } } } }));
  const { list, last } = chromeProfiles(f);
  assert.deepEqual(list.map((p) => p.dir), ['Default', 'Profile 1'], 'no guest profile');
  assert.equal(last, 'Profile 1');
  assert.equal(findProfile(list, 'inbo5252')?.dir, 'Profile 1'); assert.equal(findProfile(list, 'my work account')?.dir, 'Default'); assert.equal(findProfile(list, 'nobody'), null);
  assert.equal(profileFor('Default', f), 'Default'); assert.equal(profileFor('Profile 9', f), 'Profile 1', 'a profile that is gone: the last used');
  assert.equal(profileFor('x', path.join(d, 'none')), null, 'no Chrome');
  assert.deepEqual(chromeOpenArgs('https://docs.google.com', 'Profile 1'), ['-a', 'Google Chrome', '--args', '--profile-directory=Profile 1', 'https://docs.google.com']);
});

test('his number is found inside what he said around it', () => {
  assert.equal(numberIn("It's 054-123-4567... never mind, ignore that."), '054-123-4567');
  assert.equal(numberIn('+972 54 123 4567 thanks')?.replace(/\D/g, ''), '972541234567');
  assert.equal(numberIn('zero five four one two three four five six seven')?.replace(/\D/g, ''), '0541234567');
  assert.equal(numberIn('hello there'), null); assert.equal(numberIn('call 911'), null, 'too short');
});

test('"how far did I walk this week" is added up from his days', () => {
  const fri = new Date(2026, 11, 25, 10).getTime(), q = parseHealthDay('How far did I walk this week?', fri);
  assert.deepEqual(q.span, [0, 5]); assert.equal(q.what, 'distance');
  const life = { metrics: [{ key: 'distance', title: 'Walking and running', series: [9, 1, 2, 3, 4, 5, 6], last: 6, day: '2026-12-25', d: 2, unit: 'km' }] };
  assert.match(healthDayLine(life, q, fri), /^You walked and ran 21 km this week, over the 6 days/);
  assert.ok(parseHealthDay('How many steps did I take last week?', fri).span);
  assert.match(healthSummary(life, fri), /Walking and running .*newest 6 km on 2026-12-25/); assert.match(healthSummary(null), /No health data/);
});

test('NVIDIA pictures are asked without the field it refuses', async () => {
  const sent = [];
  const p = createPictures({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'pic-')), keys: async () => [], nvidia: async () => 'k', fetchImpl: async (url, o) => { sent.push([url, JSON.parse(o.body)]); return { ok: true, status: 200, json: async () => ({ artifacts: [{ base64: Buffer.from('x').toString('base64'), finishReason: 'SUCCESS' }] }) }; } });
  const r = await p.run({ kind: 'make', prompt: 'A red fox in the snow' });
  assert.equal(r.ok, true); assert.match(sent[0][0], /flux\.2-klein-4b$/); assert.equal('seed' in sent[0][1], false);
});

const zz = (ms) => new Promise((r) => setTimeout(r, ms));
test('on a call, Jarvis’s own words coming back are not a turn, and a lone "okay" does not stop him', async () => {
  let words = 'what time is it'; const said = [], asked = []; const m = createMobile({ getConfig: () => ({ mobileOn: true }), setConfig() {}, hear: async () => words, pages: {}, channel: (o) => ({ poll: async () => { const r = await o.inbox.readNew({ after: Math.max(0, ...asked.map((x) => x.rowid)) }); for (const x of r.messages) { asked.push(x); await o.send({ text: 'It is ten past nine in the morning.', row: x.rowid }); } return { idle: true }; } }) });
  const wav = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4000)]), l = m.attach({ sound() {}, tell: (t) => said.push(t), hangUp() {} });
  await l.hear(wav); await zz(20); assert.equal(asked.length, 1); assert.deepEqual(said, ['It is ten past nine in the morning.']);
  words = 'ten past nine in the morning'; const r = await l.hear(wav); await zz(20); assert.equal(asked.length, 1, 'his own voice is not a question'); assert.equal(r.words, false);
  words = 'Okay.'; await l.hear(wav, { cut: true }); await zz(20); assert.equal(asked.length, 1, 'a filler over him is nothing');
  words = 'and the weather tomorrow'; await l.hear(wav); await zz(20); assert.equal(asked.length, 2, 'real words still are'); l.detach();
});
test('things said one after another while he is busy are answered together, in one reply', async () => {
  let words = '', open; const gate = new Promise((r) => { open = r; }), got = [];
  const m = createMobile({ getConfig: () => ({ mobileOn: true }), setConfig() {}, hear: async () => words, pages: {}, channel: (o) => ({ poll: async () => { await gate; const r = await o.inbox.readNew({ after: 0 }); got.push(...r.messages); return { idle: true }; } }) });
  const wav = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4000)]), l = m.attach({ sound() {}, tell() {}, hangUp() {} });
  words = 'open notes'; await l.hear(wav); words = 'and what time is it'; await l.hear(wav); open(); await zz(20);
  assert.equal(got.length, 1); assert.match(got[0].text, /2 things one after another/); assert.match(got[0].text, /1\. open notes\n2\. and what time is it/); l.detach();
});

// The second round of 25 December.
import { parseCallMe } from '../callme.mjs';
import { parseCalendarAdd } from '../calendaradd.mjs';
import { spokenNumber } from '../messages.mjs';
import { createSendWord } from '../sendword.mjs';
test('"open Google Docs and call me when you are done" keeps the job, and "add an event … and then open it" is no event called "And then open it"', () => {
  assert.equal(parseCallMe("Open Google Docs and call me when you're done.").task, 'Open Google Docs'); assert.equal(parseCallMe('call me when you are done').task, undefined);
  assert.equal(parseCalendarAdd('Add an event to my Google Calendar tomorrow at 5 and then open it'), null); assert.equal(parseCalendarAdd('Add a dentist appointment to my calendar tomorrow at 3').title, 'Dentist appointment');
});
test('a number said with the country code and the 0 is still his number', () => {
  assert.equal(spokenNumber('+972 054 123 4567', 'IL'), '+972541234567'); assert.equal(spokenNumber('972 054 123 4567', 'IL'), '+972541234567'); assert.equal(spokenNumber('054 123 4567', 'IL'), '+972541234567');
});
test('asked for his number, anything else he says is answered as itself, not with "that is not a phone number"', async () => {
  const w = createSendWord({ contacts: { find: async () => ({ ok: true, matches: [] }), me: async () => ({ ok: false }) }, me: async () => null, address: (p) => (p.phones?.[0] ? { address: p.phones[0].value } : null), number: (t) => spokenNumber(t, 'IL'), deliver: async () => 'Outcome: SENT. ok' });
  assert.match(await w.handle('send a WhatsApp to myself saying hello'), /own number/);
  assert.equal(w.handle('How far did I walk this week?'), null, 'not about the number: it goes on as a question');
  assert.equal(w.waiting(), false);
});
test('when NVIDIA refuses every picture (it has since 19 December), the free picture service makes it', async () => {
  const img = Buffer.alloc(3000, 7), seen = [];
  const p = createPictures({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'pic2-')), keys: async () => [], nvidia: async () => 'k', fetchImpl: async (url) => { seen.push(url); if (/nvidia/.test(url)) return { ok: true, status: 200, json: async () => ({ artifacts: [{ base64: 'eA==', finishReason: 'CONTENT_FILTERED' }] }) }; return { ok: true, status: 200, headers: { get: () => 'image/jpeg' }, arrayBuffer: async () => img }; } });
  const r = await p.run({ kind: 'make', prompt: 'A red fox in the snow' });
  assert.equal(r.ok, true); assert.match(seen.at(-1), /^https:\/\/image\.pollinations\.ai\/prompt\/A%20red%20fox/);
});
