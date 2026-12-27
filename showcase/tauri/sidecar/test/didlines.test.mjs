import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'did-'));
process.env.HOME = TMP; process.env.USERPROFILE = TMP; delete process.env.ROAMIES_DATA_DIR; // before the modules are loaded
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
const { didLine, failLine, fromReply, joinDid, taskFacts, saysCouldNot, shortTopic } = await import('../didlines.mjs');
const { buildWrapUp } = await import('../wrapup.mjs');
const { buildWeek } = await import('../weekreview.mjs');
const { briefingFacts } = await import('../proactive.mjs');

const now = new Date(2026, 11, 25, 21, 0).getTime(), at = now - 3600e3; // a Friday evening
const step = (name, args, did) => ({ type: 'step', data: { name, args, ...(did ? { did } : {}) } });
const ok = (tool, result = 'ok', extra = {}) => ({ type: 'result', data: { tool, result, ...extra } });
const bad = (tool, result) => ({ type: 'error', data: { tool, result } });
const rec = (instruction, events, result, o = {}) => ({ instruction, source: 'live', status: 'done', startedAt: at, events, result, ...o });

const calArgs = { server: 'composio', tool: 'calendar_create', args: JSON.stringify({ title: 'Dentist', start: '2026-12-29T10:00:00' }) };
const cal = rec('Add the dentist to my calendar on Tuesday at 10', [step('use_connection', { ...calArgs, args: '[50 chars]' }, taskFacts('use_connection', calArgs)), ok('use_connection', 'Added')], 'Done, sir.');
assert.equal(didLine(cal, now), 'I added “Dentist” to your calendar for Tuesday at 10:00.');

// plain requests are never mentioned
for (const t of [
  rec('open calendar', [step('open', { target: 'Calendar' }), ok('open', 'Opened Calendar')], 'I have opened Calendar for you.'),
  rec('What is the weather?', [step('web_search', {}), ok('web_search')], 'It is cool and cloudy.'),
  rec('Focus for 30 seconds', [step('start_focus', {}), ok('start_focus')], 'Focus is on.'),
  rec('Set a timer', [step('remember_commitment', { kind: 'reminder', text: 'generic timer' }), ok('remember_commitment')], 'Set.'),
]) { assert.equal(didLine(t, now), null, t.instruction); assert.equal(failLine(t), null); }
const stopped = rec('Find me a microphone', [step('web_search', {}), ok('web_search')], 'I found', { status: 'stopped' });
assert.equal(didLine(stopped, now), null); assert.equal(failLine(stopped), null);

const job = rec('Find three good microphones under a hundred dollars and compare them', [], 'I compared the Samson Q2U, the Razer Seiren Mini and the Snowball, sir. Want more?', { source: 'job' });
assert.equal(didLine(job, now), 'I compared the Samson Q2U, the Razer Seiren Mini and the Snowball.');
assert.equal(didLine({ ...job, result: 'Here are three options.' }, now), 'I finished the job you gave me: three good microphones under a hundred.');

const msgArgs = { to: 'Erez', text: 'secret words', channel: 'whatsapp' };
const sent = rec('Tell Erez secret words', [step('message_contact', { to: '[4 chars]', text: '[12 chars]', channel: 'whatsapp' }, taskFacts('message_contact', msgArgs)), ok('message_contact', '[208 chars]', { outcome: 'ok' })], 'I sent Erez "secret words".');
assert.equal(didLine(sent, now), 'I sent Erez your WhatsApp.');
const failed = rec('Tell Erez secret words', [step('message_contact', {}, taskFacts('message_contact', msgArgs)), ok('message_contact', '[90 chars]', { outcome: 'no' })], 'WhatsApp didn\'t open.', { status: 'failed' });
assert.equal(failLine(failed), "I couldn't send your WhatsApp to Erez (WhatsApp didn't open).");
assert.equal(didLine(failed, now), null);
assert.equal(failLine(rec('What is on my screen?', [], 'I could not capture your screen due to a system error.')), 'I could not capture your screen due to a system error.');

