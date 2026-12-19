// Fix A on the Live side: a step with a made-up `do` is refused clearly; a click by coordinates with no screenshot takes one itself (and
// does not run); text from an earlier failed request is not typed for a different request; "let me type it now" after another tool ran is nudged
// (twice at most, never silent); a promise cut off by an interruption is remembered for the next turn; "look it up in <app>" after only
// opening it is nudged; a screenshot frame is given a moment before the tool answer.
import assert from 'node:assert/strict';
import { GeminiLive, promisesAction } from '../geminilive.mjs';
import { isRetryWords, lookupIntent } from '../actions.mjs';

function mockWS(script) {
  const made = [];
  class WS {
    constructor() { this.sent = []; this.readyState = 0; this.l = {}; made.push(this); queueMicrotask(() => { this.readyState = 1; this.emit('open', {}); }); }
    addEventListener(t, f) { (this.l[t] ??= []).push(f); }
    emit(t, ev) { for (const f of this.l[t] ?? []) f(ev); }
    server(o) { this.emit('message', { data: JSON.stringify(o) }); }
    send(d) { const m = JSON.parse(d); this.sent.push({ ...m, _t: Date.now() }); queueMicrotask(() => script(this, m)); }
    close(code = 1000) { if (this.readyState === 3) return; this.readyState = 3; this.emit('close', { code, reason: '' }); }
  }
  WS.made = made;
  return WS;
}
const say = (sock, words) => { sock.server({ serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: Buffer.alloc(4).toString('base64') } }] } } }); sock.server({ serverContent: { outputTranscription: { text: words } } }); sock.server({ serverContent: { turnComplete: true } }); };
const calls = (sock, ...fc) => sock.server({ toolCall: { functionCalls: fc.map(([id, name, args]) => ({ id, name, args: args ?? {} })) } });
const collect = async (it) => { const out = []; for await (const e of it) out.push(e); return out; };
const mk = (WS, extra = {}) => new GeminiLive({ getKey: async () => 'k', model: 'gemini-3.8-live', system: 's', WebSocketImpl: WS, frameSettleMs: 0, silenceMs: 3000, ...extra });
const SHOT = { text: 'Screenshot taken.', images: [{ mimeType: 'image/png', data: 'SHOT' }] };
const noteOf = (m) => m.clientContent?.turns?.[0]?.parts?.[0]?.text ?? '';
const isNote = (m) => /^\[(Jarvis )?system note/.test(noteOf(m));
const responses = (WS) => WS.made[0].sent.filter((m) => m.toolResponse).map((m) => m.toolResponse.functionResponses[0]);
const texts = (ev) => ev.filter((e) => e.type === 'text').map((e) => e.text).join('');

// ---- pure ----
for (const t of ['Let me type it now.', "I'll go type it right now.", "I'm going to click it.", 'Let me go and paste that in.', 'Done. Let me type it into the document now.']) assert.equal(promisesAction(t), true, t);
for (const t of ['I typed it.', 'Let me know if you want me to type it.', 'If you like, I can open it.', 'It is done.', '']) assert.equal(promisesAction(t), false, t);
assert.equal(promisesAction(`${'A long and rambling sentence about the weather. '.repeat(8)}Let me type it now.`), true, 'no length limit');
// I4: future-tense lines about something that was scheduled or is conditional on time are not unkept promises.
for (const t of ["Done. I'll remind you at five.", "All set. I'll text you when the job finishes.", "Your mission is running. I'll send you the essay when it is done.", "I'll open it whenever you say.", "I'll tell you tomorrow morning."]) assert.equal(promisesAction(t), false, t);
assert.equal(promisesAction("Let me type it now."), true);
// Round 2: "let me" + an action verb always counts, even with a time word in the sentence.
for (const t of ["Let me search for tomorrow's weather.", 'Let me look up when the movie starts.', 'Let me click it once.', 'Let me type it in a moment.', 'Let me open it later today.']) assert.equal(promisesAction(t), true, t);
assert.equal(promisesAction("Done. I'll remind you.", { scheduled: false }), true, 'without a scheduling tool, "I\'ll remind you" is still a promise');
assert.equal(promisesAction("Done. I'll remind you.", { scheduled: true }), false);
assert.equal(promisesAction("Saved. Let me type it now.", { scheduled: true }), true, 'a scheduling tool does not excuse typing');
// I5: a bare retry or confirmation
for (const t of ['try again', 'yes do it', 'do it again', 'go ahead', 'yes', 'please try again', 'okay, once more', 'retry']) assert.equal(isRetryWords(t), true, t);
for (const t of ['type hello there into the note', 'what time is it', '', 'yes open Safari and search for cats']) assert.equal(isRetryWords(t), false, t);
assert.deepEqual(lookupIntent('look up the definition of human in Dictionary'), { app: 'Dictionary' });
assert.deepEqual(lookupIntent('search for pizza in Notes please'), { app: 'Notes' });
assert.equal(lookupIntent('find me a pizza place in Boston') !== null, true, 'a candidate; the guard also needs the app to have been opened');
assert.equal(lookupIntent('search for cats on google'), null);

console.log('an unknown step "do" is refused in plain words, be');
// ---- an unknown step "do" is refused in plain words, before any screenshot rule ----
{
  const WS = mockWS((sock, m) => { if (m.setup) return sock.server({ setupComplete: {} }); if (m.clientContent?.turnComplete) return calls(sock, ['a1', 'act_in_app', { target: 'Notes', steps: [{ do: 'write', text: 'hi' }, { do: 'click_at', x: 1, y: 2 }] }]); if (m.toolResponse) say(sock, 'Sorry.'); });
  const s = mk(WS), ran = [];
  await collect(s.turn('type hi', { runTool: async (c) => { ran.push(c.name); return { text: 'x' }; } }));
  assert.deepEqual(ran, []);
  assert.match(responses(WS)[0].response.error, /"write" is not an act_in_app step\. Use one of: click_text, fill/);
  s.close();
}

console.log('refused click: auto screenshot names the window, identical retry rejected');
// ---- 2026-12-19 15:42: the auto screenshot after a refusal is of the window the call named, and the same numbers are not accepted again ----
{
  let n = 0;
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (m.clientContent?.turnComplete) return calls(sock, ['a1', 'act_in_app', { target: 'Google Chrome', steps: [{ do: 'click_at', x: 756, y: 715 }] }]);
    if (m.toolResponse) { n++; if (n === 1) return calls(sock, ['a2', 'act_in_app', { target: 'Google Chrome', steps: [{ do: 'click_at', x: 756, y: 715 }] }]); say(sock, 'I could not.'); }
  });
  const s = mk(WS), ran = [];
  await collect(s.turn('click the profile icon', { runTool: async (c) => { ran.push(c); return c.name === 'take_screenshot' ? SHOT : { text: 'In Chrome: clicked' }; } }));
  assert.deepEqual(ran.map((c) => c.name), ['take_screenshot'], 'only the screenshot ran; the identical retry did not');
  assert.equal(ran[0].args.target, 'Google Chrome');
  const rs = WS.made[0].sent.filter((m) => m.toolResponse).map((m) => m.toolResponse.functionResponses[0]);
  assert.match(rs[1].response.error, /same numbers as before the new screenshot/);
  s.close();
}

