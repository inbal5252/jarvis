// Round 4 phase 1: verified outcomes, honest "not started", real failure reasons.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GeminiLive, claimsDone, UNCONFIRMED_RESULT } from '../geminilive.mjs';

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
  WS.made = made; return WS;
}
const say = (sock, words) => { sock.server({ serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: Buffer.alloc(4).toString('base64') } }] } } }); sock.server({ serverContent: { outputTranscription: { text: words } } }); sock.server({ serverContent: { turnComplete: true } }); };
const calls = (sock, ...fc) => sock.server({ toolCall: { functionCalls: fc.map(([id, name, args]) => ({ id, name, args: args ?? {} })) } });
const collect = async (it) => { const o = []; for await (const e of it) o.push(e); return o; };
const mk = (WS) => new GeminiLive({ getKey: async () => 'k', model: 'gemini-3.8-live', system: 's', WebSocketImpl: WS, frameSettleMs: 0, silenceMs: 3000 });
const noteOf = (m) => m.clientContent?.turns?.[0]?.parts?.[0]?.text ?? '';
const texts = (ev) => ev.filter((e) => e.type === 'text').map((e) => e.text).join('');

assert.equal(claimsDone("Done, it's playing now."), true);
assert.equal(claimsDone('I clicked the profile icon.'), true);
assert.equal(claimsDone('I could not check it.'), false);
assert.ok(UNCONFIRMED_RESULT.test('In Chrome: clicked "x" (ran; not confirmed, the effect was not checked).'));
assert.ok(!UNCONFIRMED_RESULT.test('Spotify reports: playing, "A" by B, volume 50.'));

// 1. an unconfirmed click then "I clicked it": one note, then an honest line if he still claims it.
{
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (m.clientContent?.turnComplete && !/^\[/.test(noteOf(m))) calls(sock, ['c1', 'act_in_app', { target: 'Chrome', steps: [{ do: 'click_text', text: 'icon' }] }]);
    else if (m.toolResponse || /^\[/.test(noteOf(m))) say(sock, 'Done, I clicked it.');
  });
  const s = mk(WS);
  const ev = await collect(s.turn('click the profile icon', { runTool: async () => ({ text: 'In Chrome: clicked "icon" (ran; not confirmed, the effect was not checked).', images: [] }) }));
  assert.ok(WS.made[0].sent.some((m) => /NOT confirmed/.test(noteOf(m))), 'a note says it is not confirmed');
  assert.match(texts(ev), /could not check that it worked/i);
  s.close();
}
// 2. a promise of work with no tool: "I haven't started anything".
{
  const WS = mockWS((sock, m) => { if (m.setup) return sock.server({ setupComplete: {} }); say(sock, "I'll work on it now."); });
  const s = mk(WS);
  const ev = await collect(s.turn('do my taxes', { runTool: async () => ({ text: 'ok', images: [] }) }));
  assert.match(texts(ev), /I haven't started anything/);
  s.close();
}
// 3. "I didn't catch that" only for a take with no transcript at all.
{
  const src = fs.readFileSync(new URL('../geminilive.mjs', import.meta.url), 'utf8');
  assert.match(src, /const unheard = audio && [^\n]*!heard\.trim\(\)/, 'unclear needs an empty transcript');
  assert.match(src, /it\.t === 'silence' && unheard/);
}
// 4. the unconfirmed wording lives in the click tool result.
assert.match(fs.readFileSync(new URL('../tools.mjs', import.meta.url), 'utf8'), /NOT_CHECKED = 'ran; not confirmed/);
console.log('ok');
