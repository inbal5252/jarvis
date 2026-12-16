// Review fixes for Live: his words survive the stale drop, aborts only keep a take's socket, pending tools are answered,
// cancelled calls settle their group, coordinates (not tool names) decide what needs a screenshot, and the screen guard
// does not fire on actions, camera talk, circled areas, searches or other tools.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GeminiLive, announcesAction, announcesLook, needsPicture, screenIntent, SCREEN_TOOLS } from '../geminilive.mjs';
import { createLiveMic } from '../livemic.mjs';
import { pickSide } from '../plannerpick.mjs';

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
const pcm = (n) => Buffer.alloc(n * 2, 1);
const say = (sock, words, n = 4) => { sock.server({ serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: Buffer.alloc(n).toString('base64') } }] } } }); sock.server({ serverContent: { outputTranscription: { text: words } } }); sock.server({ serverContent: { turnComplete: true } }); };
const calls = (sock, ...fc) => sock.server({ toolCall: { functionCalls: fc.map(([id, name, args]) => ({ id, name, args: args ?? {} })) } });
const collect = async (it) => { const out = []; for await (const e of it) out.push(e); return out; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mk = (WS, extra = {}) => new GeminiLive({ getKey: async () => 'k', model: 'gemini-3.8-live', system: 's', WebSocketImpl: WS, ...extra });
const isNote = (m) => /^\[(Jarvis )?system note/.test(m.clientContent?.turns?.[0]?.parts?.[0]?.text ?? '');
const SHOT = { text: 'Screenshot taken.', images: [{ mimeType: 'image/png', data: 'SHOT' }] };
const texts = (ev) => ev.filter((e) => e.type === 'text').map((e) => e.text).join('');
const sizes = (ev) => ev.filter((e) => e.type === 'audio').map((e) => e.pcm.length);
const responses = (WS) => WS.made[0].sent.filter((m) => m.toolResponse).flatMap((m) => m.toolResponse.functionResponses);

// ---- C1: his words, streamed while he talks, reach the turn (so the guard hears the question) ----
{
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (isNote(m)) return say(sock, 'Real answer.', 6);
    if (m.realtimeInput?.activityEnd) setTimeout(() => say(sock, 'Invented.', 10), 20);
  });
  const s = mk(WS), ran = [];
  await s.audioStart(); s.sendAudio(pcm(10));
  WS.made[0].server({ serverContent: { inputTranscription: { text: 'what is on my screen' } } }); // before he lets go
  await sleep(10);
  s.audioEnd();
  const ev = await collect(s.turn(null, { audio: true, runTool: async (c) => { ran.push(c.name); return SHOT; } }));
  assert.equal(ev.filter((e) => e.type === 'heard').map((e) => e.text).join(''), 'what is on my screen');
  assert.deepEqual(ran, ['take_screenshot']);
  assert.equal(texts(ev), 'Real answer.'); assert.deepEqual(sizes(ev), [6]);
  assert.equal(s.history.at(-1).user, 'what is on my screen');
  s.close();
}

// ---- C2: a stopped typed turn closes the socket; an interrupt of the old answer is ignored ----
{
  const WS = mockWS((sock, m) => { if (m.setup) return sock.server({ setupComplete: {} }); });
  const s = mk(WS), ac = new AbortController();
  setTimeout(() => ac.abort(), 15);
  await collect(s.turn('hi', { signal: ac.signal }));
  assert.equal(WS.made[0].readyState, 3);
  const WS2 = mockWS((sock, m) => { if (m.setup) return sock.server({ setupComplete: {} }); if (m.clientContent) { sock.server({ serverContent: { interrupted: true } }); setTimeout(() => say(sock, 'The answer.'), 5); } });
  const s2 = mk(WS2);
  const ev = await collect(s2.turn('hi'));
  assert.equal(texts(ev), 'The answer.'); assert.ok(!ev.some((e) => e.type === 'interrupted'));
  s2.close();
}