console.log('a click by coordinates without a screenshot: one i');
// ---- a click by coordinates without a screenshot: one is taken for it, the click is not run, the retry runs ----
{
  let n = 0;
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (m.clientContent?.turnComplete) return calls(sock, ['a1', 'act_in_app', { target: 'Notes', steps: [{ do: 'click_at', x: 1, y: 2 }] }]);
    if (m.toolResponse) { n++; if (n === 1) return calls(sock, ['a2', 'act_in_app', { target: 'Notes', steps: [{ do: 'click_at', x: 3, y: 4 }] }]); say(sock, 'Clicked.'); }
  });
  const s = mk(WS), ran = [];
  const ev = await collect(s.turn('click the box', { runTool: async (c) => { ran.push(c.name); return c.name === 'take_screenshot' ? SHOT : { text: 'In Notes: clicked' }; } }));
  assert.deepEqual(ran, ['take_screenshot', 'act_in_app'], 'a screenshot for the first call, the second call runs');
  const [r1, r2] = responses(WS).length ? WS.made[0].sent.filter((m) => m.toolResponse).map((m) => m.toolResponse.functionResponses[0]) : [];
  assert.match(r1.response.error, /those coordinates were not from a screenshot of this turn\. I took one for you/);
  assert.ok(r2.response.output);
  assert.ok(WS.made[0].sent.some((m) => m.realtimeInput?.video?.data === 'SHOT'), 'the picture goes to the model');
  assert.equal(texts(ev), 'Clicked.');
  s.close();
}

