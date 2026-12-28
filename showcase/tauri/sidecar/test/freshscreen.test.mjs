// Fresh screen answers: numbered screenshots, a look in the same turn, frame before response, no camera frames during a take,
// a state note on voice turns, "what am I doing" is a screen question with the camera on, and the LIVE_NOTE rule.
import assert from 'node:assert/strict';
import { z } from 'zod';
import { readFileSync } from 'node:fs';
import { GeminiLive, LIVE_NOTE, createLiveChat, screenIntent, stateStamp } from '../geminilive.mjs';
import { runLiveTool } from '../livetools.mjs';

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
const say = (sock, words, n = 4) => { sock.server({ serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: Buffer.alloc(n).toString('base64') } }] } } }); sock.server({ serverContent: { outputTranscription: { text: words } } }); sock.server({ serverContent: { turnComplete: true } }); };
const calls = (sock, ...fc) => sock.server({ toolCall: { functionCalls: fc.map(([id, name, args]) => ({ id, name, args: args ?? {} })) } });
const collect = async (it) => { const out = []; for await (const e of it) out.push(e); return out; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mk = (WS, extra = {}) => new GeminiLive({ getKey: async () => 'k', model: 'gemini-3.8-live', system: 's', WebSocketImpl: WS, ...extra });
const noteText = (m) => m.clientContent?.turns?.[0]?.parts?.[0]?.text ?? '';
const isNote = (m) => /^\[(Jarvis )?system note/.test(noteText(m));
const SHOT = () => ({ text: 'Screenshot taken.\nThe picture just came in as live video: look at what you see now.', images: [{ mimeType: 'image/png', data: 'SHOT' }] });
const TAG = /Screenshot #(\d+) at (\d\d:\d\d:\d\d) replaces all earlier screenshots\. Answer from this one only\./;
const outputs = (sock) => sock.sent.filter((m) => m.toolResponse).flatMap((m) => m.toolResponse.functionResponses.map((r) => r.response.output ?? r.response.error));

// A model that takes a screenshot on a typed question, then answers.
const shotModel = () => mockWS((sock, m) => {
  if (m.setup) return sock.server({ setupComplete: {} });
  if (isNote(m)) return say(sock, 'Seen.', 6);
  if (m.toolResponse) return say(sock, 'It shows a page.', 6);
  if (m.clientContent) calls(sock, ['t1', 'take_screenshot']);
});

// ---- a: each take is numbered and timed, per session ----
{
  const WS = shotModel(), s = mk(WS);
  await collect(s.turn('what is on my screen', { runTool: async () => SHOT() }));
  await collect(s.turn('and now what is on my screen', { runTool: async () => SHOT() }));
  const out = outputs(WS.made[0]);
  assert.equal(out.length, 2);
  assert.equal(out[0].match(TAG)?.[1], '1'); assert.equal(out[1].match(TAG)?.[1], '2');
  assert.ok(!/The picture just came in/.test(out[0]) || /live video/.test(out[0]));
  s.close();
  const WS2 = shotModel(), s2 = mk(WS2); // a new session starts again at 1
  await collect(s2.turn('what is on my screen', { runTool: async () => SHOT() }));
  assert.equal(outputs(WS2.made[0])[0].match(TAG)?.[1], '1');
  s2.close();
}
{ // livetools: the picture text carries the take number when a counter is given
  const pic = [{ name: 'take_screenshot', description: '', parameters: z.object({}), execute: async () => ({ content: [{ type: 'text', text: 'Screenshot.' }, { type: 'image', mediaType: 'image/jpeg', data: 'QUJD' }] }) }];
  let n = 0;
  const r = await runLiveTool(pic, { id: 's', name: 'take_screenshot' }, { takes: { next: () => ({ n: ++n, time: '14:03:22' }) } });
  assert.match(r.text, /Screenshot #1 at 14:03:22 replaces all earlier screenshots\. Answer from this one only\./);
  assert.ok(!r.text.includes('QUJD'));
}

// ---- c: the frame is on the wire before the toolResponse ----
{
  const WS = shotModel(), s = mk(WS);
  await collect(s.turn('what is on my screen', { runTool: async () => SHOT() }));
  const sent = WS.made[0].sent;
  const fi = sent.findIndex((m) => m.realtimeInput?.video?.data === 'SHOT'), ri = sent.findIndex((m) => m.toolResponse);
  assert.ok(fi >= 0 && ri > fi, `frame at ${fi}, response at ${ri}`);
  s.close();
}

// ---- b: a screen answer needs a take_screenshot in THIS turn, even after other tools or an earlier take ----
{
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (isNote(m)) return say(sock, 'Seen.', 6);
    if (m.toolResponse) return say(sock, 'Guess from before.', 9);
    if (m.clientContent) calls(sock, ['w', 'web_search']);
  });
  const s = mk(WS), ran = [];
  const ev = await collect(s.turn('what is on my screen', { runTool: async (c) => { ran.push(c.name); return c.name === 'take_screenshot' ? SHOT() : { text: 'ok' }; } }));
  assert.deepEqual(ran, ['web_search', 'take_screenshot']);
  assert.equal(ev.filter((e) => e.type === 'audio').map((e) => e.pcm.length).join(), '6'); // the guess was held back
  s.close();
}
{
  // turn 1 took a screenshot; turn 2 is another screen question and the model answers without one: it is not accepted
  let turnNo = 0;
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (isNote(m)) return say(sock, 'Seen again.', 6);
    if (m.toolResponse) return say(sock, 'A page.', 5);
    if (m.clientContent) { turnNo++; if (turnNo === 1) calls(sock, ['t1', 'take_screenshot']); else say(sock, 'Same as before.', 9); }
  });
  const s = mk(WS), ran = [];
  const runTool = async (c) => { ran.push(c.name); return SHOT(); };
  await collect(s.turn('what is on my screen', { runTool }));
  const ev = await collect(s.turn('what is on my screen now', { runTool }));
  assert.deepEqual(ran, ['take_screenshot', 'take_screenshot']);
  assert.equal(ev.filter((e) => e.type === 'audio').map((e) => e.pcm.length).join(), '6');
  assert.match(ev.find((e) => e.type === 'tool_end')?.result ?? '', /Screenshot #2 /); // the look this turn is its own, newer take
  s.close();
}