// ---- I1: aborting with a tool pending while a take is open answers the tool (the socket stays) ----
{
  const WS = mockWS((sock, m) => { if (m.setup) return sock.server({ setupComplete: {} }); if (m.clientContent) calls(sock, ['t1', 'web_search']); });
  const s = mk(WS), ac = new AbortController();
  const run = collect(s.turn('search', { signal: ac.signal, runTool: () => new Promise(() => {}) }));
  await sleep(20);
  await s.audioStart(); // a new take begins while the tool runs
  ac.abort(); await run;
  assert.equal(WS.made[0].readyState, 1);
  assert.deepEqual(responses(WS).map((r) => [r.id, /Cancelled/.test(r.response.error)]), [['t1', true]]);
  s.close();
}

// ---- I2: cancelling a group's call settles the group ----
{
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (m.clientContent) { calls(sock, ['s1', 'take_screenshot'], ['d1', 'draw', { beats: [{ marks: [{ at: { x: 1, y: 2 } }] }] }]); setTimeout(() => sock.server({ toolCallCancellation: { ids: ['s1'] } }), 20); }
    if (m.toolResponse) say(sock, 'Sorry.');
  });
  const s = mk(WS);
  const ev = await collect(s.turn('point at it', { runTool: (c, sig) => c.name === 'take_screenshot' ? new Promise((r) => sig.addEventListener('abort', () => r({ text: 'x' }))) : Promise.resolve({ text: 'drew' }) }));
  assert.deepEqual(responses(WS).map((r) => r.id), ['d1']); // the held step ran (refused without a picture) and the group's answer went out
  assert.equal(texts(ev), 'Sorry.');
  s.close();
  const WS2 = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (m.clientContent) { calls(sock, ['a', 'web_search'], ['b', 'web_fetch']); setTimeout(() => sock.server({ toolCallCancellation: { ids: ['a'] } }), 30); }
    if (m.toolResponse) say(sock, 'Done.');
  });
  const s2 = mk(WS2);
  const ev2 = await collect(s2.turn('x', { runTool: (c, sig) => c.name === 'web_search' ? new Promise((r) => sig.addEventListener('abort', () => r({ text: 'x' }))) : Promise.resolve({ text: 'b done' }) }));
  assert.deepEqual(WS2.made[0].sent.filter((m) => m.toolResponse).flatMap((m) => m.toolResponse.functionResponses.map((r) => r.id)), ['b'], 'the finished call is answered when the last other one is cancelled');
  assert.equal(texts(ev2), 'Done.');
  s2.close();
}

// ---- I3: coordinates decide, not the tool name ----
assert.equal(needsPicture('click_at', { x: 1, y: 2 }), true);
assert.equal(needsPicture('pointer_drag', { from: [1, 2], to: [3, 4] }), true);
assert.equal(needsPicture('draw', { beats: [{ say: 'x', marks: [{ kind: 'ring', at: { text: 'Save' } }] }] }), false);
assert.equal(needsPicture('draw', { beats: [{ marks: [{ kind: 'ring', at: { id: 4 } }] }] }), false);
assert.equal(needsPicture('draw', { beats: [{ marks: [{ kind: 'ring', at: { x: 10, y: 20, w: 5, h: 5 } }] }] }), true);
assert.equal(needsPicture('draw', { beats: [{ marks: [{ kind: 'geometry', vertices: [{ id: 'a', x: 1, y: 2 }] }] }] }), false, 'a figure is not a screen position');
assert.equal(needsPicture('act_in_app', { steps: [{ do: 'click_text', text: 'Save' }, { do: 'fill', field: 'Name', text: 'x' }] }), false);
assert.equal(needsPicture('act_in_app', { steps: [{ do: 'click_at', x: 1, y: 2 }] }), true);
assert.equal(needsPicture('window_control', { action: 'close' }), false);
{
  const run = async (name, args, extra = {}) => {
    const WS = mockWS((sock, m) => { if (m.setup) return sock.server({ setupComplete: {} }); if (m.clientContent) calls(sock, ['t', name, args]); if (m.toolResponse) say(sock, 'ok'); });
    const s = mk(WS), ran = [];
    await collect(s.turn('do it', { runTool: async (c) => { ran.push(c.name); return { text: 'ran' }; }, ...extra }));
    s.close();
    return ran.length === 1 && ran[0] === name;
  };
  assert.equal(await run('draw', { beats: [{ marks: [{ at: { text: 'Save' } }] }] }), true);
  assert.equal(await run('act_in_app', { steps: [{ do: 'click_text', text: 'Save' }] }), true);
  assert.equal(await run('window_control', { action: 'close' }), true);
  assert.equal(await run('click_at', { x: 5, y: 6 }), false, 'click_at is not run without a screenshot: one is taken for it instead'); // see test/actionsguard.test.mjs
  assert.equal(await run('click_at', { x: 5, y: 6 }, { images: [{ mimeType: 'image/png', data: 'AREA' }] }), true, 'a circled area counts as looked');
}