console.log('text from a failed earlier request is not typed fo');
// ---- text from a failed earlier request is not typed for a different request ----
{
  let turnNo = 0, step = 0;
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (m.clientContent?.turnComplete && !isNote(m)) { turnNo++; step = 0; return calls(sock, ['t' + turnNo, 'act_in_app', { target: 'Notes', steps: [{ do: 'type', text: turnNo === 1 ? 'purple elephant' : 'purple elephant' }] }]); }
    if (m.toolResponse) say(sock, 'Done.');
  });
  const s = mk(WS), ran = [];
  const runTool = async (c) => { ran.push(c.args.steps[0].text); return { text: 'the cursor is not in a text field', isError: true }; };
  // turn 1: he asked for it, it failed
  await collect(s.turn('please type purple elephant', { runTool }));
  assert.equal(ran.length, 1);
  assert.match(responses(WS)[0].response.error, /That attempt is over: do not reuse its text/);
  // turn 2: he asks for something else; the model reuses the old phrase
  const WS2 = WS.made[0]; WS2.sent.length = 0;
  await collect(s.turn('type hello there into the note', { runTool }));
  assert.equal(ran.length, 1, 'the old phrase was not run');
  const resp = WS2.sent.filter((m) => m.toolResponse).map((m) => m.toolResponse.functionResponses[0]).at(-1);
  assert.match(resp.response.error, /earlier request that failed, and he did not say it this turn/);
  // turn 3: he says it again: allowed
  await collect(s.turn('type purple elephant again', { runTool }));
  assert.equal(ran.length, 2);
  // I5: after another failure, a bare "try again" retries the SAME pending text; a different request still cannot reuse it
  await collect(s.turn('try again', { runTool }));
  assert.equal(ran.length, 3, 'a bare retry may redo the most recent failed text');
  await collect(s.turn('open the calendar please', { runTool }));
  assert.equal(ran.length, 3, 'an unrelated request cannot');
  s.close();
}

