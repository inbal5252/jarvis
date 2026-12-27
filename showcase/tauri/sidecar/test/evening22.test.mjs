// What went wrong in his test on 22 Dec at 21:47–22:00, each as it happened. Run: npm test
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GeminiLive, claimsEffect } from '../geminilive.mjs';
import { createLiveMic } from '../livemic.mjs';
import { TurnGuard, namedCrew } from '../turnguard.mjs';
import { writeInDocs, timesIn } from '../docs.mjs';
import { createPictures } from '../pictures.mjs';
import { updateWaiting } from '../jarvis-update.mjs';
import { nearFile } from '../tools.mjs';
import { newsText, agentNews } from '../agents.mjs';
import { createHearing, otherScript } from '../mobile.mjs';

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
const chunk = (s, fill) => s.server({ serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: Buffer.alloc(8, fill).toString('base64') } }] } } });
const words = (s, t) => s.server({ serverContent: { outputTranscription: { text: t } } }), heard = (s, t) => s.server({ serverContent: { inputTranscription: { text: t } } }), end = (s, x = {}) => s.server({ serverContent: { turnComplete: true, ...x } });
const noteOf = (m) => m.clientContent?.turns?.[0]?.parts?.[0]?.text ?? '', isNote = (m) => /^\[(?:Jarvis )?system note/.test(noteOf(m));
const live = (WS, x = {}) => new GeminiLive({ getKey: async () => 'k', model: 'gemini-4-live', system: 's', WebSocketImpl: WS, manualActivity: true, ...x });
async function spoken(s, opts) { await s.audioStart(); s.sendAudio(Buffer.alloc(6400)); s.audioEnd(); const out = []; for await (const e of s.turn('(spoken)', { audio: true, runTool: async () => ({ text: 'ok', images: [] }), ...opts })) out.push(e); s.close(); return out; }
const text = (ev) => ev.filter((e) => e.type === 'text').map((e) => e.text).join(''), sound = (ev) => ev.filter((e) => e.type === 'audio').map((e) => e.pcm[0]);

// 1. "Make me a picture ...": the app makes it, and only one answer is heard, in Live's own voice.
for (const how of ['interrupted', 'turnComplete']) {
  let notes = 0;
  const WS = mockWS((s, m) => {
    if (m.setup) return s.server({ setupComplete: {} });
    if (m.realtimeInput?.activityEnd) { heard(s, 'Make me a picture of a red fox in the snow.'); chunk(s, 1); words(s, 'I cannot create images directly'); return; }
    if (isNote(m)) { notes++; assert.match(noteOf(m), /Making the picture/); if (how === 'interrupted') s.server({ serverContent: { interrupted: true } }); else end(s); chunk(s, 2); words(s, 'Making the picture.'); end(s); }
  });
  let asked = [];
  const ev = await spoken(live(WS), { local: (w) => { asked.push(w); return { say: 'Making the picture. It takes about twenty seconds.' }; } });
  assert.deepEqual(asked, ['Make me a picture of a red fox in the snow.']);
  assert.equal(notes, 1); assert.deepEqual(sound(ev), [2], `${how}: the first answer is never heard`); assert.equal(text(ev), 'Making the picture.');
}
// Nothing of the app's own: Live answers as always. And a shortcut that speaks for itself ends the turn in silence.
{
  const WS = mockWS((s, m) => { if (m.setup) return s.server({ setupComplete: {} }); if (m.realtimeInput?.activityEnd) { heard(s, 'What time is it?'); chunk(s, 1); words(s, 'It is ten.'); end(s); } });
  assert.equal(text(await spoken(live(WS), { local: () => null })), 'It is ten.');
  assert.equal((await spoken(live(WS), { local: () => ({ quiet: true }) })).filter((e) => e.type !== 'heard').length, 0);
  assert.equal(text(await spoken(live(WS), { local: () => { throw new Error('x'); } })), 'It is ten.', 'a broken shortcut never costs the answer');
}
// 2. The languages he speaks are given; a line that refuses them opens without them.
{
  let setups = [];
  const WS = mockWS((s, m) => { if (m.setup) { setups.push(m.setup.inputAudioTranscription); if (m.setup.inputAudioTranscription.languageCodes && WS.fussy) return s.close(1007); s.server({ setupComplete: {} }); } if (m.realtimeInput?.activityEnd) { heard(s, 'hi'); chunk(s, 1); words(s, 'Hello.'); end(s); } });
  await spoken(live(WS, { langs: ['en-US', 'he-IL'] })); assert.deepEqual(setups[0], { languageCodes: ['en-US', 'he-IL'] });
  WS.fussy = true; setups = []; assert.equal(text(await spoken(live(WS, { langs: ['en-US'] }))), 'Hello.'); assert.deepEqual(setups, [{ languageCodes: ['en-US'] }, {}]);
}
// 3. "I have opened the platform for you" after only a web search is corrected; news about an agent's saved report is not.
for (const t of ['I have opened the platform for you', "I've sent it", 'I just typed the story', 'I have saved the report']) assert.ok(claimsEffect(t), t);
for (const t of ['I found three pictures', 'I have checked your calendar', 'I looked it up', 'You opened it earlier']) assert.ok(!claimsEffect(t), t);
{
  const notes = [];
  const WS = mockWS((s, m) => {
    if (m.setup) return s.server({ setupComplete: {} });
    if (m.realtimeInput?.activityEnd) { heard(s, 'Find one in Google AI Studio.'); return s.server({ toolCall: { functionCalls: [{ id: 'w', name: 'web_search', args: { query: 'fox' } }] } }); }
    if (m.toolResponse) { chunk(s, 1); words(s, 'I have opened the platform for you.'); return end(s); }
    if (isNote(m)) { notes.push(noteOf(m)); words(s, 'I only searched the web; nothing was opened.'); end(s); }
  });
  await spoken(live(WS)); assert.equal(notes.length, 1); assert.match(notes[0], /do not say you did it/);
}
{
  const notes = [];
  const WS = mockWS((s, m) => { if (m.setup) return s.server({ setupComplete: {} }); if (isNote(m)) notes.push(1); if (m.clientContent?.turnComplete) { words(s, 'The scout found three keyboards, and I have saved the full report for you.'); end(s); } });
  const s = live(WS), out = []; for await (const e of s.turn('[now] (System, not Inbal: news from your background agents.)', { runTool: async () => ({ text: '', images: [] }) })) out.push(e); s.close();
  assert.equal(notes.length, 0); assert.ok(!text(out).includes('I did not do that myself'));
}
// 4. "Send the tidier ...": never done alone.
for (const [t, who] of [['Send the tidier to suggest a plan', 'tidier'], ['I asked Send to the Tidier to suggest a plan for my downloads folder', 'tidier'], ['ask the scout to find keyboards', 'scout'], ["open the scout's report", null], ["get the scout's report", null], ['what did the writer say', null]]) assert.equal(namedCrew(t), who, t);
{
  const g = new TurnGuard('Send the tidier to suggest a plan for my downloads'), c = (name) => g.check({ name, args: {} });
  assert.match(c('list_files'), /send_agent now with subagent "tidier"/); assert.equal(c('send_agent'), null);
  g.record({ name: 'send_agent' }, { isError: true }); assert.equal(c('list_files'), null, 'it could not start: helped another way');
}
// 5. The first take after a quiet spell: the line died, and his words are sent again instead of lost.
{
  const sent = [], logs = []; let open = false, tries = 0, turns = 0, told = 0;
  const session = { get open() { return open; }, audioStart: async () => { if (++tries === 1) throw Object.assign(new Error('closed'), { kind: 'closed', live: true }); open = true; }, sendAudio: (b) => { if (!open) return false; sent.push(b.length); return true; }, audioEnd() {}, discardAudio() {} };
  const mic = createLiveMic({ session: () => session, active: () => true, startTurn: () => { turns++; }, log: (k) => logs.push(k), onDown: () => { told++; } });
  mic.begin(); for (let i = 0; i < 3; i++) mic.chunk(Buffer.alloc(4000).toString('base64'));
  assert.equal(await mic.end({ spoke: true }), true); assert.deepEqual(sent, [4000, 4000, 4000]); assert.equal(turns, 1); assert.equal(told, 0); assert.ok(logs.includes('live_take_resent'));
}
// 6. Google Docs: read back for real. Missing once: pasted again. Missing twice: he is told, never "typed".
{
  const story = 'In the quiet hum of the abandoned station, Unit 7 paused.';
  const run = async (reads) => { let n = 0, pastes = 0, opened = false; const r = await writeInDocs({ text: story, open: async () => { opened = true; }, look: async () => ({ title: opened ? 'Untitled document - Google Docs' : 'x' }), clickBody: async () => {}, paste: async () => { pastes++; return { verdict: 'unknown', clip: '' }; }, readBack: async () => reads[Math.min(n++, reads.length - 1)], sleep: async () => {}, loadMs: 50 }); return { ...r, pastes }; };
  let r = await run([`\n${story}\n`]); assert.equal(r.verdict, 'verified'); assert.equal(r.pastes, 1);
  r = await run(['', '', story]); assert.equal(r.verdict, 'verified'); assert.equal(r.pastes, 2);
  r = await run(['', story]); assert.equal(r.pastes, 1, 'it was only late: never pasted twice');
  r = await run(['']); assert.equal(r.verdict, 'failed'); assert.match(r.text, /NOT in the Google Doc/);
  r = await run([null]); assert.equal(r.verdict, 'unverified');
  assert.equal(timesIn(`${story} ${story}`, story), 2);
}
// 7. Pictures: NVIDIA first, the next model when one refuses, and the reason is in the log without the key.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pics-')), asked = [], logs = [];
  const make = (answers) => createPictures({ dir, keys: async () => ['g'], nvidia: async () => 'nv-secret', log: (k, d) => logs.push([k, d]), fetchImpl: async (u) => { asked.push(u); const a = answers.shift(); return a === 200 ? { ok: true, status: 200, json: async () => ({ artifacts: [{ base64: Buffer.from('jpg').toString('base64'), finishReason: 'SUCCESS' }] }) } : { ok: false, status: a, text: async () => 'no nv-secret here', json: async () => ({}) }; } });
  let r = await make([404, 200]).run({ kind: 'make', prompt: 'An image of a fox' });
  assert.equal(r.ok, true); assert.ok(asked.every((u) => u.startsWith('https://ai.api.nvidia.com/'))); assert.equal(asked.length, 2);
  assert.equal(logs[0][0], 'picture_nvidia'); assert.equal(logs[0][1].status, 404); assert.ok(!JSON.stringify(logs).includes('nv-secret'));
  r = await make([403, 403, 429]).run({ kind: 'make', prompt: 'An image of a fox' }); assert.equal(r.ok, false); assert.match(r.say, /NVIDIA/); assert.ok(!/add NVIDIA/.test(r.say), 'never "add NVIDIA" when it is there');
}
// 8. A report asked for one folder off is found, and the news gives its real path.
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'near-')); fs.mkdirSync(path.join(d, 'files')); fs.writeFileSync(path.join(d, 'files', 'r.md'), 'x');
  assert.equal(await nearFile(path.join(d, 'r.md')), path.join(d, 'files', 'r.md')); assert.equal(await nearFile(path.join(d, 'z.md')), null);
  const n = agentNews([{ id: 'a', title: 't', type: 'researcher', state: 'done', told: false, ended: 5, result: { outcome: 'o', files: [{ name: 'r.md', path: '/A/t/files/r.md' }] } }]);
  assert.match(newsText(n, 'Inbal'), /Files: \/A\/t\/files\/r\.md/);
}
// 9. Fixes on the Mac that are not in use yet.
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'src-')); for (const p of ['showcase/panel', 'showcase/roamies', 'showcase/tauri/sidecar', 'showcase/tauri/src-tauri/src', 'showcase/tauri/src-tauri/hands', 'showcase/tauri/src-tauri/voice', 'showcase/tauri/src-tauri/live']) fs.mkdirSync(path.join(d, p), { recursive: true });
  const built = path.join(d, 'built.mjs'), f = path.join(d, 'showcase/panel/a.js'); fs.writeFileSync(built, ''); fs.writeFileSync(f, ''); fs.utimesSync(built, 1000, 1000); fs.utimesSync(f, 900, 900);
  assert.equal(updateWaiting(d, built), false); fs.utimesSync(f, 2000, 2000); assert.equal(updateWaiting(d, built), true); assert.equal(updateWaiting('/nope', built), false);
}
// 10. "How's it?" came back as Marathi: the next model listens instead.
assert.ok(otherScript('कस आहे?') && otherScript('타이레놀 주사') && !otherScript("How's it going?") && !otherScript('מה שלומך') && !otherScript('42'));
{
  let n = 0; const hear = createHearing({ keys: async () => ['k'], fetchImpl: async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: n++ ? "How's it?" : 'कस आहे?' }] } }] }) }) });
  assert.equal(await hear(Buffer.alloc(10)), "How's it?");
}
// 11. Transcribe: the bubble stops thinking at once. The phone's notifications go to the phone.
const src = fs.readFileSync(new URL('../sidekick.mjs', import.meta.url), 'utf8');
assert.match(src, /if \(transcribe\.on\(\)\) \{[^\n]*\n\s*ui\(\{ kind: 'agent', e: \{ type: 'take_silent' \} \}\)/);
assert.match(src, /NOT sent: notifications are not switched on in the phone app yet/);
console.log('evening22 ok');
