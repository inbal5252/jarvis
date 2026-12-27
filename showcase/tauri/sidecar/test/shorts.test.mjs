import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createShorts, parseShort, readScript, scriptSystem, DEFAULT_SERIES, MALE_VOICES } from '../shorts.mjs';
import { captionGroups, assFile, wordTimes, fromAlignment, findFfmpeg, check, MARGIN } from '../shortsrender.mjs';
import { createPoster, createVideoServer } from '../shortspost.mjs';
import { createChannelCoach, insight, NO_NUMBERS, seconds } from '../channelcoach.mjs';

const BEATS = ['What if the moon vanished tonight?', 'First the night sky would go dark for everyone.', 'Then the tides would shrink to a third of today.', 'Sea animals that rely on tides would start to struggle.', 'The tilt of the earth could slowly begin to wander.', 'Seasons might swing wildly over millions of years.', 'So the moon is quietly keeping our whole world steady.'];
const SCRIPT = JSON.stringify({ title: 'What if the moon vanished?', description: 'A quick what if.', hashtags: ['#space'], character: 'a girl in a red jacket', beats: BEATS.map((say) => ({ say, show: 'the sky' })) });
const memory = (v = {}) => ({ load: () => v, save: async () => {} });

test('what counts as asking for a Short, and what does not', () => {
  assert.deepEqual(parseShort('Jarvis, make a Short about the moon vanishing'), { kind: 'new', topic: 'the moon vanishing', series: null });
  assert.deepEqual(parseShort('make the next episode of In this town'), { kind: 'episode', series: 'In this town', topic: '' });
  assert.equal(parseShort('make a Blind wedding short').series, 'Blind wedding');
  assert.equal(parseShort('post the short').kind, 'post'); assert.equal(parseShort('yes, post it').kind, 'yes'); assert.equal(parseShort('change the script so it is funnier').text, 'it is funnier');
  for (const s of ['make a short list about dinner', 'make a short summary of this', 'make a picture about the moon', 'go', 'yes', 'give me five video ideas', 'post this on Instagram', 'make me a reminder']) assert.equal(parseShort(s), null, s);
});

test('a script is checked, and only In this town is brainrot', () => {
  const r = readScript(SCRIPT); assert.ok(!r.error, r.error); assert.equal(r.hashtags[0], '#Shorts');
  assert.match(readScript(JSON.stringify({ beats: [{ say: 'hi' }] })).error, /beats/);
  assert.match(scriptSystem({ series: DEFAULT_SERIES[0], brainrot: true, past: [] }), /IS brainrot/);
  assert.match(scriptSystem({ series: DEFAULT_SERIES[2], brainrot: false, past: [] }), /NOT a brainrot/);
  assert.equal(DEFAULT_SERIES.filter((s) => s.brainrot).length, 1); for (const s of DEFAULT_SERIES) assert.ok(MALE_VOICES.includes(s.voice));
});

test('captions: 2 to 3 words, in order, inside the safe area', () => {
  const g = captionGroups(wordTimes('What if the moon vanished tonight? Nobody would sleep.', 0, 5));
  for (const c of g) assert.ok(c.text.split(' ').length <= 3, c.text);
  for (let i = 1; i < g.length; i++) assert.ok(g[i].start >= g[i - 1].end - 1e-9);
  const a = assFile(g); assert.match(a, /PlayResY: 1920/); assert.ok(MARGIN.bottom >= 420 && MARGIN.right >= 150);
  const chars = [...'Hi there. Bye now.'], t = chars.map((_, i) => i / 10);
  const f = fromAlignment(['Hi there.', 'Bye now.'], { characters: chars, character_start_times_seconds: t, character_end_times_seconds: t.map((x) => x + 0.1) }, 2);
  assert.equal(f.words.length, 4); assert.ok(Math.abs(f.durations[0] - 1) < 0.01); assert.ok(Math.abs(f.durations[0] + f.durations[1] - 2) < 0.01);
});

