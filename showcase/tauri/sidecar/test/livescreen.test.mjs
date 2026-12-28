// Screen honesty on Gemini Live: he asks about his screen, nothing looked -> what the model says is dropped, one automatic
// screenshot is taken and the model answers from it. Announced-but-not-done actions get one nudge.
import assert from 'node:assert/strict';
import { GeminiLive, SCREEN_TOOLS, announcesAction, announcesLook, claimsAction, screenIntent } from '../geminilive.mjs';

// ---- the pure intent checks ----
for (const t of ['what is on my screen', "What's on the screen right now?", 'what am I doing', 'What am I looking at?', 'what do you see', 'can you see this',
  'look at this', 'look at the chart', 'can you read this', 'please read it', 'what does that say', "what's on my page", 'what is the total on this spreadsheet',
  'the number on the screen', 'take a screenshot', 'what is in this window', 'what is in my display']) assert.equal(screenIntent(t), true, t);
for (const t of ['what is my favorite color', 'how do I look at the camera', 'tell me a joke', 'what time is it', 'I read it yesterday', 'open Safari', 'what is the weather', '', null, 'how are you doing']) assert.equal(screenIntent(t), false, String(t));
for (const t of ['Let me look at your screen.', "Let me check your screen", "I'm inspecting your screen now", "I'm taking a look", 'One moment, let me look at the screen', 'Hold on, I will check that', 'Give me a second to look at your screen', "I'll take a look at it"]) assert.equal(announcesLook(t), true, t);
for (const t of ['Blue is my favorite.', "I'm looking forward to it", 'Let me know if you need more', 'The screen shows a chart.', 'One moment please', '']) assert.equal(announcesLook(t), false, t);
for (const t of ['Let me search for that.', "I'll open Safari now", "I'm going to send the email"]) assert.equal(announcesAction(t), true, t);
for (const t of ['Let me look at your screen', 'Sure, it is noon.', 'Let me know']) assert.equal(announcesAction(t), false, t);
assert.ok(!SCREEN_TOOLS.has('get_context'));
assert.ok(['take_screenshot', 'read_window', 'desktop_snapshot', 'look', 'see_photo'].every((n) => SCREEN_TOOLS.has(n)));

// ---- with a scripted socket ----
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const noteOf = (m) => m.clientContent?.turns?.[0]?.parts?.[0]?.text ?? '';
const isNote = (m) => /^\[(Jarvis )?system note/.test(noteOf(m));
const SHOT = { text: 'Screenshot taken.', images: [{ mimeType: 'image/png', data: 'SHOTDATA' }] };
const mk = (WS, extra = {}) => new GeminiLive({ getKey: async () => 'k', model: 'gemini-3.8-live', system: 's', WebSocketImpl: WS, ...extra });
const texts = (ev) => ev.filter((e) => e.type === 'text').map((e) => e.text).join('');
const sizes = (ev) => ev.filter((e) => e.type === 'audio').map((e) => e.pcm.length);

// A screen question, the model answers from nowhere: its audio is dropped, an automatic screenshot runs, the second answer plays.
{
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (isNote(m)) return say(sock, 6, 'The chart shows sales.');
    if (m.clientContent?.turnComplete) say(sock, 10, 'It is a spreadsheet.');
  });
  const s = mk(WS), logs = [], calls = [];
  s.log = (k, d) => logs.push([k, d]);
  const runTool = async (c) => { calls.push(c); return SHOT; };
  const ev = await collect(s.turn('what is on my screen', { runTool }));
  assert.equal(texts(ev), 'The chart shows sales.');
  assert.deepEqual(sizes(ev), [6]);
  assert.deepEqual(calls, [{ id: 'auto-look-1', name: 'take_screenshot', args: {} }]);
  assert.deepEqual(ev.filter((e) => e.type === 'tool_start' || e.type === 'tool_end').map((e) => [e.type, e.id, e.name]), [['tool_start', 'auto-look-1', 'take_screenshot'], ['tool_end', 'auto-look-1', 'take_screenshot']]);
  const sent = WS.made[0].sent;
  const frame = sent.findIndex((m) => m.realtimeInput?.video?.data === 'SHOTDATA');
  assert.ok(frame > 0, 'the screenshot goes in as a video frame');
  assert.match(noteOf(sent[frame + 1]), /you had not looked at his screen/);
  assert.equal(sent[frame + 1].clientContent.turnComplete, true);
  assert.deepEqual(logs.filter(([k]) => k === 'live_guard'), [['live_guard', { kind: 'auto_look', screenIntent: true }]]);
  assert.equal(s.history.at(-1).model, 'The chart shows sales.');
  s.close();
}

