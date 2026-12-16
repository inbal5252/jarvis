// Guide only when asked, neutral guide result, silent guide check turns, and the "I will look at your screen" promise guard.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GeminiLive, LIVE_NOTE, announcesAction, announcesLook } from '../geminilive.mjs';
import { checkText, isGuideCheck, silentFlag } from '../coach.mjs';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const tools = read('../tools.mjs'), sidekick = read('../sidekick.mjs');
const hostJs = read('../../../roamies/host.js'), notchJs = read('../../../roamies/notch.js');

// ---- a. guide only when asked ----
const desc = tools.match(/name: 'guide_start',\s*description: ("[^\n]*"),/)[1];
assert.ok(!/watch my screen/i.test(desc), 'guide_start description no longer offers "watch my screen and help"');
assert.match(desc, /guide me/i); assert.match(desc, /walk me through/i); assert.match(desc, /step by step/i);
assert.match(desc, /take_screenshot/);
const rule = sidekick.match(/Guide mode: [^\n]*/)[0];
assert.ok(!/screen watched/i.test(rule), 'sidekick prompt no longer says to guide when the screen is to be watched');
assert.match(rule, /guide me/i); assert.match(rule, /walk me through/i); assert.match(rule, /take_screenshot/);

// ---- b. neutral guide result, and a rule never to talk about tools ----
assert.ok(!/Guide on/.test(tools.match(/name: 'guide_start'[\s\S]*?name: 'guide_stop'/)[0]), 'guide_start result no longer mentions the light');
assert.ok(!/Stop button/.test(tools.match(/name: 'guide_start'[\s\S]*?name: 'guide_stop'/)[0]));
assert.match(tools.match(/name: 'guide_start'[\s\S]*?name: 'guide_stop'/)[0], /return 'ok'/);
assert.match(LIVE_NOTE, /never mention (your )?tools, modes, lights/i);

// ---- c. silent guide check turns ----
const check = checkText({ userName: 'Sam', goal: 'set up Git', n: 2, max: 40 });
assert.equal(isGuideCheck(check), true);
assert.deepEqual(silentFlag(check), { silent: true });
for (const t of ['(Reminder: call mum)', 'what is on my screen', '', null, '(System, not Sam: something else)']) { assert.equal(isGuideCheck(t), false, String(t)); assert.deepEqual(silentFlag(t), {}); }
assert.match(sidekick, /type: 'start', \.\.\.silentFlag\(text\)/, 'start event carries the flag');
assert.equal((sidekick.match(/type: 'done', (quiet: true, )?\.\.\.silentFlag\(text\)/g) ?? []).length, 3, 'every done event carries the flag (incl. retryNext)');
assert.equal((sidekick.match(/type: 'error', message: [^,]+, \.\.\.silentFlag\(text\)/g) ?? []).length, 2, 'both error events carry the flag');
assert.match(hostJs, /e\.silent/, 'host.js reads the flag');
assert.match(hostJs.match(/case 'start':[\s\S]*?case 'heard'/)[0], /silent/, 'start skips begin() when silent');
assert.match(notchJs, /silent/, 'notch.js done skips the close/flash when silent');

// ---- d/e. promise guard ----
const phrasings = ['I will inspect your screen', 'Let me look', "I'll check your screen", 'Inspecting now', "Let me see what's there", 'Let me see what is there.'];
for (const t of phrasings) assert.equal(announcesLook(t), true, t);
for (const t of ["Let me see what I can find.", "I'll look into that for you.", 'Let me know']) assert.equal(announcesLook(t), false, t);
for (const t of phrasings) assert.equal(announcesAction(t), false, t);
// Ordinary speech with no first-person subject is not a promise to look at the screen.
for (const t of ["Let's see what's going on with Tesla", "let's see what's going on with that stock", "You can see what's happening in the news", "Now we can see what is showing in the market", "Do you want to see what's there?", "It is hard to see what's happening here"]) assert.equal(announcesLook(t), false, t);
for (const t of ["I'll see what's going on", "I will see what is happening", "I'm going to see what's showing", "Let me see what's going on"]) assert.equal(announcesLook(t), true, t);