// ---- d: no camera frames while a screen take is in progress ----
{
  let n = 0, mark = -1, slow = null;
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (m.toolResponse) return say(sock, 'It shows a page.', 6);
    if (m.clientContent) { mark = sock.sent.length; calls(sock, ['t1', 'take_screenshot']); }
  });
  const frames = { on: () => true, frame: async () => ({ mimeType: 'image/jpeg', data: `F${++n}` }) };
  const s = mk(WS, { frames, frameMs: 10 });
  await sleep(0);
  slow = async () => { await sleep(120); return SHOT(); }; // the take takes a while: the pump would fire many times
  await collect(s.turn('what is on my screen', { runTool: slow }));
  const after = WS.made[0].sent.slice(mark).filter((m) => /^F\d+$/.test(m.realtimeInput?.video?.data ?? ''));
  assert.equal(after.length, 0, `camera frames sent during the take: ${after.length}`);
  assert.ok(WS.made[0].sent.slice(0, mark).some((m) => /^F\d+$/.test(m.realtimeInput?.video?.data ?? '')), 'frames flow before the take');
  s.close();
}
{ // and after the turn is over the camera pump sends again
  let n = 0;
  const WS = shotModel();
  const frames = { on: () => true, frame: async () => ({ mimeType: 'image/jpeg', data: `F${++n}` }) };
  const s = mk(WS, { frames, frameMs: 10 });
  await collect(s.turn('what is on my screen', { runTool: async () => SHOT() }));
  const before = n; await sleep(60);
  assert.ok(n > before, 'pump resumed');
  s.close();
}