console.log('"let me type it now" after another tool ran: nudge');
// ---- "let me type it now" after another tool ran: nudged; twice at most; the second one asks for an honest line ----
{
  let step = 0;
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (m.clientContent?.turnComplete && !isNote(m)) return calls(sock, ['o1', 'open', { target: 'Docs' }]);
    if (m.toolResponse) return say(sock, m.toolResponse.functionResponses[0].id === 'o1' ? 'Docs is open. Let me type it now.' : 'Typed it.');
    if (isNote(m)) { step++; if (step === 1) return calls(sock, ['t1', 'act_in_app', { target: 'Docs', steps: [{ do: 'type', text: 'hello' }] }]); }
  });
  const s = mk(WS), ran = [];
  const ev = await collect(s.turn('open docs and type hello', { runTool: async (c) => { ran.push(c.name); return { text: 'ok' }; } }));
  const notes = WS.made[0].sent.filter(isNote).map(noteOf);
  assert.equal(notes.length >= 1, true);
  assert.match(notes[0], /you said you would do something but called no tool after that/);
  assert.deepEqual(ran, ['open', 'act_in_app'], 'the nudge got the tool called');
  s.close();
  void ev;
}
// I4: after a reminder tool succeeded, "I'll remind you at five" is not an unkept promise.
{
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (m.clientContent?.turnComplete) return calls(sock, ['r1', 'remember_commitment', { text: 'call mum' }]);
    if (m.toolResponse) say(sock, "Done. I'll remind you at five.");
  });
  const s = mk(WS), ran = [];
  const ev = await collect(s.turn('remind me to call mum at five', { runTool: async (c) => { ran.push(c.name); return { text: 'saved' }; } }));
  assert.deepEqual(ran, ['remember_commitment']);
  assert.equal(WS.made[0].sent.filter(isNote).length, 0, 'no nudge');
  assert.doesNotMatch(texts(ev), /wasn't able/);
  s.close();
}
// I5 expiries, with an injected clock: a bare retry works for 2 minutes; a failed phrase is forgotten after 10.
{
  let now = 1_000_000;
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (m.clientContent?.turnComplete && !isNote(m)) return calls(sock, ['t' + (++WS.n), 'act_in_app', { target: 'Notes', steps: [{ do: 'type', text: WS.phrase }] }]);
    if (m.toolResponse) say(sock, 'Done.');
  });
  WS.n = 0; WS.phrase = 'purple elephant';
  const s = mk(WS, { clock: () => now }), ran = [];
  const runTool = async (c) => { ran.push(c.args.steps[0].text); return { text: 'the cursor is not in a text field', isError: true }; };
  await collect(s.turn('please type purple elephant', { runTool })); assert.equal(ran.length, 1);
  now += 60_000; await collect(s.turn('try again', { runTool })); assert.equal(ran.length, 2, 'within 2 minutes: allowed');
  now += 3 * 60_000; await collect(s.turn('try again', { runTool })); assert.equal(ran.length, 2, 'after 2 minutes a bare retry no longer vouches for it');
  now += 8 * 60_000; await collect(s.turn('type hello into the note', { runTool })); assert.equal(ran.length, 3, 'after 10 minutes the old phrase is forgotten, so it is not blocked');
  s.close();
}
// A promise before the tool, a clean answer after it: no nudge.
{
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (m.clientContent?.turnComplete) { sock.server({ serverContent: { outputTranscription: { text: 'Let me open it. ' } } }); return calls(sock, ['o1', 'open', { target: 'Docs' }]); }
    if (m.toolResponse) say(sock, 'Docs is open.');
  });
  const s = mk(WS);
  await collect(s.turn('open docs', { runTool: async () => ({ text: 'ok' }) }));
  assert.equal(WS.made[0].sent.filter(isNote).length, 0);
  s.close();
}

// E7: after message_contact returned its outcome, narrating "I will send him a message" is not a broken promise: no nudge, no invented " I wasn't able to do that."
{
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (m.clientContent?.turnComplete && !isNote(m)) return calls(sock, ['m1', 'message_contact', { to: 'Asher', text: 'Hi' }]);
    if (m.toolResponse) return say(sock, 'I found Asher in your contacts. I will send him a message that says Hi.');
    if (isNote(m)) return say(sock, 'It was sent.');
  });
  const s = mk(WS);
  const ev = await collect(s.turn('message Asher hi', { runTool: async () => ({ text: 'Outcome: SENT. Messages accepted it for Asher by iMessage.' }) }));
  assert.ok(!/wasn't able to do that/.test(texts(ev)), 'no invented apology after a send');
  assert.equal(WS.made[0].sent.filter((m) => isNote(m) && /you said you would do something|you still did nothing/.test(noteOf(m))).length, 0, 'no "you did nothing" nudge after a send');
  s.close();
}
// ...but with a failed outcome the same words still get one honest correction, and still no extra apology of ours
{
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (m.clientContent?.turnComplete && !isNote(m)) return calls(sock, ['m1', 'message_contact', { to: 'Asher', text: 'Hi' }]);
    if (m.toolResponse) return say(sock, 'Okay. I will send him a message that says Hi.');
    if (isNote(m)) return say(sock, 'It was not sent.');
  });
  const s = mk(WS);
  const ev = await collect(s.turn('message Asher hi', { runTool: async () => ({ text: 'Outcome: NOT SENT. Not sent to Asher: Messages couldn\'t send it.' }) }));
  const notes = WS.made[0].sent.filter(isNote).map(noteOf);
  assert.equal(notes.length, 1, 'one correction, not two nudges');
  assert.match(notes[0], /NOT SENT/);
  assert.ok(!/wasn't able to do that/.test(texts(ev)));
  s.close();
}
// R1: after the message outcome was corrected once, a promise about some OTHER action in the same turn is still nudged
{
  let step = 0;
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (m.clientContent?.turnComplete && !isNote(m)) return calls(sock, ['m1', 'message_contact', { to: 'Asher', text: 'Hi' }]);
    if (m.toolResponse) return say(sock, 'Okay. I will send him a message that says Hi.');
    if (isNote(m)) { step++; return say(sock, step === 1 ? 'It was sent. Now let me type it into the document.' : 'I could not type it, sorry.'); }
  });
  const s = mk(WS);
  await collect(s.turn('message Asher hi and type it', { runTool: async () => ({ text: 'Outcome: SENT. Messages accepted it.' }) }));
  const notes = WS.made[0].sent.filter(isNote).map(noteOf);
  assert.ok(notes.some((n) => /you said you would do something/.test(n)), 'the second promise is nudged');
  s.close();
}
console.log('a promise cut off by an interruption is remembered');
// ---- a promise cut off by an interruption is remembered and said at the next text turn ----
{
  let first = true;
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (m.clientContent?.turnComplete) {
      if (first) { first = false; sock.server({ serverContent: { outputTranscription: { text: 'Sure. Let me type it now.' } } }); sock.server({ serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: Buffer.alloc(4).toString('base64') } }] } } }); return sock.server({ serverContent: { interrupted: true } }); }
      return say(sock, 'Okay.');
    }
  });
  const s = mk(WS);
  await collect(s.turn('type it', { runTool: async () => ({ text: 'ok' }) }));
  await collect(s.turn('actually yes do it', { runTool: async () => ({ text: 'ok' }) }));
  const sentText = WS.made[0].sent.filter((m) => m.clientContent?.turnComplete).map(noteOf).at(-1);
  assert.match(sentText, /before he cut in you said "Sure\. Let me type it now\."/);
  s.close();
}

