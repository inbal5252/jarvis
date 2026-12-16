// Screen-dependent tools (draw, click_at, ...) never run before a screenshot this turn; in one group they wait for the
// group's screenshot; a "look again first" refusal triggers the one automatic look.
import assert from 'node:assert/strict';
import { GeminiLive, SCREEN_DEPENDENT, SHOT_TOOLS } from '../geminilive.mjs';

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
const say = (sock, words) => { sock.server({ serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: Buffer.alloc(4).toString('base64') } }] } } }); sock.server({ serverContent: { outputTranscription: { text: words } } }); sock.server({ serverContent: { turnComplete: true } }); };
const PT = { beats: [{ say: 'here', marks: [{ kind: 'ring', at: { x: 10, y: 20, w: 5, h: 5 } }] }] }; // a mark placed by screenshot pixels
const calls = (sock, ...fc) => sock.server({ toolCall: { functionCalls: fc.map(([id, name, args]) => ({ id, name, args: args ?? (name === 'draw' ? PT : {}) })) } });
const collect = async (it) => { const out = []; for await (const e of it) out.push(e); return out; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mk = (WS) => new GeminiLive({ getKey: async () => 'k', model: 'gemini-3.8-live', system: 's', WebSocketImpl: WS });
const SHOT = { text: 'Screenshot taken.', images: [{ mimeType: 'image/png', data: 'SHOT' }] };
const isNote = (m) => /^\[(Jarvis )?system note/.test(m.clientContent?.turns?.[0]?.parts?.[0]?.text ?? '');
const noteText = (m) => m.clientContent.turns[0].parts[0].text;
assert.ok(['draw', 'click_at', 'pointer_drag', 'act_in_app'].every((n) => SCREEN_DEPENDENT.has(n)) && SHOT_TOOLS.has('take_screenshot'));

// (a) draw and take_screenshot in the SAME group: draw starts only after the screenshot finished; one toolResponse for both.
{
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (m.clientContent?.turnComplete) return calls(sock, ['d1', 'draw'], ['s1', 'take_screenshot']);
    if (m.toolResponse) say(sock, 'Pointed.');
  });
  const s = mk(WS), log = [];
  const runTool = async (c) => { log.push(`${c.name}:start`); await sleep(c.name === 'take_screenshot' ? 30 : 1); log.push(`${c.name}:end`); return c.name === 'take_screenshot' ? SHOT : { text: 'Drew it.' }; };
  const ev = await collect(s.turn('point at the save button', { runTool }));
  assert.deepEqual(log, ['take_screenshot:start', 'take_screenshot:end', 'draw:start', 'draw:end']);
  const types = ev.filter((e) => e.type.startsWith('tool_')).map((e) => `${e.type}:${e.name}`);
  assert.ok(types.indexOf('tool_end:take_screenshot') < types.indexOf('tool_start:draw'));
  const resp = WS.made[0].sent.filter((m) => m.toolResponse);
  assert.equal(resp.length, 1);
  assert.deepEqual(resp[0].toolResponse.functionResponses.map((r) => r.id).sort(), ['d1', 's1']);
  assert.equal(ev.filter((e) => e.type === 'text').map((e) => e.text).join(''), 'Pointed.');
  s.close();
}

// (c) draw with no screenshot this turn: not run, the model is told to take one.
{
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (m.clientContent?.turnComplete) return calls(sock, ['d1', 'draw']);
    if (m.toolResponse) say(sock, 'Okay.');
  });
  const s = mk(WS), ran = [];
  const ev = await collect(s.turn('point at the save button', { runTool: async (c) => { ran.push(c.name); return { text: 'x' }; } }));
  assert.deepEqual(ran, ['take_screenshot'], 'the draw did not run; a screenshot was taken for it');
  const r = WS.made[0].sent.find((m) => m.toolResponse).toolResponse.functionResponses[0];
  assert.match(r.response.error, /coordinates were not from a screenshot of this turn/);
  assert.equal(ev.find((e) => e.type === 'tool_end').isError, true);
  s.close();
}

// A draw after the model's own screenshot (an earlier step) runs normally.
{
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (m.clientContent?.turnComplete) return calls(sock, ['s1', 'take_screenshot']);
    if (m.toolResponse?.functionResponses[0].id === 's1') return calls(sock, ['d1', 'draw']);
    if (m.toolResponse) say(sock, 'Done.');
  });
  const s = mk(WS), ran = [];
  await collect(s.turn('point at the save button', { runTool: async (c) => { ran.push(c.name); return c.name === 'draw' ? { text: 'Drew it.' } : SHOT; } }));
  assert.deepEqual(ran, ['take_screenshot', 'draw']);
  s.close();
}

// (b) A refusal for an old picture: the one automatic look, then the model is told to redo the step; only once.
{
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (isNote(m)) return say(sock, 'Redone.');
    if (m.clientContent?.turnComplete) return calls(sock, ['s1', 'take_screenshot']);
    if (m.toolResponse?.functionResponses[0].id === 's1') return calls(sock, ['d1', 'draw']);
    if (m.toolResponse) say(sock, 'Sorry, that failed.');
  });
  const s = mk(WS), ran = [], logs = [];
  s.log = (k, d) => logs.push([k, d]);
  const stale = "That's from before the user's latest message. Look again first.";
  const ev = await collect(s.turn('point at the save button', { runTool: async (c) => { ran.push(c.id); return c.name === 'draw' ? { text: stale, isError: true } : SHOT; } }));
  assert.deepEqual(ran, ['s1', 'd1', 'auto-look-1']);
  const notes = WS.made[0].sent.filter(isNote);
  assert.equal(notes.length, 1);
  assert.match(noteText(notes[0]), /old picture[\s\S]*Redo the step/);
  assert.ok(WS.made[0].sent.some((m) => m.realtimeInput?.video?.data === 'SHOT'));
  assert.equal(ev.filter((e) => e.type === 'text').map((e) => e.text).join('').endsWith('Redone.'), true);
  assert.ok(logs.some(([k, d]) => k === 'live_guard' && d.kind === 'auto_look'));
  s.close();
}
console.log('livetoolorder ok');