// ---- I4: after the automatic look a coordinate step may run ----
{
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (isNote(m)) return calls(sock, ['c1', 'click_at', { x: 5, y: 6 }]);
    if (m.toolResponse) return say(sock, 'Clicked it.');
    if (m.clientContent) say(sock, 'Sure, clicking.');
  });
  const s = mk(WS), ran = [];
  const ev = await collect(s.turn('click the blue button on my screen', { runTool: async (c) => { ran.push(c.name); return c.name === 'take_screenshot' ? SHOT : { text: 'clicked' }; } }));
  assert.deepEqual(ran, ['take_screenshot', 'click_at']);
  assert.equal(texts(ev), 'Clicked it.');
  s.close();
}

// ---- I5/I6/I7 and M1: the guard's triggers ----
for (const t of ['lock my screen', 'turn up the display brightness', 'set my screen to dark mode', 'close this window', 'read it to me', 'can you see my calendar', 'share my screen with Sam', 'what do you think of the weather']) assert.equal(screenIntent(t), false, t);
for (const t of ['what is on my screen', 'what do you see', 'what is in this window']) assert.equal(screenIntent(t), true, t);
assert.equal(screenIntent('what do you see', { camera: true }), false);
assert.equal(screenIntent('look at this', { camera: true }), false);
assert.equal(screenIntent('what is on my screen', { camera: true }), true);
for (const t of ["I'll look into that for you.", 'Let me look up the weather.', 'Let me see what I can find.', "I'm looking into it.", 'One moment, let me check your calendar.']) assert.equal(announcesLook(t), false, t);
for (const t of ["I'll look into that for you.", 'Let me look up the weather.', "I'm looking into it."]) assert.equal(announcesAction(t), true, t);
assert.ok(!SCREEN_TOOLS.has('get_context'));
{
  // read it + a mail tool: the real answer plays, no screenshot
  const WS = mockWS((sock, m) => { if (m.setup) return sock.server({ setupComplete: {} }); if (m.clientContent) calls(sock, ['g', 'gmail_read']); if (m.toolResponse) say(sock, 'It says hello.', 7); });
  const s = mk(WS), ran = [];
  const ev = await collect(s.turn('please read it', { runTool: async (c) => { ran.push(c.name); return { text: 'hello' }; } }));
  assert.deepEqual(ran, ['gmail_read']); assert.deepEqual(sizes(ev), [7]);
  s.close();
  // get_context is not a look: the answer after it is still held and a screenshot is taken
  const WS2 = mockWS((sock, m) => { if (m.setup) return sock.server({ setupComplete: {} }); if (isNote(m)) return say(sock, 'Seen.', 6); if (m.toolResponse) return say(sock, 'Guess.', 9); if (m.clientContent) calls(sock, ['g', 'get_context']); });
  const s2 = mk(WS2), ran2 = [];
  const ev2 = await collect(s2.turn('what is on my screen', { runTool: async (c) => { ran2.push(c.name); return c.name === 'take_screenshot' ? SHOT : { text: '{"app":"Notes"}' }; } }));
  assert.deepEqual(ran2, ['get_context', 'take_screenshot']); assert.deepEqual(sizes(ev2), [6]);
  s2.close();
  // camera on: "what do you see" is about the room, untouched
  const WS3 = mockWS((sock, m) => { if (m.setup) return sock.server({ setupComplete: {} }); if (m.clientContent) say(sock, 'A mug.', 5); });
  const s3 = mk(WS3, { frames: { on: () => true, frame: async () => null }, frameMs: 0 }), ran3 = [];
  const ev3 = await collect(s3.turn('what do you see', { runTool: async (c) => { ran3.push(c.name); return SHOT; } }));
  assert.deepEqual(ran3, []); assert.deepEqual(sizes(ev3), [5]);
  s3.close();
  // a circled area came with the message: no hold, no automatic look
  const WS4 = mockWS((sock, m) => { if (m.setup) return sock.server({ setupComplete: {} }); if (m.clientContent) say(sock, 'That is a chart.', 5); });
  const s4 = mk(WS4), ran4 = [];
  const ev4 = await collect(s4.turn('what is on my screen', { images: [{ mimeType: 'image/png', data: 'AREA' }], runTool: async (c) => { ran4.push(c.name); return SHOT; } }));
  assert.deepEqual(ran4, []); assert.deepEqual(sizes(ev4), [5]);
  s4.close();
  // a long answer that mentions an action is not nudged
  const long = `${'It is a long and useful answer. '.repeat(8)}I'll open it later if you like.`;
  const WS5 = mockWS((sock, m) => { if (m.setup) return sock.server({ setupComplete: {} }); if (m.clientContent) say(sock, long, 5); });
  const s5 = mk(WS5);
  await collect(s5.turn('tell me about it', { runTool: async () => SHOT }));
  assert.equal(WS5.made[0].sent.filter(isNote).length, 0);
  s5.close();
}