const doc = rec('Write a letter to my landlord', [step('write_file', { path: '~/Desktop/Letter_to_Landlord.docx', content: '[541 chars]' }), ok('write_file', 'Created')], 'It is on your desktop.');
assert.equal(didLine(doc, now), 'I made Letter_to_Landlord.docx.');
const img = rec('Generate me an image of gold', [step('run_command', { command: 'python3 -c "img.save(\'x.png\')"' }), ok('run_command')], 'I have generated and saved an image of gold to your desktop, sir.');
assert.equal(didLine(img, now), 'I generated and saved an image of gold to your desktop.');

// local shortcuts
assert.match(fromReply('Added: Dentist, Tuesday 29 December at 10:00.', '', now), /^added “Dentist” to your calendar for Tuesday at 10:00$/);
assert.equal(fromReply('Sent to Erez on WhatsApp.'), 'sent Erez your WhatsApp');
assert.equal(fromReply('Sent to his iPhone, and Apple accepted it.'), null);
assert.equal(fromReply('Made the picture and opened it: a.png', 'Make me a picture of a red fox in the snow.'), 'made a picture of a red fox in the snow');
assert.equal(fromReply('It is ten o’clock.'), null);

assert.equal(joinDid(['a', 'b', 'c']), 'Today I a, b, and c.');
assert.equal(joinDid(['a', 'b', 'c', 'd', 'e', 'f']), 'Today I a, b, c, d, and 2 more things.');
assert.equal(joinDid([]), null);
assert.ok(saysCouldNot('I cannot access your calendar at the moment.'));
assert.ok(!saysCouldNot('I can’t wait to hear how it goes.'));
assert.ok(!saysCouldNot('Sent. If you can’t see it, tell me.'));
assert.equal(shortTopic('Hey Jarvis, can you organize my downloads folder by type and date please'), 'your downloads folder by type');

// wrap-up, week and briefing use these lines, never his words back
const open = rec('open calendar', [step('open', {}), ok('open')], 'I have opened Calendar.');
const w = buildWrapUp({ now, tasks: [open, cal, sent] });
assert.match(w.text, /Today I added “Dentist” to your calendar for Tuesday at 10:00 and sent Erez your WhatsApp\./);
assert.ok(!/open calendar|secret|tasks? finished/.test(w.text), w.text);
assert.match(buildWeek({ now, tasks: [open, cal] }).text, /I added “Dentist”/);
assert.equal(briefingFacts({ now: now + 12 * 3600e3, tasks: [cal] }).did.startsWith('Yesterday I added “Dentist”'), true);

// the status: a reply that says it could not, with nothing changed, is a failure
const h = await import('../taskhistory.mjs');
const a = h.startTask({ instruction: 'x' }); await h.finishTask(a, { status: 'done', result: 'I could not capture your screen due to a system error.' });
assert.equal((await h.getTask(a)).status, 'failed');
const b = h.startTask({ instruction: 'y' });
await h.logEvent(b, { type: 'step', data: { name: 'write_file', args: { path: 'a.txt' } } }); await h.logEvent(b, { type: 'result', data: { tool: 'write_file', result: 'Created' } });
await h.finishTask(b, { status: 'done', result: 'I could not open it, but the file is saved.' });
assert.equal((await h.getTask(b)).status, 'done');
// today's log errors: skip_ad is a step act_in_app accepts, and "when it appears" is answered without the model
const { ACT_DOS } = await import('../actions.mjs'); const { SKIP_WORDS } = await import('../skipad.mjs');
assert.ok(ACT_DOS.includes('skip_ad') && ACT_DOS.includes('open_tab'));
for (const x of ['skip the ad when it appears', 'Skip the ad when the option shows up.', 'skip the ad']) assert.ok(SKIP_WORDS.test(x), x);
assert.ok(!SKIP_WORDS.test('skip the ad and like the video'));
assert.ok(!saysCouldNot('I can’t read that out, because it’s a password.'));
console.log('didlines ok');
