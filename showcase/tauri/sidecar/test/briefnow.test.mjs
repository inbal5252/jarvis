// Fix C: "give me my briefing" is answered NOW (a local phrase route reusing timedBriefNote, never touching briefDay) and is never turned into a reminder.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'roamies-bn-test-'));
process.env.HOME = TMP; process.env.USERPROFILE = TMP; delete process.env.ROAMIES_DATA_DIR;
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
const { isBriefingRequest, isBriefingOnly } = await import('../brief.mjs');

for (const t of ['briefing', 'Give me my briefing', 'give me a briefing.', 'Jarvis, give me my briefing', 'hey jarvis give me the daily briefing', 'brief me', 'Brief me please', 'morning briefing', 'my daily news briefing', 'Can you give me my briefing?', "what's my day", 'what is my day like', 'give me my daily news briefing', 'start my briefing']) assert.equal(isBriefingRequest(t), true, t);
for (const t of ['give me my briefing every morning', 'schedule a daily briefing at 8', 'remind me to write the briefing', 'write a briefing document about Nudigo', 'what is a briefing', 'brief the team on the launch', 'every day give me a briefing', '', 'hello', 'summarise the news']) assert.equal(isBriefingRequest(t), false, t);
assert.equal(isBriefingRequest('(System, not Inbal: it is time for the briefing)'), false, 'the system note itself never matches');
assert.equal(isBriefingOnly('daily news briefing'), true);
assert.equal(isBriefingOnly('Briefing'), true);
assert.equal(isBriefingOnly('Brief me'), true);
assert.equal(isBriefingOnly('daily briefing at 8'), false);
assert.equal(isBriefingOnly('Call Sam about the briefing'), false);

// the route in sidekick: answered by briefNow, which reuses timedBriefNote and never sets briefDay
const side = fs.readFileSync(new URL('../sidekick.mjs', import.meta.url), 'utf8');
const body = (a, b) => { const i = side.indexOf(a), j = side.indexOf(b, i + 1); assert.ok(i >= 0 && j > i, a); return side.slice(i, j); };
const now = body('async function briefNow(', '\nsetInterval(() => briefTick');
assert.match(body('async function gatherBrief(', '// "Give me my briefing"'), /timedBriefNote\(/, 'the same note as the morning one');
assert.doesNotMatch(now, /briefDay\s*=/, 'an on-demand briefing never marks the day as done');
assert.doesNotMatch(now, /saveConfig/);
assert.match(body('function enqueue(', '// The welcome tour'), /isBriefingRequest\(text\)[^\n]*briefNow\(/, 'enqueue routes the phrase before the model');
// the timed briefing and the on-demand one share their inputs
assert.match(body('async function briefTick(', 'async function briefNow('), /gatherBrief\(/);
assert.match(now, /gatherBrief\(/);

// no reminder or job named "briefing": the tools refuse, with a pointer to just asking
const { createTools } = await import('../tools.mjs');
const noop = () => {};
const { tools } = createTools({ userName: 'Inbal', workdir: TMP, allowActions: () => false, ui: noop, ask: noop, openUrl: noop, focus: null, jobs: {}, skills: {}, onCommitments: noop, showList: noop, fmtWhen: String, commitmentsText: () => '' });
const rc = tools.find((t) => t.name === 'remember_commitment'), sj = tools.find((t) => t.name === 'schedule_job');
await assert.rejects(rc.execute({ text: 'daily news briefing', due: '2026-12-18T08:00', kind: 'reminder', repeat: 'daily' }), /Nothing was saved[\s\S]*not a reminder or a job/i);
await assert.rejects(sj.execute({ title: 'Daily news briefing', brief: 'Give a briefing', due: '2026-12-18T08:00', repeat: 'daily' }), /Nothing was saved/i);
console.log('briefing now: passed');

// ---- review I5: Live transcripts reach it; the on-demand note is a request from him, not the app
{
  const { timedBriefNote, BRIEFING_NOW } = await import('../brief.mjs');
  const ask = timedBriefNote({ name: 'Inbal', weather: 'sunny', calendar: null, asked: true });
  assert.doesNotMatch(ask, /System, not|morning briefing time|unprompted/i);
  assert.match(ask, /Inbal asked for his briefing/);
  assert.match(timedBriefNote({ name: 'Inbal', weather: 'sunny', calendar: null }), /System, not Inbal: it's Inbal's morning briefing time/, 'the timed one is unchanged');
  assert.doesNotMatch(BRIEFING_NOW, /brief me|say /i, 'no dead-end phrase');
  assert.match(BRIEFING_NOW, /different title/, 'and it says how to get a real job with that name');
  assert.match(side, /timedBriefNote\(\{[^}]*asked: !timed/, 'the on-demand note is built as asked');
  assert.match(body('async function briefNow(', '\nsetInterval(() => briefTick'), /enqueue\(await gatherBrief\(\{ timed: false \}\)/);
  // not a "(System" turn, so it is not treated as app-initiated (unattended)
  assert.doesNotMatch(side, /String\(text\)\.startsWith\('\(System'\)[^\n]*asked/);
  // the Live transcript hook: runs the real function with stubs
  const fn = body('function liveHeardHook(', 'tools.push(...agents.tools);');
  const vm = await import('node:vm');
  const seen = [];
  const run = (heard) => { seen.length = 0; vm.runInNewContext(`${fn}\nliveHeardHook(${JSON.stringify(heard)});`, { isMissionStop: () => false, missions: { stop() { return false; }, awaitingApproval: () => false }, proactiveByVoice: () => false, captureRoute: () => false, focusRoute: () => false, wrapRoute: () => false, deadlineRoute: () => false, phoneRoute: () => false, readRoute: () => false, isBriefingRequest, briefNow: (o) => { seen.push(o); }, voiceAsks: { answer() {} }, say() {} }); return JSON.parse(JSON.stringify(seen)); };
  assert.deepEqual(run('Give me my briefing'), [{ byVoice: true }], 'a Live transcript starts the briefing');
  assert.deepEqual(run('what is the weather'), []);
  assert.deepEqual(run('give me my briefing every morning'), []);
}
console.log('briefing in Live: passed');