// ---- e: voice turns carry the same stamped, numbered state note, sent BEFORE activityStart (nothing is generating then) ----
{
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (m.realtimeInput?.activityEnd) return setTimeout(() => say(sock, 'Fine.', 6), 10);
  });
  let asked = 0;
  const s = mk(WS, { takeNote: () => { asked++; return 'front app: Safari\n(The camera is off.)'; } });
  await s.audioStart(); s.sendAudio(Buffer.alloc(20, 1)); s.sendAudio(Buffer.alloc(20, 1)); s.audioEnd();
  await collect(s.turn(null, { audio: true, note: 'ignored: the note went with the take' }));
  const sent = WS.made[0].sent;
  const ni = sent.findIndex((m) => m.clientContent), si = sent.findIndex((m) => m.realtimeInput?.activityStart), ei = sent.findIndex((m) => m.realtimeInput?.activityEnd);
  const t = sent.filter((m) => m.clientContent).map(noteText);
  assert.equal(t.length, 1, 'one note per take, not one per chunk and none after activityEnd');
  assert.ok(ni >= 0 && ni < si && si < ei, `note ${ni}, activityStart ${si}, activityEnd ${ei}`);
  assert.equal(asked, 1);
  assert.match(t[0], /@\d\d:\d\d:\d\d/); assert.match(t[0], /turn 1\b/); assert.match(t[0], /front app: Safari/); assert.doesNotMatch(t[0], /ignored/);
  assert.equal(sent[ni].clientContent.turnComplete, false); // context only: his speech is the question
  // the next take is turn 2, again before its activityStart
  s.audioStart(); s.sendAudio(Buffer.alloc(20, 1)); s.audioEnd();
  await collect(s.turn(null, { audio: true }));
  const sent2 = WS.made[0].sent, n2 = sent2.map((m, i) => (m.clientContent ? i : -1)).filter((i) => i >= 0), starts = sent2.map((m, i) => (m.realtimeInput?.activityStart ? i : -1)).filter((i) => i >= 0);
  assert.equal(n2.length, 2); assert.match(noteText(sent2[n2[1]]), /turn 2\b/); assert.ok(n2[1] < starts[1]);
  s.close();
}
{ // never on a closed socket
  const WS = mockWS((sock, m) => { if (m.setup) return sock.server({ setupComplete: {} }); });
  let asked = 0;
  const s = mk(WS, { takeNote: () => { asked++; return 'x'; } });
  await s.audioStart(); s.closeSocket();
  assert.equal(s.sendAudio(Buffer.alloc(20, 1)), false);
  assert.equal(asked, 0); assert.equal(WS.made[0].sent.filter((m) => m.clientContent).length, 0);
  s.close();
}
{ // a typed turn carries the same stamp with its own turn number
  const WS = mockWS((sock, m) => { if (m.setup) return sock.server({ setupComplete: {} }); if (m.clientContent) say(sock, 'ok'); });
  const s = mk(WS);
  await collect(s.turn('hello', { note: 'front app: Mail' }));
  await collect(s.turn('again', { note: 'front app: Mail' }));
  const t = WS.made[0].sent.filter((m) => m.clientContent).map(noteText);
  assert.match(t[0], /turn 1\b/); assert.match(t[1], /turn 2\b/); assert.doesNotMatch(t[0], /#\d/); assert.match(t[1], /@\d\d:\d\d:\d\d/);
  s.close();
}
assert.match(stateStamp(7, new Date(2026, 0, 1, 14, 3, 22)), /@14:03:22 turn 7\]/);

// ---- f: "what am I doing" is a screen question only when it is anchored to the present or the screen ----
assert.equal(screenIntent("what am I doing right now?", { camera: true }), true);
assert.equal(screenIntent('what am I doing right now', { camera: false }), true);
assert.equal(screenIntent('what am I doing at the moment', { camera: true }), true);
assert.equal(screenIntent('what am I doing on my screen', { camera: true }), true);
assert.equal(screenIntent('what are we working on on screen', { camera: true }), true);
assert.equal(screenIntent('what do you see', { camera: true }), false); // may be what he holds up
assert.equal(screenIntent('what am I doing', { camera: true }), false); // bare: only with the camera off (livescreen)
for (const w of ['what am I doing wrong', 'what are we doing for dinner', 'what am I doing tomorrow', 'what am I working on this week', 'what am I doing with my life', 'what am I doing here'])
  for (const opts of [{ camera: true }, { camera: false }, { camera: false, explicit: true }])
    assert.equal(screenIntent(w, opts), false, `${w} ${JSON.stringify(opts)}`);

// ---- h: a screen take that hangs is given up on: audio released, camera frames allowed again ----
{
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (isNote(m)) return say(sock, 'I could not see it.', 6);
    if (m.clientContent) say(sock, 'Guess.', 9);
  });
  const s = mk(WS, { lookMs: 40 });
  let seen = null;
  const ev = await Promise.race([collect(s.turn('what is on my screen', { runTool: (c, sig) => { seen = sig; return new Promise(() => {}); } })), sleep(3000).then(() => 'hung')]);
  assert.notEqual(ev, 'hung', 'the turn must not wait on a hung take');
  const te = ev.find((e) => e.type === 'tool_end');
  assert.ok(te?.isError); assert.match(te.result, /timed out|too long/i);
  assert.equal(seen?.aborted, true);
  assert.ok(!s.shotTurn, 'the take flag is cleared');
  assert.equal(ev.filter((e) => e.type === 'audio').length,0,'no guessed audio after a failed capture');
  assert.match(ev.filter(e=>e.type==='text').map(e=>e.text).join(''),/couldn.t capture/);
  assert.ok(!WS.made[0].sent.some((m) => isNote(m) && /screenshot failed/.test(noteText(m))),'no model retry after capture failure');
  s.close();
}

