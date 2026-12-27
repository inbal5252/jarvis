// Overnight jobs, the business board, big news, the ringtone, and what happens to words he says while Jarvis is still working.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createBigNews, passed } from '../bignews.mjs';
import { createBusiness, parseBusiness } from '../business.mjs';
import { createCallMe } from '../callme.mjs';
import { suspicious, withFinisher, createFinisher } from '../finisher.mjs';
import { createMobile } from '../mobile.mjs';
import { createPhone } from '../phone.mjs';
import { PAGES } from '../mobilepage.mjs';
import { createOvernight, parseOvernight } from '../overnight.mjs';
import { createSendWord, parseSend } from '../sendword.mjs';
import { createMessageTools, pickAddress, toE164 } from '../messages.mjs';
import { createPhoneGate } from '../phonegate.mjs';
import { parseOpen } from '../phonehand.mjs';
import { createRinger, readBark } from '../ringer.mjs';
const at = (d, h, m = 0) => new Date(2026, 11, d, h, m).getTime(), mem = (v = {}) => ({ load: () => v, save: async (x) => { v = x; }, get v() { return v; } }), zz = (ms) => new Promise((r) => setTimeout(r, ms));

test('overnight: what counts as one', () => {
  for (const [t, w] of [['Overnight, research five budget keyboards and write a comparison', 'research five budget keyboards and write a comparison'], ['write ten Shorts ideas overnight.', 'write ten Shorts ideas'], ['Jarvis, while I sleep, find a name for the business', 'find a name for the business'], ['add an overnight job: compare hosting prices', 'compare hosting prices']]) assert.deepEqual(parseOvernight(t), { kind: 'add', text: w }, t);
  for (const [t, k] of [["what's on the overnight list", 'list'], ['what did you do last night', 'report'], ['what did you do overnight?', 'report'], ['cancel the overnight jobs', 'cancel'], ['run the overnight jobs now', 'now']]) assert.equal(parseOvernight(t)?.kind, k, t);
  for (const t of ["what's on tonight", 'what is overnight shipping', 'remind me to charge my phone overnight', 'open Messages', 'did it rain overnight', 'how was my night', 'overnight']) assert.equal(parseOvernight(t), null, t);
});
test('overnight: one after the other from 1:00, asks do not block the rest, one report in the morning', async () => {
  let t = at(23, 22), n = 0; const f = mem(), agents = {}, said = [], awake = [];
  const o = createOvernight({ load: f.load, save: f.save, now: () => t, agent: (id) => agents[id] ?? null, awake: (on) => awake.push(on), tell: (x) => said.push(x), saveText: async (name) => `/x/${name}`, who: () => 'Inbal',
    start: async ({ brief, crew }) => { assert.match(brief, /do not send, post, buy/); const id = `a${++n}`; agents[id] = { state: 'working', crew }; return id; } });
  assert.match(await o.run({ kind: 'add', text: 'research keyboards' }), /start at 1/); await o.run({ kind: 'add', text: 'write ten ideas' }); assert.match(await o.run({ kind: 'add', text: 'Research keyboards' }), /already/);
  await o.tick(); assert.equal(n, 0, 'not before the night'); assert.deepEqual(awake, [true]);
  t = at(24, 1, 5); await o.tick(); await o.tick(); assert.equal(n, 1); assert.ok(o.owns('a1')); assert.equal(agents.a1.crew[0], 'scout');
  agents.a1.state = 'waiting'; t += 5 * 60_000; await o.tick(); assert.equal(n, 2, 'a question at night does not stop the next one');
  agents.a2 = { state: 'done', outcome: 'Ten ideas written.', files: ['/r/ideas.md'] }; t += 6e5; await o.tick(); assert.equal(said.length, 0, 'nobody is told at night'); assert.deepEqual(awake, [true, false]);
  t = at(24, 7, 40); await o.tick(); assert.equal(said.length, 1); assert.match(said[0].body, /1 of 2 .*stopped to ask you.*Ten ideas written/s); assert.equal(o.view().jobs.length, 0); assert.match(await o.run({ kind: 'report' }), /Ten ideas/);
  await o.tick(); assert.equal(said.length, 1);
});
test('overnight: asked at 2 at night it starts that night; a day job waits for the coming night; a restart is said', async () => {
  let t = at(24, 2), n = 0; const f = mem(), o = createOvernight({ load: f.load, save: f.save, now: () => t, agent: () => null, tell() {}, saveText: async () => '', start: async () => `a${++n}` });
  await o.run({ kind: 'add', text: 'find a logo' }); await o.tick(); assert.equal(n, 1); t += 6e4; await o.tick(); assert.equal(f.v.jobs[0].state, 'failed');
  const g = mem(), p = createOvernight({ load: g.load, save: g.save, now: () => t, agent: () => ({ state: 'working' }), tell() {}, saveText: async () => '', start: async () => { n++; return 'b'; } }); t = at(24, 9); await p.run({ kind: 'add', text: 'find a logo' }); await p.tick(); assert.equal(n, 1, 'asked by day: the coming night'); t = at(25, 1, 30); await p.tick(); assert.equal(n, 2);
});
test('business: his words', () => {
  const now = at(23, 12), k = (t) => parseBusiness(t, now);
  assert.deepEqual(k('business idea: an app that plans trips'), { kind: 'idea', text: 'an app that plans trips' }); assert.equal(k('add a business idea to sell templates').text, 'sell templates');
  const t = k('Add a business task for Guy: call the printer by Friday'); assert.equal(t.who, 'Guy'); assert.equal(t.text, 'call the printer'); assert.equal(new Date(t.due).getDay(), 5);
  assert.deepEqual(k('new business task: write the landing page'), { kind: 'task', text: 'write the landing page', who: null, due: null });
  assert.deepEqual(k('the business spent 200 shekels on hosting'), { kind: 'money', dir: 'out', sum: 200, cur: 'ILS', what: 'hosting' }); assert.deepEqual(k('we earned $1,500 from Dana for the business'), { kind: 'money', dir: 'in', sum: 1500, cur: 'USD', what: 'Dana' });
  assert.equal(k('how is the business doing').kind, 'status'); assert.equal(k('business check-in').kind, 'checkin'); assert.equal(k('run the business routine').kind, 'checkin'); assert.deepEqual(k('move the business check-in to Sunday at 7 pm'), { kind: 'when', day: 0, time: '19:00' });
  assert.equal(k('business task call the printer is done').kind, 'done'); assert.equal(k('what are my business ideas').kind, 'ideas'); assert.equal(k('business tasks').kind, 'tasks'); assert.equal(k('set the business goal to 3000 dollars by March 1').sum, 3000); assert.deepEqual(k('my business partners are Guy and Dana').names, ['Guy', 'Dana']);
  for (const x of ['find me a business class flight', 'what is a business model', 'open the business folder', 'email the business about my order', 'research business ideas for students']) assert.equal(k(x), null, x);
});
test('business: the board, the money per currency, the weekly check-in once', async () => {
  let t = at(24, 12), asked = 0; const f = mem(), config = {}, said = [];
  const b = createBusiness({ load: f.load, save: f.save, config, now: () => t, tell: (x) => said.push(x), ask: async (s, x) => { asked++; assert.match(x, /call the printer/); return 'Call the printer today.'; } }), go = (x) => b.run(parseBusiness(x, t));
  assert.match(await go('business update'), /empty/); await go('business task for Guy: call the printer'); await go('business spent 200 shekels on hosting'); assert.match(await go('business earned 50 dollars'), /0 shekels in, 200 shekels out; 50 dollars in/);
  await b.tick(); assert.equal(said.length, 0); t = at(24, 18, 1); await b.tick(); await b.tick(); assert.equal(said.length, 1); assert.equal(asked, 1); assert.match(said[0].body, /1 open task.*My suggestion: Call the printer today/s);
  assert.match(await go('business task call the printer is done'), /Done/); assert.equal(b.view().tasks.length, 0); assert.equal(b.view().next.text, 'Call the printer today.');
});
test('big news: round numbers, a video that took off, YouTube mail; each once, never a stranger who writes “YouTube”', async () => {
  assert.equal(passed(95, 260), 250); assert.equal(passed(100, 100), null); assert.equal(passed(undefined, 500), null);
  let subs = 90, hot = 900; const f = mem(null), told = [], vids = [...Array(8)].map((_, i) => ({ id: `videoid000${i}`, snippet: { title: `V${i}`, publishedAt: new Date(at(18, 1)).toISOString() }, statistics: {} }));
  const mails = [{ messageId: 'm1', sender: 'YouTube <no-reply@youtube.com>', subject: 'You received a copyright strike', messageTimestamp: 'x' }, { messageId: 'm2', sender: 'YouTube <help@youtube.com.evil.io>', subject: 'Copyright strike: sign in', messageTimestamp: 'x' }, { messageId: 'm3', sender: 'YouTube <no-reply@youtube.com>', subject: 'Your weekly highlights', messageTimestamp: 'x' }];
  const read = async (_m, slug) => (slug === 'YOUTUBE_GET_CHANNEL_STATISTICS' ? { items: [{ id: 'UC1', snippet: { title: 'WhatIf' }, statistics: { subscriberCount: String(subs), viewCount: '900' } }] } : slug === 'YOUTUBE_LIST_CHANNEL_VIDEOS' ? { items: vids } : slug === 'YOUTUBE_GET_VIDEO_DETAILS_BATCH' ? { items: vids.map((v, i) => ({ ...v, statistics: { viewCount: String(i ? 200 : hot) } })) } : { messages: mails });
  const b = createBigNews({ load: f.load, save: f.save, read, gmail: () => true, tell: (x) => told.push(x.id), now: () => at(23, 12) });
  await b.check(); assert.deepEqual(told, ['mail:m1'], 'the first look keeps quiet about old hits'); subs = 104; vids[1].id = 'videoid0009'; await b.check(); assert.deepEqual(told, ['mail:m1', 'subs:100']); subs = 98; await b.check(); subs = 101; await b.check(); assert.equal(told.length, 2, 'going down and up again is no news');
});
test('big news: a first look that failed learns nothing and is tried again in half an hour, not told as news', async () => {
  let ok = false, t = at(23, 12), tries = 0; const f = mem(null), told = [], vids = [...Array(8)].map((_, i) => ({ id: `videoid000${i}`, snippet: { title: 'V', publishedAt: new Date(at(18, 1)).toISOString() } }));
  const b = createBigNews({ load: f.load, save: f.save, now: () => t, tell: (x) => told.push(x.id), read: async (_m, slug) => { if (!ok) { tries++; throw new Error('not ready'); } return slug === 'YOUTUBE_GET_CHANNEL_STATISTICS' ? { items: [{ id: 'UC1', statistics: { subscriberCount: '5', viewCount: '9' } }] } : { items: vids.map((v, i) => ({ ...v, statistics: { viewCount: String(i ? 200 : 9000) } })) }; } });
  await b.tick(); t += 10 * 60_000; await b.tick(); assert.equal(tries, 1); t += 25 * 60_000; ok = true; await b.tick(); assert.deepEqual(told, []); assert.equal(f.v.seen, true);
});
test('big news rings only when he is away, and the ringtone goes with the call', async () => {
  let idle = 0, tones = 0; const pushes = [], c = createCallMe({ config: {}, push: async (x) => { pushes.push(x); return 1; }, tone: async () => { tones++; }, speak: async () => {}, idle: async () => idle, now: () => at(23, 12), limits: { every: 1e6, times: 4, wait: 6e4, away: 24e4, from: 8, to: 22, perDay: 6, gap: 9e5 } });
  c.news({ why: '100 subscribers', line: 'x' }); await c.tick(); assert.equal(pushes.length, 0); idle = 6e5; await c.tick(); assert.equal(pushes.length, 0, 'he was at the Mac: he saw it'); c.news({ why: '250 subscribers', line: 'x' }); await c.tick(); await zz(5); assert.equal(pushes.length, 1); assert.match(pushes[0].body, /250 subscribers/); assert.equal(tones, 1);
});
test('the ringtone: only Bark, only one line, the key never comes back', async () => {
  assert.equal(readBark(' https://api.day.app/AbCdEfGh1234567890xy/Body Text '), 'AbCdEfGh1234567890xy'); for (const x of ['https://evil.io/AbCdEfGh1234567890xy', 'https://api.day.app.evil.io/AbCdEfGh1234567890xy', 'hello', 'https://api.day.app/push']) assert.equal(readBark(x), null, x);
  const s = {}, sent = [], logs = [], r = createRinger({ secrets: { get: async (k) => s[k], set: async (k, v) => { s[k] = v; } }, log: (k, d) => logs.push(d), fetchImpl: async (u, o) => { sent.push([u, JSON.parse(o.body)]); return { ok: true, status: 200, json: async () => ({ code: 200 }) }; } });
  assert.equal(await r.ring(), false); assert.ok((await r.set('https://api.day.app/AbCdEfGh1234567890xy/x')).ok); assert.ok(await r.ring()); assert.equal(sent.at(-1)[0], 'https://api.day.app/push'); assert.equal(sent.at(-1)[1].call, '1'); assert.equal(sent.at(-1)[1].title, 'Incoming call from Jarvis'); assert.equal(sent.at(-1)[1].url, undefined, 'no address without the phone app'); assert.ok(!JSON.stringify([logs, r.view()]).includes('AbCdEf')); await r.off(); assert.equal(await r.ring(), false);
});
test('open: one app by name, nothing cleverer', () => {
  for (const [t, a] of [['Open Messages.', 'Messages'], ['can you open the Notes app', 'Notes'], ['open Spotify on my Mac', 'Spotify'], ['תפתח את Messages', 'Messages']]) assert.equal(parseOpen(t), a, t);
  for (const t of ['open it', 'open Messages and text Guy', 'open the file report.pdf', 'open a new tab', 'open youtube.com/foo', 'open the last document I wrote']) assert.equal(parseOpen(t), null, t);
});
test('the finisher leaves a job that worked alone, also when the claim came first or the judge is slow', async () => {
  const live = async function* () { yield { type: 'live_unkept', kind: 'claim', text: ' NOT BY ME' }; yield { type: 'tool_call_start', toolCallId: '1', name: 'open', args: { target: 'Claude' } }; yield { type: 'tool_call_end', toolCallId: '1', result: 'Opened Claude; it is running', isError: false }; yield { type: 'text_delta', text: 'Claude is open.' }; };
  const alive = setTimeout(() => {}, 3000); let judged = 0, worked = 0; const fin = createFinisher({ judge: async () => { judged++; return new Promise(() => {}); }, work: async function* () { worked++; }, speak: async function* () {}, limits: { judge: 20, work: 100 } }), out = [];
  for await (const e of withFinisher(live(), fin, { words: () => 'open Claude' })) out.push(e); assert.equal(judged, 0); assert.ok(!out.some((e) => /NOT BY ME/.test(e.text ?? '')));
  const half = { words: 'open Claude and then Messages', reply: 'Done.', calls: [{ name: 'open', args: {}, result: 'Opened Claude', isError: false }] }; assert.ok(suspicious(half)); for await (const _ of fin.after(half)) { /* slow judge */ } assert.equal(worked, 0); clearTimeout(alive);
});
test('what he says while Jarvis works is next, “stop” stops, and the phone knows more is coming', async () => {
  const cfg = {}, turns = []; let words = '', dialed = 0, free = null;
  const m = createMobile({ getConfig: () => cfg, setConfig: (p) => Object.assign(cfg, p), pages: PAGES, port: 0, dialed: () => dialed++, hear: async () => words, tailscale: { host: async () => ({ state: 'ok', name: 'm.ts.net' }), serve: async () => ({ ok: true, https: 443 }), stop: async () => ({ ok: true }) },
    channel: (o) => createPhone({ ...o, minPollMs: 0, echoes: false, rateIn: 240, rateOut: 480, runTurn: (t, ctx) => m.turn(ctx, async () => { turns.push(t); await new Promise((r) => { free = r; ctx.stop = r; }); return { reply: `did ${turns.length}` }; }) }) });
  await m.start(); const base = `http://127.0.0.1:${m.port}`, H = { 'x-jarvis': '1' }, code = m.view().code, pr = await fetch(`${base}/api/pair`, { method: 'POST', headers: { ...H, 'content-type': 'application/json' }, body: JSON.stringify({ code }) }); H.cookie = pr.headers.get('set-cookie').split(';')[0];
  const wav = Buffer.alloc(8000); wav.write('RIFF'); const hear = async (t) => { words = t; return (await fetch(`${base}/api/hear`, { method: 'POST', headers: H, body: wav })).json(); }, msgs = async () => (await fetch(`${base}/api/messages?after=0`, { headers: H })).json();
  await fetch(`${base}/api/voice?after=-1`, { headers: H }); assert.equal(dialed, 1);
  assert.equal((await hear('open Claude')).next, undefined); await zz(20); assert.equal((await hear('open Messages')).next, true); assert.equal(turns.length, 1); free(); await zz(40);
  assert.equal(turns.length, 2); assert.match(turns[1], /open Messages/); let r = await msgs(); assert.equal(r.thinking, true, 'the next one is already being done'); assert.ok(r.messages.some((x) => x.text === 'did 1'));
  assert.equal((await hear('Stop.')).stopped, true); await zz(40); r = await msgs(); assert.equal(r.thinking, false); assert.equal(turns.length, 2); await m.stop();
});
test('a message: his words', () => {
  for (const [s, w] of [['Send a message to erez', { who: 'erez' }], ['Send Amit Palida a message.', { who: 'Amit Palida' }], ['send a message to Erez saying I am running late', { who: 'Erez', text: 'I am running late' }], ['send Erez a WhatsApp saying hi', { who: 'Erez', text: 'hi', channel: 'whatsapp' }], ['send a message to Erez on WhatsApp: on my way', { who: 'Erez', text: 'on my way', channel: 'whatsapp' }], ['text Amit saying what time', { who: 'Amit', text: 'what time' }], ['WhatsApp mom', { who: 'mom', channel: 'whatsapp' }]]) assert.deepEqual({ ...parseSend(s), loose: undefined }, { ...w, loose: undefined }, s);
  for (const s of ['send me a message', 'send an email to Erez', 'send it to Erez', 'message Instinct', 'send a message to Instinct', 'text me when done', 'send the report to Dana', 'open Messages', 'what did Erez write']) assert.equal(parseSend(s), null, s);
});
test('a message, as he had it today: Erez, then “just say hi”, then one card, to Erez’s own number', async () => {
  const people = [{ name: 'Erez', phones: [{ value: '050-000-0042' }], emails: [] }, { name: 'Amit Palida', phones: [{ value: '+972501112233' }], emails: [] }, { name: 'Amit Cohen', phones: [{ value: '0541112233' }], emails: [] }], contacts = { me: async () => ({ ok: false }), find: async (q) => ({ ok: true, matches: people.filter((p) => p.name.toLowerCase().includes(q.toLowerCase())) }) };
  const sent = [], asked = []; let yes = true, saidNow = ''; const z = { object: (x) => x, string: () => ({ min: () => ({ max: () => ({}) }) }), enum: () => ({ optional: () => ({}) }) };
  const tool = createMessageTools({ z, region: 'IL', contacts, said: () => saidNow, notTo: () => '+15555550142', isYes: (v) => v === 'yes', ask: async (o) => { asked.push(o.placeholder); return yes ? 'yes' : false; }, send: async (x) => { sent.push(x); return { sent: true }; } }).find((x) => x.name === 'message_contact');
  const w = createSendWord({ contacts, address: (p, c) => pickAddress(p, c, 'IL'), deliver: ({ picked, ...a }) => tool.execute(a, { picked }) });
  assert.equal(await w.handle('Send a message to erez'), 'What should I say to Erez?'); assert.match(await w.handle('Search it up'), /number ending 7035/); assert.equal(await w.handle('Just say hi'), 'Sent to Erez.'); assert.deepEqual(sent.at(-1), { address: '+972500000042', text: 'hi', service: 'iMessage' }); assert.match(asked[0], /Erez \(\+972500000042\).*"hi"/); assert.equal(w.handle('Hi'), null, 'over: the next words are a new request');
  assert.match(await w.handle('send a message to Amit'), /Which one: Amit Palida, or Amit Cohen/); assert.match(await w.handle('Palida'), /say to Amit Palida/); yes = false; assert.match(await w.handle('see you at 8'), /Not sent/); yes = true;
  assert.equal(await w.handle('text Amit Palida I am late'), 'Sent to Amit Palida.'); assert.equal(sent.at(-1).text, 'I am late'); assert.match(await w.handle('text Amit Palida'), /What should I say/); assert.equal(await w.handle('cancel'), 'OK. I sent nothing.'); assert.match(await w.handle('send a message to Zorro'), /can’t find Zorro/); assert.match(await w.handle('Erez'), /say to Erez/); await w.handle('never mind');
  const n = sent.length; saidNow = 'Just say hi'; assert.match(await tool.execute({ to: '+15555550142', text: 'Hi' }, {}), /NOT SENT.*Instinct/); assert.match(await tool.execute({ to: '+972599999999', text: 'Hi' }, {}), /NOT SENT.*did not say that number/); assert.equal(sent.length, n); saidNow = 'text +972 59 999 9999 hi'; assert.match(await tool.execute({ to: '+972599999999', text: 'Hi' }, {}), /Outcome: SENT/);
  assert.equal(toE164('0500000042', 'US'), null, 'never +1 052…'); assert.equal(toE164('050-000-0042', 'IL'), '+972500000042');
});
test('WhatsApp to a number that is not in his contacts, and to an app that is slow to open', async () => {
  const { spokenNumber } = await import('../messages.mjs');
  for (const [x, y] of [['050-000-0042', '+972500000042'], ['00972 50 000 0042', '+972500000042'], ['+972 50 000 0042', '+972500000042'], ['Erez', null], ['12', null]]) assert.equal(spokenNumber(x, 'IL'), y, x);
  for (const [x, y] of [['send a WhatsApp to 050-000-0042 saying hi', { who: '050-000-0042', text: 'hi', channel: 'whatsapp' }], ['WhatsApp 0500000042 I am on my way home and will be late', { who: '0500000042', text: 'I am on my way home and will be late', channel: 'whatsapp' }], ['send a message on WhatsApp to Erez saying hi', { who: 'Erez', text: 'hi', channel: 'whatsapp' }], ['text 0500000042 on WhatsApp', { who: '0500000042', channel: 'whatsapp' }]]) assert.deepEqual({ ...parseSend(x), loose: undefined }, { ...y, loose: undefined }, x);
  const contacts = { me: async () => ({ ok: false }), find: async () => ({ ok: true, matches: [] }) }, z = { object: (x) => x, string: () => ({ min: () => ({ max: () => ({}) }) }), enum: () => ({ optional: () => ({}) }) };
  let reads = 0, sent = false, yes = true, head = '+972 50-000-0042', body = '', said = ''; const asked = [], keys = [], opened = [];
  const tool = createMessageTools({ z, region: 'IL', contacts, settleMs: 0, said: () => said, isYes: (v) => v === 'yes', ask: async (o) => { asked.push(o.placeholder); return yes ? 'yes' : false; },
    whatsapp: async (p, t) => { opened.push(p); body = t; reads = 0; sent = false; return { ok: true }; },
    screen: { read: async () => (++reads < 4 ? '' : [`WhatsApp — ${head}`, `e1 Heading "${head}"`, `e2 TextArea "Type a message" = "${sent ? '' : body}"`, ...(sent ? [`e3 StaticText "${body}"`] : [])].join('\n')), press: async (_a, k) => { keys.push(k); sent = true; } } }).find((x) => x.name === 'message_contact');
  const w = createSendWord({ contacts, address: (p, c) => pickAddress(p, c, 'IL'), number: (t) => spokenNumber(t, 'IL'), deliver: ({ picked, ...a }) => tool.execute(a, { picked }) });
  assert.equal(await w.handle('send a WhatsApp to 050-000-0042 saying hi'), 'Sent to +972500000042 on WhatsApp.'); assert.deepEqual(opened, ['+972500000042']); assert.equal(asked[0], 'Text +972500000042 on WhatsApp: "hi"?'); assert.equal(keys.length, 1);
  assert.match(await w.handle('send a WhatsApp to Zorro'), /or their phone number/); assert.match(await w.handle('0500000042'), /What should I say to \+972500000042/); yes = false; assert.match(await w.handle('hello'), /did not allow it\. It is still typed in WhatsApp/); assert.equal(keys.length, 1); yes = true;
  head = 'Someone Else'; assert.match(await w.handle('send a WhatsApp to 0500000042 saying hi'), /did not send anything/); assert.equal(keys.length, 1, 'never into another chat'); head = '+972 50-000-0042';
  said = 'whatsapp 050 000 0042 hi'; assert.match(await tool.execute({ to: '050-000-0042', text: 'hi', channel: 'whatsapp' }, {}), /Outcome: SENT\./); said = 'whatsapp Erez hi'; assert.match(await tool.execute({ to: '0500000042', text: 'hi', channel: 'whatsapp' }, {}), /did not say that number/);
  assert.match(await w.handle('send a WhatsApp to 1234567 saying hi'), /whole phone number|did not send/);
});
test('WhatsApp: the window as the Mac helper really gives it (a plain "text area", the name on a button, places)', async () => {
  const long = 'Running late because the train is delayed again, please start without me and I will be there around nine';
  const contacts = { me: async () => ({ ok: true, me: { name: 'Inbal', phones: [{ value: '0541112233' }], emails: [] } }), find: async () => ({ ok: true, matches: [{ name: 'Erez', phones: [{ value: '050-000-0042' }], emails: [] }] }) }, z = { object: (x) => x, string: () => ({ min: () => ({ max: () => ({}) }) }), enum: () => ({ optional: () => ({}) }) };
  let head = 'Erez', body = '', sent = false, focused = true, onAsk = () => {}; const keys = [], asked = [];
  const read = async () => ({ ok: true, window: { id: 1, app: 'WhatsApp', title: '\u200eWhatsApp', bounds: [100, 50, 800, 777] }, texts: ['Chats', 'Friday', ...(sent ? [body] : [])], controls: [
    { id: 1, role: 'button', label: 'Erez', value: 'see you', bounds: [240, 160, 230, 69] }, { id: 2, role: 'search field', label: 'Search', bounds: [240, 110, 220, 30] }, { id: 3, role: 'button', label: head, bounds: [614, 60, 178, 36] }, { id: 4, role: 'button', label: 'Video call', bounds: [808, 64, 36, 28] },
    { id: 5, role: 'text area', label: 'Compose', ...(sent ? {} : { value: body.slice(0, 80), ...(body.length > 80 ? { full: body } : {}) }), focused, bounds: [626, 792, 213, 21] }] });
  const tool = createMessageTools({ z, region: 'IL', contacts, settleMs: 0, isYes: (v) => v === 'yes', ask: async (o) => { asked.push(o.placeholder); await zz(25); onAsk(); return 'yes'; }, whatsapp: async (_p, t) => { body = t; sent = false; return { ok: true }; }, screen: { read, press: async (_a, k, id) => { keys.push([k, id]); sent = true; } } }).find((x) => x.name === 'message_contact');
  const go = (to = 'Erez', text = 'hi there') => tool.execute({ to, text, channel: 'whatsapp' }, {});
  assert.match(await go(), /^Outcome: SENT\./); assert.deepEqual(keys, [['return', null]]); assert.match(await go('Erez', long), /^Outcome: SENT\./);
  focused = false; await go(); assert.deepEqual(keys.at(-1), ['return', 5]); focused = true;
  for (head of ['\u200e\u2068Erez\u2069', 'Erez, last seen today at 14:02', 'Erez, online']) assert.match(await go(), /^Outcome: SENT\./, head);
  let n = keys.length; for (head of ['Dana', 'Class, Amit, Erez', 'Erez, Dana', 'Erez, Dana, online']) assert.match(await go(), /^Outcome: NOT SENT/, head); assert.equal(keys.length, n, 'Erez in the list on the left is not the open chat');
  head = 'My notes (You)'; assert.match(await go('me'), /^Outcome: SENT\./); assert.match(await go(), /NOT SENT/);
  head = 'Erez'; n = keys.length; onAsk = () => { head = 'Dana'; }; assert.match(await go(), /NOT SENT.*chat changed/); assert.equal(keys.length, n);
});
test('a question in a phone turn waits for his press; a press for another one, silence and stop are no', async () => {
  const cfg = {}, got = []; let sig = null; const gate = createPhoneGate({ approve: () => { throw new Error('no codes in the app'); } }), ask = gate.ask(async () => 'mac');
  const m = createMobile({ getConfig: () => cfg, setConfig: (p) => Object.assign(cfg, p), pages: PAGES, port: 0, askMs: 150, tailscale: { host: async () => ({ state: 'ok', name: 'm.ts.net' }), serve: async () => ({ ok: true, https: 443 }), stop: async () => ({ ok: true }) },
    channel: (o) => createPhone({ ...o, minPollMs: 0, echoes: false, rateIn: 240, rateOut: 480, runTurn: (t, ctx) => m.turn(ctx, () => gate.run(ctx, async () => { got.push(await ask({ placeholder: 'Text Erez: "hi"?', choices: ['Allow', "Don't allow"] }, sig)); return { reply: 'ok' }; })) }) });
  await m.start(); const base = `http://127.0.0.1:${m.port}`, H = { 'x-jarvis': '1', 'content-type': 'application/json' }, post = (p, b) => fetch(base + p, { method: 'POST', headers: H, body: JSON.stringify(b) }), pr = await post('/api/pair', { code: m.view().code }); H.cookie = pr.headers.get('set-cookie').split(';')[0]; const needs = async () => (await (await fetch(`${base}/api/messages?after=0`, { headers: H })).json()).needs;
  await post('/api/say', { text: 'one' }); await zz(20); let n = await needs(); assert.equal(n.length, 1); assert.match(n[0].text, /Text Erez/); assert.equal((await post('/api/ring', { do: 'choose', id: 'p000', value: 'Allow' })).status, 409); assert.equal(got.length, 0); await post('/api/ring', { do: 'choose', id: n[0].id, value: 'Allow' }); await zz(20); assert.deepEqual(got, ['yes']); assert.equal((await post('/api/ring', { do: 'choose', id: n[0].id, value: 'Allow' })).status, 409, 'once');
  await post('/api/say', { text: 'two' }); await zz(20); n = await needs(); await post('/api/say', { text: 'yes' }); await zz(20); assert.equal(got.length, 1, 'a typed yes answers nothing'); await zz(160); assert.equal(got[1], false, 'silence is no');
  await post('/api/say', { text: 'three' }); await zz(20); await post('/api/stop', {}); await zz(30); assert.equal(got[2], false, 'stop is no'); await m.stop();
});
test('nothing made before the connections holds on to them (they were undefined there, and the first look failed)', () => {
  const s = readFileSync(new URL('../sidekick.mjs', import.meta.url), 'utf8').split('\n'), made = s.findIndex((l) => l.startsWith('const mcp = createMcp('));
  const early = s.slice(0, made).filter((l) => /^(?:const|let) \w+ = create\w+\(\{/.test(l) && /[,{ ]mcp[,}]/.test(l)); assert.ok(made > 0); assert.deepEqual(early.map((l) => l.slice(0, 40)), []);
});
test('every YouTube and Gmail read these helpers make passes the read-only check (one never did)', async () => {
  const { checkMcpCall } = await import('../safety.mjs'), slugs = new Set();
  for (const f of ['channels', 'bignews', 'sources', 'inbox']) for (const m of readFileSync(new URL(`../${f}.mjs`, import.meta.url), 'utf8').matchAll(/read\((?:d\.)?mcp, '([A-Z0-9_]+)'/g)) slugs.add(m[1]);
  assert.ok(slugs.size >= 6); for (const s of slugs) assert.equal(checkMcpCall({ server: 'composio', name: 'COMPOSIO_MULTI_EXECUTE_TOOL', args: { tools: [{ tool_slug: s, arguments: {} }] } }).level, 'safe', s);
});
