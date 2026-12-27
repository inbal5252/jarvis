// Open conversation (openline.mjs): requests run while he keeps talking, his own voice is not heard as his, quiet is not sent, and it always ends.
import assert from 'node:assert/strict';
import { asksToStop, createOpenLine, loudness, OPEN_NOTE, OpenLive, parseOpenLine } from '../openline.mjs';
import { liveRecorder } from '../livehistory.mjs';

const wait = (ms = 5) => new Promise((r) => setTimeout(r, ms)), until = async (f) => { for (let i = 0; i < 200 && !f(); i++) await wait(); assert.ok(f(), String(f)); };
class WS { // the server's side, by hand
  static all = []; static refuse = 0;
  constructor() { this.readyState = 0; this.sent = []; this.l = {}; WS.all.push(this); queueMicrotask(() => { if (WS.refuse > 0) { WS.refuse--; this.readyState = 3; this.fire('error', {}); this.fire('close', { code: 1006, reason: '' }); return; } this.readyState = 1; this.fire('open', {}); }); }
  addEventListener(k, f) { (this.l[k] ??= []).push(f); } removeEventListener() {}
  fire(k, e) { for (const f of this.l[k] ?? []) f(e); this[`on${k}`]?.(e); }
  send(x) { const m = JSON.parse(x); this.sent.push(m); if (m.setup) queueMicrotask(() => this.say({ setupComplete: {} })); }
  say(m) { this.fire('message', { data: JSON.stringify(m) }); }
  close() { this.readyState = 3; }
}
const tone = (v, n = 1600) => { const b = Buffer.alloc(n * 2); for (let i = 0; i < n; i++) b.writeInt16LE(i % 2 ? v : -v, i * 2); return b.toString('base64'); };
assert.equal(Math.round(loudness(Buffer.from(tone(1000), 'base64'))), 1000);

let t = 1_000_000, spoken = [], mics = [], turns = [], told = [], tools = [], release = null, headphones = false;
const mk = () => createOpenLine({
  session: () => new OpenLive({ getKey: async () => 'k', model: 'gemini-4-live', system: OPEN_NOTE, WebSocketImpl: WS, frameSettleMs: 0 }), recorder: liveRecorder, now: () => t,
  runTool: async (c) => { tools.push(c.name); if (c.name === 'slow') await new Promise((r) => { release = r; }); return { text: 'Opened Notes.', isError: false, images: [] }; },
  player: (id) => ({ id, pcm: (b) => spoken.push(b.length), end() {}, abort() {} }), mic: (on) => mics.push(on), onTurn: (rec, heard) => turns.push([heard, rec.reply]), stopWords: asksToStop, headphones: () => headphones, tell: (x) => told.push(x), log: () => {},
});
const line = mk(); assert.equal(await line.start(), true); const ws = WS.all.at(-1), audio = () => ws.sent.filter((m) => m.realtimeInput?.audio);
const cfg = ws.sent[0].setup.realtimeInputConfig; assert.equal(cfg.activityHandling, 'NO_INTERRUPTION'); assert.equal(cfg.automaticActivityDetection.disabled, undefined); assert.deepEqual(mics, [true]);

// ---- he goes on talking while a slow tool runs: his voice keeps going in and the next request is answered after it
line.chunk(tone(3000)); await until(() => audio().length === 1); assert.ok(!ws.sent.some((m) => m.realtimeInput?.activityStart || m.realtimeInput?.activityEnd), 'no push-to-talk marks');
ws.say({ serverContent: { inputTranscription: { text: 'open notes' } } }); ws.say({ toolCall: { functionCalls: [{ id: '1', name: 'slow', args: {} }] } }); await until(() => release);
t += 200; line.chunk(tone(3000)); assert.equal(audio().length, 2, 'heard while the tool still runs'); release();
await until(() => ws.sent.some((m) => m.toolResponse)); ws.say({ serverContent: { outputTranscription: { text: 'Done.' }, modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: Buffer.alloc(48000).toString('base64') } }] } } }); ws.say({ serverContent: { turnComplete: true } });
await until(() => turns.length === 1); assert.deepEqual(turns[0], ['open notes', 'Done.']); assert.deepEqual(spoken, [48000]); assert.equal(WS.all.length, 1, 'the same socket goes on');

// ---- one second of his voice is playing: the microphone sends silence, then counts again
t += 100; line.chunk(tone(5000)); assert.equal(loudness(Buffer.from(audio().at(-1).realtimeInput.audio.data, 'base64')), 0);
headphones = true; line.chunk(tone(5000)); assert.equal(Math.round(loudness(Buffer.from(audio().at(-1).realtimeInput.audio.data, 'base64'))), 5000, 'with headphones he can always be heard'); headphones = false;
t += 1600; line.chunk(tone(5000)); assert.ok(loudness(Buffer.from(audio().at(-1).realtimeInput.audio.data, 'base64')) > 4000);

// ---- quiet: after a few seconds nothing is sent, and the start of the next word is not lost
const n0 = audio().length; for (let i = 0; i < 100; i++) { t += 100; line.chunk(tone(20)); } const quiet = audio().length - n0; assert.ok(quiet > 20 && quiet < 60, `${quiet} chunks before it rests`); assert.equal(ws.sent.filter((m) => m.realtimeInput?.audioStreamEnd).length, 1);
t += 100; line.chunk(tone(4000)); assert.equal(audio().length - n0 - quiet, 9, 'the half second before the word goes too');

// ---- "stop listening" ends it after the answer; the line closes the microphone and the socket
ws.say({ serverContent: { inputTranscription: { text: 'Okay, thanks. Stop listening.' } } }); ws.say({ serverContent: { outputTranscription: { text: 'Goodbye.' } } }); ws.say({ serverContent: { turnComplete: true } });
await until(() => !line.on); assert.deepEqual(mics, [true, false]); assert.equal(ws.readyState, 3); line.chunk(tone(3000)); assert.equal(turns.length, 2);

// ---- an answer with nothing in it, or a dropped socket, opens a new one and what he said meanwhile is kept; a dead connection is said once
const two = mk(); mics = []; await two.start(); const a = WS.all.at(-1); two.chunk(tone(3000)); a.readyState = 3; a.fire('close', { code: 1011, reason: '' }); await until(() => WS.all.at(-1) !== a); two.chunk(tone(3000)); await until(() => WS.all.at(-1).sent.some((m) => m.realtimeInput?.audio)); assert.ok(two.on); two.stop(); assert.ok(!two.on);
const three = mk(); WS.refuse = 99; assert.equal(await three.start(), false); assert.ok(!three.on); assert.equal(told.length, 1); WS.refuse = 0;
const four = mk(); await four.start(); four.micEnded(); assert.ok(!four.on);

for (const x of ['open conversation', 'Jarvis, listen while I talk.', 'start open mic please', 'keep listening while I speak']) assert.equal(parseOpenLine(x), 'on', x);
for (const x of ['stop listening', 'close the mic please', 'end the conversation', 'okay, stop listening, Jarvis']) assert.equal(parseOpenLine(x), 'off', x);
for (const x of ['open the conversation with Dana', 'listen to music while I work', 'stop', 'stop the music']) assert.equal(parseOpenLine(x), null, x);
assert.ok(asksToStop('Send it to Dana. Stop listening.')); assert.ok(!asksToStop('tell her to stop listening to that song'));
console.log('openline ok'); process.exit(0);