function mockWS(script) {
  const made = [];
  class WS {
    constructor() { this.sent = []; this.readyState = 0; this.l = {}; made.push(this); queueMicrotask(() => { this.readyState = 1; this.emit('open', {}); }); }
    addEventListener(t, f) { (this.l[t] ??= []).push(f); }
    emit(t, ev) { for (const f of this.l[t] ?? []) f(ev); }
    server(o) { this.emit('message', { data: JSON.stringify(o) }); }
    send(d) { const m = JSON.parse(d); this.sent.push(m); queueMicrotask(() => script(this, m)); }
    close(code = 1000) { if (this.readyState === 3) return; this.readyState = 3; this.emit('close', { code, reason: '' }); }
  }
  WS.made = made;
  return WS;
}
const audioChunk = (sock, n) => sock.server({ serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: Buffer.alloc(n).toString('base64') } }] } } });
const say = (sock, n, words) => { audioChunk(sock, n); sock.server({ serverContent: { outputTranscription: { text: words } } }); sock.server({ serverContent: { turnComplete: true } }); };
const collect = async (it) => { const out = []; for await (const e of it) out.push(e); return out; };
const noteOf = (m) => m.clientContent?.turns?.[0]?.parts?.[0]?.text ?? '';
const isNote = (m) => /^\[(Jarvis )?system note/.test(noteOf(m));
const SHOT = { text: 'Screenshot taken.', images: [{ mimeType: 'image/png', data: 'SHOTDATA' }] };
const mk = (WS, extra = {}) => new GeminiLive({ getKey: async () => 'k', model: 'gemini-3.8-live', system: 's', WebSocketImpl: WS, ...extra });
const texts = (ev) => ev.filter((e) => e.type === 'text').map((e) => e.text).join('');

// Each phrasing, no tool at all: a screenshot is taken this turn.
for (const p of phrasings) {
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (isNote(m)) return say(sock, 6, 'It shows a chart.');
    if (m.clientContent?.turnComplete) say(sock, 10, p);
  });
  const s = mk(WS), calls = [];
  await collect(s.turn('tell me a joke', { runTool: async (c) => { calls.push(c.name); return SHOT; } }));
  assert.ok(calls.includes('take_screenshot'), `a screenshot is taken after: ${p}`);
  s.close();
}

// A non-screen tool ran first, then he promises to inspect: one corrective note, the model calls take_screenshot.
for (const p of phrasings) {
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (m.toolResponse?.functionResponses?.[0]?.name === 'search') return say(sock, 4, `Done. ${p}`);
    if (m.toolResponse) return say(sock, 8, 'It shows a chart.');
    if (isNote(m)) return sock.server({ toolCall: { functionCalls: [{ id: 'c2', name: 'take_screenshot', args: {} }] } });
    if (m.clientContent?.turnComplete) sock.server({ toolCall: { functionCalls: [{ id: 'c1', name: 'search', args: {} }] } });
  });
  const s = mk(WS), calls = [], logs = [];
  s.log = (k, d) => logs.push([k, d]);
  const ev = await collect(s.turn('find me a pizza place', { runTool: async (c) => (c.name === 'take_screenshot' ? SHOT : { text: 'ok' }) }));
  const notes = WS.made[0].sent.filter(isNote);
  assert.equal(notes.length, 1, `one corrective note after: ${p}`);
  assert.match(noteOf(notes[0]), /take_screenshot/);
  assert.ok(ev.some((e) => e.type === 'tool_start' && e.name === 'take_screenshot'), 'the model then called take_screenshot');
  assert.ok(logs.some(([k, d]) => k === 'live_guard' && d.kind === 'screen_promise'));
  assert.match(texts(ev), /chart/);
  s.close();
}

// A promise that is kept (take_screenshot called) gets no note.
{
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (m.toolResponse) return say(sock, 8, 'I will inspect your screen. It shows a chart.');
    if (m.clientContent?.turnComplete) sock.server({ toolCall: { functionCalls: [{ id: 'c1', name: 'take_screenshot', args: {} }] } });
  });
  const s = mk(WS);
  await collect(s.turn('what is on my screen', { runTool: async () => SHOT }));
  assert.equal(WS.made[0].sent.filter(isNote).length, 0);
  s.close();
}