// ---- i: the take flag is per turn: a late finally of an aborted turn cannot clear the next turn's ----
{
  const WS = mockWS((sock, m) => { if (m.setup) return sock.server({ setupComplete: {} }); if (m.clientContent) calls(sock, ['t', 'take_screenshot']); });
  const s = mk(WS), hang = () => new Promise(() => {});
  const upToTake = async (it) => { for (;;) { const x = await it.next(); if (x.done || x.value?.type === 'tool_start') return x; } };
  const a = s.turn('what is on my screen', { runTool: hang }), b = s.turn('what is on my screen again', { runTool: hang });
  await upToTake(a);
  assert.ok(s.shotTurn, 'turn A set the flag');
  await Promise.race([upToTake(b), sleep(1000)]);
  assert.ok(s.shotTurn, 'turn B set the flag');
  await a.return(); // turn A ends late
  assert.ok(s.shotTurn, "A's late finally left B's flag alone");
  await b.return();
  assert.ok(!s.shotTurn, 'B clears its own');
  s.close();
}

// ---- g: the model is told where screen answers come from ----
assert.match(LIVE_NOTE, /screen answers must come from a take_screenshot call in this turn/i);

console.log('freshscreen ok');

// ---- j: the take and turn counters live in the chat, so a closed or replaced session does not restart them ----
{
  const WS = mockWS((sock, m) => { if (m.setup) return sock.server({ setupComplete: {} }); });
  const chat = createLiveChat({ getKey: async () => 'k', WebSocketImpl: WS });
  const cfg = { model: 'gemini-3.8-live', voice: 'Puck', system: 's', tools: [] };
  const s1 = chat.session(cfg);
  assert.equal(s1.nextTake().n, 1); assert.equal(chat.nextTake().n, 2);
  chat.close();
  const s2 = chat.session(cfg);
  assert.equal(s2.nextTake().n, 3);
  const s3 = chat.session({ ...cfg, voice: 'Kore' }); // a voice change reopens the session
  assert.equal(s3.nextTake().n, 4); assert.equal(chat.nextTake().n, 5);
  s3.close();
  assert.ok(!/\?\? \{ n: 1/.test(readFileSync(new URL('../sidekick.mjs', import.meta.url), 'utf8')), 'sidekick has no {n:1} fallback');
}

// ---- j: no voice state note while an answer is generating ----
{
  const WS = mockWS((sock, m) => { if (m.setup) return sock.server({ setupComplete: {} }); });
  const s = mk(WS, { takeNote: () => 'front app: Safari' });
  await s.audioStart(); s.turning = true; // an answer is running
  s.sendAudio(Buffer.alloc(20, 1));
  const sent = WS.made[0].sent.filter((m) => !m.setup);
  assert.equal(sent.some((m) => m.clientContent), false, 'no note while turning');
  assert.ok(sent[0].realtimeInput?.activityStart && sent[1].realtimeInput?.audio, 'activityStart then audio');
  assert.equal(sent.length, 2);
  assert.equal(s.takeOpen, true); assert.equal(s.takeStampN, 0);
  s.turning = false; s.close();
}

// ---- k: the bare "what am I doing" ask survives trailing space and punctuation ----
for (const w of ['what am I doing ', 'what am I doing?', 'What am I doing?! '])
  assert.equal(screenIntent(w, { camera: false }), true, w);
assert.equal(screenIntent('what am I doing ', { camera: true }), false);

// ---- l: a signal aborted while the auto-look starts (at its tool_start) aborts the look at once ----
{
  const WS = mockWS((sock, m) => { if (m.setup) return sock.server({ setupComplete: {} }); if (m.clientContent) say(sock, 'Guess.', 9); });
  const s = mk(WS, { lookMs: 5000 });
  const ac = new AbortController();
  let seen = null; const t0 = Date.now();
  const it = s.turn('what is on my screen', { signal: ac.signal, runTool: (c, sig) => { seen = sig; return new Promise((res) => { if (sig.aborted) res({ text: 'x', isError: true, images: [] }); sig.addEventListener('abort', () => res({ text: 'x', isError: true, images: [] }), { once: true }); }); } });
  const done = (async () => { for await (const e of it) if (e.type === 'tool_start') ac.abort(); return 'ok'; })();
  await Promise.race([done, sleep(3000)]);
  assert.equal(seen?.aborted, true, 'the look signal is aborted');
  assert.ok(Date.now() - t0 < 2500, 'did not wait for the look timeout');
  s.close();
}