// The model calls the tool itself: no follow-up, its audio plays.
{
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (m.clientContent?.turnComplete) { audioChunk(sock, 4); return sock.server({ toolCall: { functionCalls: [{ id: 'c1', name: 'take_screenshot', args: {} }] } }); }
    if (m.toolResponse) say(sock, 8, 'It is a chart.');
  });
  const s = mk(WS), calls = [];
  const ev = await collect(s.turn('what is on my screen', { runTool: async (c) => { calls.push(c.id); return SHOT; } }));
  assert.deepEqual(calls, ['c1']);
  assert.equal(texts(ev), 'It is a chart.');
  assert.deepEqual(sizes(ev), [8], 'the preamble before the tool stays dropped, the answer after plays');
  assert.equal(WS.made[0].sent.filter(isNote).length, 0);
  s.close();
}

// A screenshot that fails: the model is told to say so honestly.
{
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (isNote(m)) return say(sock, 6, 'I could not see your screen.');
    if (m.clientContent?.turnComplete) say(sock, 10, 'It shows numbers.');
  });
  const s = mk(WS), logs = [];
  s.log = (k, d) => logs.push([k, d]);
  const ev = await collect(s.turn('what is on my screen', { runTool: async () => ({ text: 'Screen recording is not allowed', isError: true }) }));
  assert.match(texts(ev), /couldn.t capture your screen/);
  const note = WS.made[0].sent.filter(isNote)[0];
  assert.equal(note,undefined,'failed capture ends without inviting a guessed continuation');
  assert.ok(!WS.made[0].sent.some((m) => m.realtimeInput?.video));
  assert.ok(logs.some(([k, d]) => k === 'live_guard' && d.kind === 'screen_failed'));
  s.close();
}

// A model that announces looking and calls nothing (no screen words from him): one automatic look.
{
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (isNote(m)) return say(sock, 6, 'Now I can see it.');
    if (m.clientContent?.turnComplete) say(sock, 10, "Let me look at that for you.");
  });
  const s = mk(WS), calls = [];
  const ev = await collect(s.turn('how does this look', { runTool: async (c) => { calls.push(c.name); return SHOT; } }));
  assert.deepEqual(calls, ['take_screenshot']);
  assert.equal(texts(ev).endsWith('Now I can see it.'), true);
  s.close();
}

// An announced non-screen action with zero tools: one nudge, only one.
{
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (m.clientContent?.turnComplete) say(sock, 4, isNote(m) ? "I'll open it now." : 'Let me search for that.');
  });
  const s = mk(WS), logs = [];
  s.log = (k, d) => logs.push([k, d]);
  const ev = await collect(s.turn('find me a pizza place', { runTool: async () => SHOT }));
  const notes = WS.made[0].sent.filter(isNote);
  assert.equal(notes.length, 2, 'two nudges at most');
  assert.equal(noteOf(notes[0]), '[system note: you said you would do something but called no tool after that. Call the tool now, or say plainly that you cannot.]');
  assert.match(noteOf(notes[1]), /you still did nothing\. Say in one short sentence that you could not do it/);
  assert.deepEqual(logs.filter(([k]) => k === 'live_guard').map(([, d]) => d.kind), ['nudge', 'nudge', 'promise_unkept']);
  assert.match(texts(ev), /I wasn't able to do that/, 'a promise nothing kept is never left silent');
  assert.equal(texts(ev), "Let me search for that.I'll open it now.I'll open it now. I haven't started anything. I wasn't able to do that.");
  s.close();
}

// Not about the screen: untouched (audio plays, no notes, no screenshot).
{
  const WS = mockWS((sock, m) => { if (m.setup) return sock.server({ setupComplete: {} }); if (m.clientContent?.turnComplete) say(sock, 10, 'Blue.'); });
  const s = mk(WS), calls = [];
  const ev = await collect(s.turn('what is my favorite color', { runTool: async (c) => { calls.push(c); return SHOT; } }));
  assert.deepEqual(sizes(ev), [10]); assert.equal(texts(ev), 'Blue.'); assert.equal(calls.length, 0);
  assert.equal(WS.made[0].sent.filter(isNote).length, 0);
  s.close();
}