// ---- I8: a take that ended on a socket that was swapped for a new one is lost, not waited for ----
{
  const WS = mockWS((sock, m) => { if (m.setup) return sock.server({ setupComplete: {} }); });
  const s = mk(WS, { frames: { on: () => true, frame: async () => null }, frameMs: 0, silenceMs: 2000 });
  await s.audioStart(); s.sendAudio(pcm(10)); s.audioEnd();
  WS.made[0].close(1006);
  await sleep(450); // the camera is on, so a new socket opened by itself
  assert.equal(WS.made.length, 2);
  const t0 = Date.now();
  await assert.rejects(collect(s.turn(null, { audio: true })), (e) => e.kind === 'lost_take');
  assert.ok(Date.now() - t0 < 500);
  s.close();
}

// ---- I9: a kept socket is closed after the idle time ----
{
  const WS = mockWS((sock, m) => { if (m.setup) return sock.server({ setupComplete: {} }); });
  const s = mk(WS, { idleMs: 30 }), ac = new AbortController();
  const run = collect(s.turn('hi', { signal: ac.signal }));
  await sleep(10);
  await s.audioStart(); s.sendAudio(pcm(10)); s.audioEnd(); // a take ended meanwhile
  ac.abort(); await run;
  assert.equal(WS.made[0].readyState, 1);
  await sleep(80);
  assert.equal(WS.made[0].readyState, 3);
}

// ---- M3/M4: a silent take sends no activityEnd; a failed audioStart does not leave the mic marked on ----
{
  const calls2 = [];
  const fake = { open: true, audioStart: async () => {}, sendAudio: () => true, audioEnd: () => calls2.push('end'), discardAudio: () => calls2.push('discard') };
  let turns = 0;
  const mic = createLiveMic({ session: () => fake, active: () => true, startTurn: () => { turns++; } });
  mic.begin(); mic.chunk(Buffer.alloc(9000).toString('base64'));
  assert.equal(await mic.end({ spoke: false }), false);
  assert.deepEqual(calls2, ['discard']); assert.equal(turns, 0);
  const s = mk(mockWS(() => {}), {}); s.getKey = async () => null;
  await assert.rejects(s.audioStart());
  assert.equal(s.micOn, false);
}

// ---- M6/M8 ----
assert.throws(() => pickSide({ provider: 'gemini', model: 'live', isLive: () => true }), (e) => /summarise and remember/.test(e.message) && !/mission/.test(e.message));
const src = readFileSync(new URL('../sidekick.mjs', import.meta.url), 'utf8');
assert.match(src, /turnWords \|\| turnHeard \|\| chatTyped/);
assert.match(src, /chatPush\(\)/);
console.log('livereview ok');