// A model that keeps promising and never calls: the note is sent once only.
{
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (m.toolResponse?.functionResponses?.[0]?.name === 'search') return say(sock, 4, 'I will inspect your screen');
    if (isNote(m)) return say(sock, 4, 'I will inspect your screen');
    if (m.clientContent?.turnComplete) sock.server({ toolCall: { functionCalls: [{ id: 'c1', name: 'search', args: {} }] } });
  });
  const s = mk(WS);
  await collect(s.turn('find me a pizza place', { runTool: async () => ({ text: 'ok' }) }));
  assert.equal(WS.made[0].sent.filter(isNote).length, 1);
  s.close();
}

// An interrupted turn that had promised to look: still corrected.
{
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (m.toolResponse) return say(sock, 6, 'It shows a chart.');
    if (isNote(m)) return sock.server({ toolCall: { functionCalls: [{ id: 'c2', name: 'take_screenshot', args: {} }] } });
    if (m.clientContent?.turnComplete) { audioChunk(sock, 4); sock.server({ serverContent: { outputTranscription: { text: 'Let me look at your screen.' } } }); sock.server({ serverContent: { interrupted: true } }); }
  });
  const s = mk(WS, { staleEndMs: 0 }), calls = [];
  await collect(s.turn('tell me a joke', { runTool: async (c) => { calls.push(c.name); return SHOT; } }));
  assert.equal(WS.made[0].sent.filter(isNote).length, 1, 'exactly one corrective note');
  assert.deepEqual(calls, ['take_screenshot'], 'the screenshot is taken once');
  s.close();
}
// The same interrupt caused by him talking over it (mic on): no note, no screenshot; the turn just ends.
{
  let s;
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (m.clientContent?.turnComplete) { s.micOn = true; audioChunk(sock, 4); sock.server({ serverContent: { outputTranscription: { text: 'Let me look at your screen.' } } }); sock.server({ serverContent: { interrupted: true } }); }
  });
  s = mk(WS, { staleEndMs: 0 });
  const calls = [];
  const ev = await collect(s.turn('tell me a joke', { runTool: async (c) => { calls.push(c.name); return SHOT; } }));
  assert.equal(WS.made[0].sent.filter(isNote).length, 0, 'no note when he barged in');
  assert.deepEqual(calls, [], 'no screenshot when he barged in');
  assert.ok(ev.some((e) => e.type === 'interrupted'), 'the turn ends as interrupted');
  s.close();
}
// The past-tense claim check still runs when a screen promise matched: promise note first, then the claim note.
{
  let n = 0;
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (isNote(m)) return say(sock, 4, ++n === 1 ? 'I clicked it.' : 'Not done yet.');
    if (m.clientContent?.turnComplete) say(sock, 4, 'I clicked it. Let me look at your screen.');
  });
  const s = mk(WS, { staleEndMs: 0 });
  // `acted` stays false (nothing but looks ran), so the claim is corrected too.
  await collect(s.turn('tell me a joke', { runTool: async () => SHOT }));
  const notes = WS.made[0].sent.filter(isNote).map(noteOf);
  assert.ok(notes.some((t) => /no tool ran for that/.test(t)), 'the claim note is sent: ' + JSON.stringify(notes));
  s.close();
}
// promiseNoted is declared once per turn, outside the socket retry loop.
{
  const g = read('../geminilive.mjs'), loopAt = g.indexOf('for (let attempt = 0; ; attempt++) {'), declAt = g.indexOf('promiseNoted = false');
  assert.ok(loopAt > 0 && declAt > 0 && declAt < loopAt, 'promiseNoted is set up before the attempt loop');
}
// The other guide tools return nothing speakable.
{
  const gt = tools.match(/name: 'guide_stop'[\s\S]*?\}\] : \[\]\)/)?.[0] ?? '';
  assert.ok(gt && !/Say nothing|Guide mode is off|was not on/.test(gt), 'guide_wait and guide_stop do not return speakable text');
}
console.log('guideandpromise ok');