const ffmpeg = findFfmpeg();
test('the whole way: script, go, render, checks, redo, and posting only after Yes', { skip: !ffmpeg && 'no ffmpeg here (set JARVIS_FFMPEG)', timeout: 600_000 }, async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'shorts-')), posts = [], told = [], logs = [];
  let n = 0;
  const colours = ['red', 'green', 'blue', 'orange', 'purple', 'teal', 'brown'];
  const picture = async ({ file }) => { execFileSync(ffmpeg, ['-y', '-v', 'error', '-f', 'lavfi', '-i', `color=${colours[n++ % 7]}:s=540x960`, '-frames:v', '1', file]); };
  const gemini = async ({ text, voice }) => { assert.ok(MALE_VOICES.includes(voice)); const s = text.split(/\s+/).length / 2.8, pcm = Buffer.alloc(Math.round(s * 24000) * 2); for (let i = 0; i < pcm.length / 2; i++) pcm.writeInt16LE(Math.round(6000 * Math.sin(i / 12)), i * 2); return { pcm, rate: 24000 }; };
  const store = memory();
  const s = createShorts({ dir, store, ask: async () => SCRIPT, picture, tts: { eleven: async () => null, gemini }, ffmpeg: () => ffmpeg, post: async (v) => { posts.push(v); return { ok: true, videoId: 'abcdefghijk', say: 'Uploaded.' }; }, tell: (x) => told.push(x), log: (o) => logs.push(o), fontsDir: '/usr/share/fonts/truetype/dejavu' });
  assert.match(await s.handle('make a short about the moon vanishing'), /script for/);
  assert.equal(s.current().stage, 'script'); assert.equal(n, 0, 'nothing is made before go');
  assert.match(await s.handle('make the short'), /making it/); assert.equal(s.busy().id, 'short'); await s.done;
  const item = s.current(); assert.equal(item.stage, 'ready', item.error); assert.equal(n, 7);
  const c = await check(ffmpeg, { out: item.video, folder: path.dirname(item.video), fontsDir: '/usr/share/fonts/truetype/dejavu' });
  assert.deepEqual(c.problems, []); assert.ok(c.duration >= 15 && c.duration <= 59); assert.ok(c.box, 'captions are drawn');
  assert.equal(told[0].title, 'Your Short is ready'); assert.ok(!JSON.stringify(logs).includes('moon'), 'no script text in the log');
  assert.match(await s.act('shortredo:2'), /making it/); await s.done; assert.equal(n, 8, 'only that picture again'); assert.equal(s.current().stage, 'ready');
  assert.match(await s.act('shortyes'), /Nothing is waiting/); assert.equal(posts.length, 0);
  assert.match(await s.handle('post the short'), /PRIVATE\?/); assert.equal(posts.length, 0); assert.ok(s.cards().some((x) => x.title === 'Post it?'));
  assert.equal(await s.act('shortyes'), 'Uploaded.'); assert.equal(posts[0].privacy, 'private'); assert.equal(s.current().stage, 'posted');
  await fs.rm(dir, { recursive: true, force: true });
});

test('stop: a Short being made goes back to its script', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'shorts-'));
  const s = createShorts({ dir, store: memory(), ask: async () => SCRIPT, picture: ({ signal }) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(new Error('stopped')))), tts: { eleven: async () => null }, ffmpeg: () => '/bin/true', post: async () => ({}) });
  await s.handle('make a short about the moon'); await s.act('shortgo'); await new Promise((r) => setTimeout(r, 50));
  assert.equal(await s.act('shortstop'), 'Stopped.'); await s.done; assert.equal(s.current().stage, 'script'); assert.equal(s.busy(), null);
  await fs.rm(dir, { recursive: true, force: true });
});