// Only one follow-up per turn: if the model still calls nothing, its second answer plays and the turn ends.
{
  const WS = mockWS((sock, m) => { if (m.setup) return sock.server({ setupComplete: {} }); if (m.clientContent?.turnComplete) say(sock, 5, 'Hmm.'); });
  const s = mk(WS), calls = [];
  const ev = await collect(s.turn('what is on my screen', { runTool: async (c) => { calls.push(c); return SHOT; } }));
  assert.equal(calls.length, 1);
  assert.equal(WS.made[0].sent.filter(isNote).length, 1);
  assert.equal(texts(ev), 'Hmm.'); assert.deepEqual(sizes(ev), [5]);
  s.close();
}

// Without runTool the guard is off.
{
  const WS = mockWS((sock, m) => { if (m.setup) return sock.server({ setupComplete: {} }); if (m.clientContent?.turnComplete) say(sock, 10, 'Guess.'); });
  const s = mk(WS);
  const ev = await collect(s.turn('what is on my screen'));
  assert.deepEqual(sizes(ev), [10]);
  s.close();
}

// Spoken turn: the heard words decide; held audio is never replayed.
{
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (isNote(m)) return say(sock, 6, 'Real answer.');
    if (m.realtimeInput?.activityEnd) { sock.server({ serverContent: { inputTranscription: { text: 'what is on my screen' } } }); say(sock, 10, 'Invented.'); }
  });
  const s = mk(WS), calls = [];
  await s.audioStart(); s.sendAudio(Buffer.alloc(40)); await sleep(3); s.audioEnd();
  const ev = await collect(s.turn(null, { audio: true, runTool: async (c) => { calls.push(c.name); return SHOT; } }));
  assert.deepEqual(calls, ['take_screenshot']);
  assert.equal(texts(ev), 'Real answer.'); assert.deepEqual(sizes(ev), [6]);
  assert.equal(s.history.at(-1).user, 'what is on my screen');
  s.close();
}

// ---- Bug: a turn that ends with no words, no sound and no tool is an error the single retry resends, not a silent end ----
{
  // empty turnComplete on the first socket, a real answer on the retry
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (m.clientContent?.turnComplete) { if (WS.made.indexOf(sock) === 0) sock.server({ serverContent: { turnComplete: true } }); else say(sock, 5, 'Here you go.'); }
  });
  const s = mk(WS, { staleEndMs: 0 });
  const ev = await collect(s.turn('tell me a joke', { runTool: async () => SHOT }));
  assert.equal(texts(ev), 'Here you go.'); assert.equal(WS.made.length, 2, 'resent once on a fresh socket');
  s.close();
}
{
  // interrupted with nothing said: same
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (m.clientContent?.turnComplete) { if (WS.made.indexOf(sock) === 0) sock.server({ serverContent: { interrupted: true } }); else say(sock, 5, 'Here you go.'); }
  });
  const s = mk(WS, { staleEndMs: 0 });
  const ev = await collect(s.turn('tell me a joke', { runTool: async () => SHOT }));
  assert.equal(texts(ev), 'Here you go.');
  s.close();
}
{
  // empty both times: an honest error of kind empty, not a quiet end
  const WS = mockWS((sock, m) => { if (m.setup) return sock.server({ setupComplete: {} }); if (m.clientContent?.turnComplete) sock.server({ serverContent: { turnComplete: true } }); });
  const s = mk(WS, { staleEndMs: 0 });
  let err; try { await collect(s.turn('tell me a joke', { runTool: async () => SHOT })); } catch (e) { err = e; }
  assert.equal(err?.kind, 'empty'); assert.match(err.message, /no answer/i);
  s.close();
}

