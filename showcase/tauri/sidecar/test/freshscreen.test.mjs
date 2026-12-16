// Fresh screen answers: numbered screenshots, a look in the same turn, frame before response, no camera frames during a take,
// a state note on voice turns, "what am I doing" is a screen question with the camera on, and the LIVE_NOTE rule.
import assert from 'node:assert/strict';
import { z } from 'zod';
import { GeminiLive, LIVE_NOTE, screenIntent, stateStamp } from '../geminilive.mjs';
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

// ---- e: voice turns carry the same stamped, numbered state note ----
{
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (m.realtimeInput?.activityEnd) return setTimeout(() => say(sock, 'Fine.', 6), 10);
  });
  const s = mk(WS);
  await s.audioStart(); s.sendAudio(Buffer.alloc(20, 1)); s.audioEnd();
  await collect(s.turn(null, { audio: true, note: 'front app: Safari\n(The camera is off.)' }));
  const t = WS.made[0].sent.filter((m) => m.clientContent).map(noteText);
  assert.equal(t.length, 1);
  assert.match(t[0], /@\d\d:\d\d:\d\d/); assert.match(t[0], /#1\b/); assert.match(t[0], /front app: Safari/);
  assert.equal(WS.made[0].sent.find((m) => m.clientContent).clientContent.turnComplete, false); // context only: his speech is the question
  s.close();
}
{ // a typed turn carries the same stamp with its own turn number
  const WS = mockWS((sock, m) => { if (m.setup) return sock.server({ setupComplete: {} }); if (m.clientContent) say(sock, 'ok'); });
  const s = mk(WS);
  await collect(s.turn('hello', { note: 'front app: Mail' }));
  await collect(s.turn('again', { note: 'front app: Mail' }));
  const t = WS.made[0].sent.filter((m) => m.clientContent).map(noteText);
  assert.match(t[0], /#1\b/); assert.match(t[1], /#2\b/); assert.match(t[1], /@\d\d:\d\d:\d\d/);
  s.close();
}
assert.match(stateStamp(7, new Date(2026, 0, 1, 14, 3, 22)), /@14:03:22 #7/);

// ---- f: "what am I doing" is a screen question even with the camera on ----
assert.equal(screenIntent('what am I doing', { camera: true }), true);
assert.equal(screenIntent("what am I doing right now?", { camera: true }), true);
assert.equal(screenIntent('what do you see', { camera: true }), false); // may be what he holds up
assert.equal(screenIntent('what am I doing', { camera: false }), true);

// ---- g: the model is told where screen answers come from ----
assert.match(LIVE_NOTE, /screen answers must come from a take_screenshot call in this turn/i);

console.log('freshscreen ok');