test('upload goes through the workbench in pieces; a refusal opens YouTube Studio instead and posts nothing', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'post-')), file = path.join(dir, 'a.mp4'); await fs.writeFile(file, Buffer.alloc(700_000, 7));
  const calls = [], tool = (ok) => ({ tool: async (_s, name) => ({ execute: async (a) => { calls.push(name); if (name === 'COMPOSIO_REMOTE_WORKBENCH') { const m = /PART_\d+_OK/.exec(a.code_to_execute); return ok ? (m ? m[0] : 'S3KEY=abc/def ERR=None') : 'Error'; } assert.equal(a.tools[0].arguments.privacyStatus, 'private'); return '{"successful": true, "data": {"kind": "youtube#video", "id": "abcdefghijk"}}'; } }) });
  const v = { file, title: 't', description: 'd', tags: [], privacy: 'private' };
  let r = await createPoster({ mcp: tool(true), manual: async () => assert.fail('not needed') })(v); assert.ok(r.ok, r.say); assert.equal(r.videoId, 'abcdefghijk'); assert.equal(calls.filter((c) => c === 'COMPOSIO_REMOTE_WORKBENCH').length, 4);
  let manual = 0; r = await createPoster({ mcp: tool(false), manual: async () => { manual++; } })(v); assert.ok(!r.ok); assert.equal(manual, 1); assert.match(r.say, /nothing was posted/);
  const server = createVideoServer({ file: (id) => (id === 'x1' ? file : null) }); await new Promise((r2) => setTimeout(r2, 100));
  const got = await fetch(server.url('x1'), { headers: { range: 'bytes=0-9' } }); assert.equal(got.status, 206); assert.equal((await got.arrayBuffer()).byteLength, 10);
  assert.equal((await fetch(server.url('x1').replace('x1', 'zz'))).status, 404); server.close();
  await fs.rm(dir, { recursive: true, force: true });
});

test('the coach: what takes off, what next, drafts that are only sent after Yes, and the quota line', async () => {
  const now = Date.parse('2026-12-25T08:00:00Z'), v = (id, title, views, days) => ({ id, title, views, at: now - days * 864e5 });
  const i = insight([v('a', 'In this town: the pizza war', 5000, 1), v('b', 'What if one', 900, 9), v('c', 'What if two', 1100, 12), v('d', 'In this town 2', 4000, 20), v('e', 'In this town 3', 3000, 25)], {}, { now, series: DEFAULT_SERIES });
  assert.match(i.rising, /pizza war.*taking off/); assert.match(i.next, /In this town/);
  assert.equal(seconds('PT1M5S'), 65);
  const thread = { id: 'T', snippet: { videoId: 'aaaaaaaaaaa', totalReplyCount: 0, topLevelComment: { id: 'C1', snippet: { authorDisplayName: 'Sam', textDisplay: 'part 2?', publishedAt: new Date(now - 36e5).toISOString() } } } };
  const read = async (_m, slug) => (slug.includes('STATISTICS') ? { items: [{ id: 'UC1' }] } : slug.includes('COMMENT') ? { items: [thread] } : slug.includes('LIST_CHANNEL') ? { items: [] } : { items: [] });
  const sent = [], mcp = { tool: async () => ({ execute: async (a) => { sent.push(a.tools[0].arguments); return '{"successful": true}'; } }) };
  const coach = createChannelCoach({ mcp, ask: async () => '{"replies":[{"n":1,"text":"Soon!"}]}', ...memory(), read, now: () => now });
  assert.match(await coach.brief(), /1 new comment since yesterday/);
  assert.equal(coach.cards()[0].title, 'New comments'); assert.equal(await coach.act('replyyes'), 'Press Send on a reply first.'); assert.equal(sent.length, 0);
  await coach.act('reply:C1'); assert.equal(sent.length, 0); assert.equal(coach.cards()[0].title, 'Send this reply?');
  assert.equal(await coach.act('replyyes'), 'Reply sent.'); assert.deepEqual(sent[0], { parentId: 'C1', textOriginal: 'Soon!' });
  const out = createChannelCoach({ mcp, ask: async () => '', ...memory(), read: async () => { throw new Error('quotaExceeded'); } });
  assert.equal(await out.brief(), NO_NUMBERS);
});
