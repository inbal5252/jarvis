// Guard regressions after the real-Mac test: taxes, pause, Spotify play.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GeminiLive, musicClickWant, foldMusicState } from '../geminilive.mjs';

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

// Guard regressions: a promise before a tool is not unkept; "didn't catch that" never after a tool; a Spotify click is checked with Spotify.
const CLICK = 'In Spotify: clicked "Play" (ran; not confirmed, the effect was not checked).';
const PLAYING = 'Spotify reports: playing, "Song" by Band, volume 50.';
// units
assert.equal(musicClickWant({ target: 'Spotify', steps: [{ do: 'click_text', text: 'Play' }] }, CLICK), 'playing');
assert.equal(musicClickWant({ target: 'Spotify', steps: [{ do: 'click_text', text: 'Pause' }] }, CLICK.replace('Play', 'Pause')), 'paused');
assert.equal(musicClickWant({ target: 'Chrome', steps: [{ do: 'click_text', text: 'Play' }] }, 'In Chrome: clicked "Play" (ran; not confirmed, the effect was not checked).'), null);
{
  const ok = foldMusicState(CLICK, 'playing', PLAYING);
  assert.equal(ok.confirmed, true); assert.doesNotMatch(ok.text, /not confirmed|not checked/);
  const bad = foldMusicState(CLICK, 'playing', 'Spotify reports: paused, "Song" by Band, volume 50.');
  assert.equal(bad.confirmed, false); assert.match(bad.text, /says paused, which is not what was asked/);
  assert.equal(foldMusicState(CLICK, 'playing', 'Spotify is not open.').confirmed, false);
}
// A: a confirmed play click: no unconfirmed note, no suffix
{
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (m.clientContent?.turnComplete && !/^\[/.test(noteOf(m))) calls(sock, ['c1', 'act_in_app', { target: 'Spotify', steps: [{ do: 'click_text', text: 'Play' }] }]);
    else if (m.toolResponse || /^\[/.test(noteOf(m))) say(sock, "Done, it's playing now.");
  });
  const s = mk(WS), seen = [];
  const ev = await collect(s.turn('play spotify', { runTool: async (c) => { seen.push(c.name); return { text: c.name === 'play_music' ? PLAYING : CLICK, images: [] }; } }));
  assert.deepEqual(seen, ['act_in_app', 'play_music']);
  assert.ok(!WS.made[0].sent.some((m) => /NOT confirmed/.test(noteOf(m))));
  assert.doesNotMatch(texts(ev), /could not check|not confirmed/i);
  s.close();
}
// A: still unchecked (Spotify unreachable): the plain wording, not an error-sounding one
{
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (m.clientContent?.turnComplete && !/^\[/.test(noteOf(m))) calls(sock, ['c1', 'act_in_app', { target: 'Spotify', steps: [{ do: 'click_text', text: 'Play' }] }]);
    else if (m.toolResponse || /^\[/.test(noteOf(m))) say(sock, "Done, it's playing now.");
  });
  const s = mk(WS);
  const ev = await collect(s.turn('play spotify', { runTool: async (c) => (c.name === 'play_music' ? { text: 'Spotify is not open.', images: [] } : { text: CLICK, images: [] }) }));
  assert.match(texts(ev), /I could not check that it worked\./);
  s.close();
}
// C: two nudges for a promise, then the tool did run and he promises again: never "I haven't started anything"
{
  let notes = 0;
  const WS = mockWS((sock, m) => {
    if (m.setup) return sock.server({ setupComplete: {} });
    if (m.clientContent?.turnComplete && !/^\[/.test(noteOf(m))) say(sock, "I'll work on it now.");
    else if (/^\[/.test(noteOf(m))) { notes++; if (notes === 2) { calls(sock, ['c1', 'open', { target: 'Taxes' }]); } else say(sock, "I'll work on it now."); }
    else if (m.toolResponse) say(sock, "I'll work on it now.");
  });
  const s = mk(WS);
  const ev = await collect(s.turn('work on my taxes', { runTool: async () => ({ text: 'Opened Taxes.', images: [] }) }));
  assert.doesNotMatch(texts(ev), /haven't started anything/);
  s.close();
}
// B: source checks (a spoken take is hard to script): a tool since the take began suppresses "didn't catch that"; the log line carries the facts
{
  const g = fs.readFileSync(new URL('../geminilive.mjs', import.meta.url), 'utf8'), k = fs.readFileSync(new URL('../sidekick.mjs', import.meta.url), 'utf8');
  assert.match(g, /unheard && this\.toolAt >= t0/);
  assert.match(g, /kind: 'unclear', got, called: \[\.\.\.called\], ms:/);
  assert.match(k, /logLine\('live_unclear', \{ turn: requestNo, called: err\.called/);
}
console.log('ok');
