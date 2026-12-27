// Several steps, closing apps, the calendar without a model, WhatsApp in his own words, and one conversation per "Hey Jarvis".
import assert from 'node:assert/strict'; import test from 'node:test';
import { noWaiting } from '../quick.mjs'; import { createBigJobs, isBigJob, parseJobTalk } from '../bigjob.mjs'; import { choose, closeApps, parseCloseApps } from '../closeapps.mjs'; import { calendarLine, parseCalendarAsk } from '../calendarask.mjs';
import { createSendWord, parseSend, parseSendDefault } from '../sendword.mjs'; import { createFinisher, suspicious } from '../finisher.mjs'; import { rememberContacts } from '../contacts.mjs'; import { HEY_END,  } from '../hey.mjs'; import { calendarPlan, KNOWN_ACTIONS } from '../composio.mjs';
const zz = (ms) => new Promise((r) => setTimeout(r, ms)), NOW = new Date(2026, 11, 23, 15, 0).getTime();
test('close the apps that are not in the Dock: only those, never Finder, Jarvis or what he runs in, never when the Dock can’t be read', async () => {
  for (const s of ["close all the apps that aren't saved in my doc", 'Close all apps not in my dock', 'quit every app except the ones in my Dock', 'Hey Jarvis, can you close all the open apps that are not in the dock please']) assert.deepEqual(parseCloseApps(s), { keep: 'dock' }, s);
  assert.deepEqual(parseCloseApps('close all apps except Spotify and Chrome'), { keep: ['spotify', 'chrome'] }); for (const s of ['close Safari', 'close all windows', 'close the tab', 'close my eyes']) assert.equal(parseCloseApps(s), null, s);
  const a = (name, id, pid) => ({ name, id, pid }), all = [a('Finder', 'com.apple.finder', 1), a('Safari', 'com.apple.Safari', 2), a('Notes', 'com.apple.Notes', 3), a('Terminal', 'com.apple.Terminal', 4), a('Tailscale', 'io.tailscale.ipn.macsys', 5), a('TextEdit', 'com.apple.TextEdit', 6)], dock = [{ id: 'com.apple.Safari', name: 'Safari' }];
  assert.deepEqual(choose({ apps: all, dock }, 'dock', new Set([4])).go.map((x) => x.name), ['Notes', 'TextEdit']); assert.deepEqual(choose({ apps: all, dock }, ['safari', 'notes']).go.map((x) => x.name), ['Terminal', 'TextEdit']);
  let open = all, asked = []; const o = { list: async () => ({ apps: open, dock }), quit: async (p) => { asked = p; open = open.filter((x) => x.name !== 'Notes'); }, own: async () => new Set([4]), sleep: async () => {} };
  const line = await closeApps({ keep: 'dock' }, o); assert.deepEqual(asked, [3, 6]); assert.match(line, /I closed 1 app: Notes\. Still open: TextEdit\..*save.*left Terminal and Tailscale open/); asked = null;
  assert.match(await closeApps({ keep: 'dock' }, { ...o, list: async () => ({ apps: all, dock: [] }) }), /closed nothing/); assert.equal(asked, null); assert.match(await closeApps({ keep: 'dock' }, { ...o, list: async () => { throw new Error('x'); } }), /closed nothing/);
});
test('which requests are a job with steps', () => {
  for (const s of ['open Notes, write a shopping list and then open Spotify', 'organize my downloads folder by type', 'rename all the screenshots on my desktop', 'find my essay, copy it and email it to me', 'close all the tabs in Chrome', 'research the best headphones and make a document with a table']) assert.ok(isBigJob(s), s);
  for (const s of ['open Safari and Chrome', 'open Spotify', 'play music and turn the volume up', 'tell me a joke and then another', 'remind me to buy milk and eggs', 'send a message to Erez and Amit', 'what is the capital of France and Spain', 'open YouTube and search for cats', 'ask the Scout to find headphones and open them', 'hi', '']) assert.ok(!isBigJob(s), s);
  assert.equal(parseJobTalk("how's it going?"), 'how'); assert.equal(parseJobTalk('stop'), 'stop'); assert.equal(parseJobTalk('stop the music'), null);
});
const ev = (id, name, result, isError = false) => [{ type: 'tool_call_start', toolCallId: id, name, args: {} }, { type: 'tool_call_end', toolCallId: id, result, isError }], say = (text) => [{ type: 'text_delta', text }, { type: 'turn_end' }];
test('a job goes on until it is done, is never left at a promise, and says only what ran', async () => {
  const rounds = [[...say('I will open Notes now.')], [...ev('1', 'open', 'Opened Notes'), ...say('I am going to write the list next.')], [...ev('2', 'type_in_window', 'Typed'), ...say('Your list is in Notes.')]], prompts = [], said = [];
  const j = createBigJobs({ work: async function* (o) { prompts.push(o); yield* rounds.shift() ?? say('x'); }, done: (x) => said.push(x) }); assert.match(j.add('open Notes and write a list'), /On it/); await zz(20);
  assert.equal(said[0].line, 'Your list is in Notes.'); assert.equal(prompts.length, 3); assert.equal(prompts[1].again, true); assert.equal(prompts[0].maxTurns, 60); assert.ok(prompts[0].slot === prompts[2].slot); assert.equal(j.busy, false);
  let n = 0; const k = createBigJobs({ work: async function* () { n++; yield* say('Done, everything is closed.'); }, done: (x) => said.push(x) }); k.add('close all the tabs'); await zz(20); assert.match(said[1].line, /could not do that/); assert.ok(n <= 2);
});
test('a model that breaks off is followed by another, told what is already done; stop stops; a second job waits its turn', async () => {
  let n = 0; const seen = [], said = []; const j = createBigJobs({ work: async function* (o) { seen.push(o.prompt); if (!n++) { yield* ev('1', 'write_file', 'Wrote a.txt'); yield { type: 'error', error: new Error('429') }; return; } yield* ev('2', 'open', 'Opened'); yield* say('Both are done.'); }, done: (x) => said.push(x.line) });
  j.add('write a.txt and open it'); await zz(20); assert.match(seen[1], /already started[\s\S]*write_file[\s\S]*Wrote a\.txt/); assert.deepEqual(said, ['Both are done.']);
  const lines = [], s = createBigJobs({ work: async function* ({ signal }) { yield* ev('1', 'open', 'ok'); await new Promise((r) => signal.addEventListener('abort', r)); }, done: (x) => lines.push(x.line) }); s.add('a and b'); await zz(5); assert.match(s.add('c and d'), /^Sure, right after this one\.$/); assert.match(s.talk('how'), /^I am opening something for “a and b”\. 1 step so far.*1 more waiting/); assert.equal(s.talk('stop'), 'Stopping, and the one that waited too.'); await zz(10); assert.deepEqual(lines, ['Stopped. 1 step was already done.']); assert.equal(s.busy, false);
});
test('every model full for a minute: the job waits and goes on; full for hours: it says until when; the same job twice is one job', async () => {
  let n = 0, waited = 0; const lines = [], seen = [], none = () => { throw new Error('no model is ready for it'); };
  const j = createBigJobs({ rest: () => { waited++; return 5; }, work: async function* (o) { seen.push(o.prompt); if (++n < 3) none(); yield* ev('1', 'open', 'Opened'); yield* say('It is open.'); }, done: (x) => lines.push(x.line) });
  j.add('open a and b'); await zz(5); assert.match(j.add('Open a and b.'), /already on that/); assert.equal(j.view()?.resting, true); assert.match(j.talk('how'), /goes on by itself/); await zz(1200); assert.deepEqual(lines, ['It is open.']); assert.equal(waited, 2);
  const k = createBigJobs({ rest: () => 3 * 3600_000, work: async function* () { none(); }, done: (x) => lines.push(x.line) }); k.add('open c and d'); await zz(20); assert.match(lines[1], /free limit.*Nothing was changed.*after \d\d:\d\d/);
  const s = createBigJobs({ rest: () => 60_000, work: async function* () { none(); }, done: (x) => lines.push(x.line) }); s.add('open e and f'); await zz(5); s.talk('stop'); await zz(5); assert.match(lines[2], /^Stopped/);
});
test('one hiccup of the server is not the end of a job, and the library mending a request is not a limit', async () => {
  const run = async (list, o) => { const out = []; try { for await (const e of noWaiting((async function* () { yield* list; })(), { model: 'm', ...o })) out.push(e.type); } catch (e) { out.push(e.message); } return out; };
  const bad = { type: 'retry', reason: 'provider_error', attempt: 1 }, ok = { type: 'text_delta', text: 'a' };
  assert.deepEqual(await run([bad, ok], { patient: true }), ['retry', 'text_delta']); assert.match((await run([bad, { ...bad, attempt: 2 }, ok], { patient: true })).at(-1), /at its limit/); assert.match((await run([bad, ok], {})).at(-1), /at its limit/);
  assert.deepEqual(await run([{ ...bad, silent: true }, ok], {}), ['retry', 'text_delta']); assert.match((await run([{ ...bad, reason: 'rate_limit' }, ok], { patient: true })).at(-1), /rate_limit/);
});
test('the calendar, asked in plain words', () => {
  const k = (s) => parseCalendarAsk(s, NOW)?.name ?? null; for (const [s, w] of [["what's on my calendar tomorrow", 'tomorrow'], ['do I have anything on Friday', 'on Friday'], ['check my calendar', 'today'], ["what's on my schedule this week", 'in the next seven days'], ["what's on my mind", null], ['what do I have to do', null]]) assert.equal(k(s), w, s);
  const at = (h) => new Date(2026, 11, 24, h).getTime(); assert.equal(calendarLine([{ title: 'Gym', start: at(18) }, { title: 'Dentist', start: at(9) }], { name: 'tomorrow' }), 'You have 2 things tomorrow. At 09:00: Dentist. At 18:00: Gym.'); assert.match(calendarLine([], { name: 'today' }), /nothing on your calendar today/);
});
test('adding to the calendar works when Composio offers no search', async () => {
  const p = await calendarPlan({ args: { title: 'Dentist', start: '2026-12-24T15:00:00' }, run: async (n) => { throw new Error(`composio has no tool called ${n}. Call connection_tools to see its tools.`); } }); assert.equal(p.create, 'GOOGLECALENDAR_CREATE_EVENT'); assert.equal(p.read, 'GOOGLECALENDAR_EVENTS_GET'); assert.match(KNOWN_ACTIONS, /GOOGLECALENDAR_EVENTS_LIST/);
});
test('a message in the ways he says it', async () => {
  const e = (s) => { const p = parseSend(s); return p && [p.who ?? null, p.text ?? null, p.channel ?? null].join('|'); };
  for (const [s, w] of [['send a message to Erez in WhatsApp that I am late', 'Erez|I am late|whatsapp'], ['message Erez on WhatsApp hi there', 'Erez|hi there|whatsapp'], ['open WhatsApp and send a message to Erez saying hi', 'Erez|hi|whatsapp'], ['I want to send a WhatsApp to Erez saying hi', 'Erez|hi|whatsapp'], ['send hi to Erez on WhatsApp', 'Erez|hi|whatsapp'], ['tell Erez on WhatsApp that I am late', 'Erez|I am late|whatsapp'], ['send my mom a WhatsApp saying good night', 'mom|good night|whatsapp'], ['send a WhatsApp message', '||whatsapp'], ['send the report to Dana', null], ['send an email to Erez', null], ['tell me a joke', null], ['open WhatsApp', null], ['tell Instinct to call', null]]) assert.equal(e(s), w, s);
  assert.equal(parseSendDefault('always use WhatsApp for messages'), 'whatsapp'); assert.equal(parseSendDefault('use WhatsApp'), null);
  const people = [{ name: 'Erez', phones: [{ value: '1' }] }], sent = [], via = {}; let looks = 0; const book = rememberContacts({ me: async () => null, find: async (q) => { looks++; return { ok: true, matches: people.filter((p) => p.name.toLowerCase() === q.toLowerCase()) }; } });
  const w = createSendWord({ contacts: book, address: () => ({ address: '+9721' }), prefer: { get: (n) => via[n] ?? null, set: (n, c) => { via[n] = c; } }, deliver: async (j) => { sent.push([j.to, j.text, j.channel]); return 'Outcome: SENT. ok'; } });
  assert.equal(await w.handle('send a message'), 'Who should I send it to?'); assert.equal(await w.handle('Erez'), 'What should I say to Erez?'); assert.equal(await w.handle('on my way'), 'Sent to Erez.'); assert.equal(await w.handle('send it through WhatsApp'), 'Sent to Erez on WhatsApp.'); assert.deepEqual(sent, [['Erez', 'on my way', 'imessage'], ['Erez', 'on my way', 'whatsapp']]);
  assert.equal(await w.handle('text Erez saying hi'), 'Sent to Erez on WhatsApp.', 'the app he used last for him'); assert.equal(looks, 1, 'Contacts is asked once'); assert.equal(await w.handle('tell the driver I am late'), null); assert.equal(await w.handle('tell Zed I am late'), null, 'not in his contacts: the chat answers'); assert.equal(w.waiting(), false);
});
test('no answer is never the end: silence and “looked at the tools” are finished by the worker, a promise at once and without a second opinion', async () => {
  assert.equal(suspicious({ words: 'why is the sky blue', reply: '', calls: [] }).why, 'silent'); assert.equal(suspicious({ words: 'uh', reply: '', calls: [] }), null); assert.equal(suspicious({ words: "what's on my calendar tomorrow", reply: 'Let me see, nothing comes up.', calls: [{ name: 'connection_tools', result: 'x' }] })?.why, 'only_looked');
  let judged = 0; const f = createFinisher({ judge: async () => { judged++; return '{"verdict":"done"}'; }, work: async function* () { yield* ev('1', 'open', 'Opened Notes'); yield* say('Notes is open.'); }, speak: async function* (l) { yield { type: 'text_delta', text: l }; } }); let out = '';
  for await (const e of f.after({ words: 'open Notes', reply: 'I will open Notes for you now.', calls: [] })) if (e.type === 'text_delta') out += e.text; assert.equal(out, 'Notes is open.'); assert.equal(judged, 0);
});
test('Hey Jarvis: he can go on talking, and ends it in his own words', () => {
  for (const s of ['stop', 'thanks Jarvis', "that's all", 'OK, bye', 'thank you very much']) assert.ok(HEY_END.test(s), s); for (const s of ['stop the music', 'thank Erez for me', 'done with homework, what next']) assert.ok(!HEY_END.test(s), s);
});