console.log('"look it up in Dictionary": opening it and answeri');
// ---- "look it up in Dictionary": opening it and answering from memory is nudged to use a search step ----
{
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (m.clientContent?.turnComplete && !isNote(m)) return calls(sock, ['o1', 'open', { target: 'Dictionary' }]);
    if (m.toolResponse) return say(sock, 'A human is a person.');
    if (isNote(m)) return calls(sock, ['s1', 'act_in_app', { target: 'Dictionary', steps: [{ do: 'search', text: 'human' }] }]);
  });
  const s = mk(WS), ran = [];
  await collect(s.turn('open dictionary and look up the definition of human in Dictionary', { runTool: async (c) => { ran.push(c.name); return { text: 'ok' }; } }));
  const notes = WS.made[0].sent.filter(isNote).map(noteOf);
  assert.match(notes[0], /Opening the app was not the lookup[\s\S]*search step/);
  assert.deepEqual(ran, ['open', 'act_in_app']);
  s.close();
}

console.log('a screenshot frame is given a moment before the to');
// ---- a screenshot frame is given a moment before the tool answer ----
{
  const WS = mockWS((sock, m) => { if (m.setup) return sock.server({ setupComplete: {} }); if (m.clientContent?.turnComplete) return calls(sock, ['s1', 'take_screenshot']); if (m.toolResponse) say(sock, 'It is a page.'); });
  const s = mk(WS, { frameSettleMs: 80 });
  await collect(s.turn('what is on my screen', { runTool: async () => SHOT }));
  const sent = WS.made[0].sent;
  const frame = sent.find((m) => m.realtimeInput?.video?.data === 'SHOT'), resp = sent.find((m) => m.toolResponse);
  assert.ok(frame && resp);
  assert.ok(resp._t - frame._t >= 70, `the tool answer came ${resp._t - frame._t} ms after the frame`);
  s.close();
}
console.log('first-person claim with no tool: suffix');
{
  const WS = mockWS((sock, m) => { if (m.setup) return sock.server({ setupComplete: {} }); if (m.clientContent?.turnComplete) return say(sock, 'I clicked the profile icon.'); });
  const s = mk(WS);
  const ev = await collect(s.turn('click the profile icon', { runTool: async () => ({ text: 'x' }) }));
  assert.match(texts(ev), /I did not do that myself\./);
  s.close();
}

console.log('actions guard tests: passed');