// ---- Bug: "I clicked it" with no tool behind it ----
for (const t of ['I clicked the link.', "I've opened it for you.", 'I have just pressed Send.', 'I sent the email.', 'I typed it in.', "I've saved the file", 'I deleted it.', 'I closed the window.', 'I followed the link and it loaded.']) assert.equal(claimsAction(t), true, t);
for (const t of ['I can click it if you like.', "I'll open it now", 'The link is open in your browser tab.', 'You opened it already.', 'Sure, it is noon.', '']) assert.equal(claimsAction(t), false, t);
{
  // zero tool calls: caught once, the corrected answer plays (even for a long reply)
  const long = 'I clicked the link for you and it went through just fine, the page is showing the confirmation now and everything looks right on my side, so you are all set and nothing else is needed from you today. ' + 'x'.repeat(200);
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (isNote(m)) return say(sock, 6, 'Sorry, I did not click anything.');
    if (m.clientContent?.turnComplete) say(sock, 10, long);
  });
  const s = mk(WS), logs = [];
  s.log = (k, d) => logs.push([k, d]);
  const ev = await collect(s.turn('open the link for me', { runTool: async () => SHOT }));
  const notes = WS.made[0].sent.filter(isNote);
  assert.equal(notes.length, 1);
  assert.match(noteOf(notes[0]), /no tool ran for that; do not say you did it/);
  assert.ok(logs.some(([k, d]) => k === 'live_guard' && d.kind === 'claim'));
  assert.ok(texts(ev).endsWith('Sorry, I did not click anything.'));
  s.close();
}
{
  // a tool that ran and succeeded backs the claim: no note
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (m.clientContent?.turnComplete) return sock.server({ toolCall: { functionCalls: [{ id: 'c1', name: 'open', args: { target: 'https://example.com' } }] } });
    if (m.toolResponse) say(sock, 8, 'I opened the link.');
  });
  const s = mk(WS);
  const ev = await collect(s.turn('open example.com', { runTool: async () => ({ text: 'ok' }) }));
  assert.equal(WS.made[0].sent.filter(isNote).length, 0);
  assert.equal(texts(ev), 'I opened the link.');
  s.close();
}
{
  // a screenshot alone, or a failed action tool, does not back "I clicked"
  for (const [name, res] of [['take_screenshot', SHOT], ['act_in_app', { text: 'No matching window', isError: true }]]) {
    const WS = mockWS((sock, m) => {
      if (m.setup) return sock.server({ setupComplete: {} });
      if (isNote(m)) return say(sock, 6, 'I could not do it.');
      if (m.clientContent?.turnComplete) return sock.server({ toolCall: { functionCalls: [{ id: 'c1', name, args: {} }] } });
      if (m.toolResponse) say(sock, 8, 'I clicked the button.');
    });
    const s = mk(WS);
    await collect(s.turn('click the button', { runTool: async () => res }));
    assert.equal(WS.made[0].sent.filter(isNote).length, 1, name);
    s.close();
  }
}
console.log('livescreen ok');
// Audio that precedes the input transcript keeps its first chunk for an ordinary question.
{
  const WS=mockWS((sock,m)=>{
    if(m.setup)return sock.server({setupComplete:{}});
    if(m.realtimeInput?.activityEnd){
      audioChunk(sock,8);
      sock.server({serverContent:{outputTranscription:{text:'Here is the whole sentence.'}}});
      sock.server({serverContent:{inputTranscription:{text:'Tell me a short fact'}}});
      audioChunk(sock,10);
      sock.server({serverContent:{turnComplete:true}});
    }
  });
  const s=mk(WS);
  await s.audioStart();s.sendAudio(Buffer.alloc(20));s.audioEnd();
  const ev=await collect(s.turn(null,{audio:true}));
  assert.deepEqual(sizes(ev),[8,10]);
  assert.equal(texts(ev),'Here is the whole sentence.');
  s.close();
}
{
  const {livePlayback}=await import('../geminilive.mjs');
  const output=[],p=livePlayback({id:'fallback-test',emit:m=>output.push(m)});
  assert.equal(p.fallback('This whole sentence is ready.'),true);
  assert.equal(p.fallback('Do not repeat it.'),false);
  p.end();
  assert.equal(output.filter(m=>m.local).length,1);
  const speech=[],a=livePlayback({id:'native-test',emit:m=>speech.push(m)});
  a.pcm(Buffer.alloc(20));
  assert.equal(a.fallback('Already spoken.'),false);
  a.exact('Completed once.');
  assert.equal(speech.filter(m=>m.local).length,1);
  assert.equal(speech.at(-1).local,'Completed once.');
}
