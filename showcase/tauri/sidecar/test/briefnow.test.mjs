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
await assert.rejects(rc.execute({ text: 'daily news briefing', due: '2026-12-18T08:00', kind: 'reminder', repeat: 'daily' }), /answered now[\s\S]*brief me/i);
await assert.rejects(sj.execute({ title: 'Daily news briefing', brief: 'Give a briefing', due: '2026-12-18T08:00', repeat: 'daily' }), /answered now/i);
console.log('briefing now: passed');
