// M7: an effect is checked before it is claimed. Run: npm test
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { NO_RESULT, packagedFileProblem, verifyWritten } from '../effects.mjs';
import { runLiveTool } from '../livetools.mjs';

const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'roamies-effects-')));
process.env.HOME = process.env.USERPROFILE = dir; // write_file only writes inside the home folder
process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));

// verifyWritten: real file ok; missing / wrong size / directory throw.
const f = path.join(dir, 'a.txt'); fs.writeFileSync(f, 'héllo');
assert.deepEqual(await verifyWritten(f, 'héllo'), { bytes: 6, created: true });
assert.equal((await verifyWritten(f, 'héllo', { existed: true })).created, false);
await assert.rejects(verifyWritten(path.join(dir, 'nope.txt'), 'x'), /not there afterwards/);
await assert.rejects(verifyWritten(f, 'a much longer text than what is on disk'), /holds 6 bytes/);
await assert.rejects(verifyWritten(dir, 'x'), /not a file/);
const liar = { stat: async () => ({ isFile: () => true, size: 0 }) };
await assert.rejects(verifyWritten('/x/y.txt', 'abc', { fs: liar }), /holds 0 bytes/, 'a write that did not land is caught');

// Packaged formats are refused by write_file.
for (const p of ['/a/report.docx', 'B.XLSX', 'c.pptx', 'd.pdf', 'e.pages', 'f.key']) assert.match(packagedFileProblem(p), /changed nothing/, p);
for (const p of ['/a/notes.md', 'x.html', 'y.csv', 'z.txt', 'docx.txt', 'a.docx.md']) assert.equal(packagedFileProblem(p), null, p);

// Live tool results: an empty result is never "Done.".
const tool = (name, execute, extra = {}) => ({ name, description: '', parameters: z.object({}), execute, ...extra });
{
  const r = await runLiveTool([tool('quiet', async () => '')], { name: 'quiet', args: {} });
  assert.equal(r.isError, false); assert.notEqual(r.text, 'Done.'); assert.equal(r.text, NO_RESULT); assert.match(r.text, /not verified/);
  const ok = await runLiveTool([tool('say', async () => 'Wrote 5 characters to /x.')], { name: 'say', args: {} });
  assert.equal(ok.text, 'Wrote 5 characters to /x.');
}
// Aborted before it starts: the tool never runs (sequential or not).
for (const executionMode of [undefined, 'sequential']) {
  let ran = 0;
  const ctl = new AbortController(); ctl.abort();
  const r = await runLiveTool([tool('act', async () => { ran++; return 'did it'; }, executionMode ? { executionMode } : {})], { name: 'act', args: {} }, { signal: ctl.signal });
  assert.equal(r.text, 'Stopped.'); assert.equal(ran, 0, `${executionMode ?? 'parallel'}: not run after the stop`);
}
// Aborted while it runs: "Stopped." now, the tool gets the abort signal, and a tool that still finishes is reported through onLate (never silent).
{
  const ctl = new AbortController(); let release, seenSignal; const late = [];
  const slow = tool('slow', (a, ctx) => new Promise((resolve) => { seenSignal = ctx.signal; release = () => resolve('Wrote the file.'); }));
  const p = runLiveTool([slow], { name: 'slow', args: {} }, { signal: ctl.signal, onLate: (x) => late.push(x) });
  await new Promise((r) => setTimeout(r, 10)); ctl.abort();
  assert.equal((await p).text, 'Stopped.'); assert.equal(seenSignal, ctl.signal, 'the tool can cancel itself');
  release(); await new Promise((r) => setTimeout(r, 10));
  assert.equal(late.length, 1); assert.equal(late[0].name, 'slow'); assert.match(late[0].text, /Wrote the file/);
}
// write_file itself: reports what really happened, refuses packaged formats, and says created vs replaced.
{
  const { createTools } = await import('../tools.mjs');
  const noop = async () => {};
  const work = path.join(dir, 'work'); fs.mkdirSync(work);
  const { tools } = createTools({ allowActions: () => true, ui: () => {}, ask: async () => 'Allow', openUrl: noop, onCommitments: noop, showList: noop, fmtWhen: String, commitmentsText: () => '', userName: 'Test', workdir: work, own: work });
  const wf = tools.find((t) => t.name === 'write_file');
  assert.match(await wf.execute({ path: 'a.md', content: 'hello' }, {}), /^Created .*a\.md: wrote 5 bytes \(checked on disk\)/);
  assert.equal(fs.readFileSync(path.join(work, 'a.md'), 'utf8'), 'hello');
  assert.match(await wf.execute({ path: 'a.md', content: 'hello again' }, {}), /^Replaced .*wrote 11 bytes/);
  await assert.rejects(wf.execute({ path: 'report.xlsx', content: 'text' }, {}), /not plain text/);
  assert.equal(fs.existsSync(path.join(work, 'report.xlsx')), false, 'nothing written to a packaged format');
}
// I-3: a late result goes through the same redaction as a normal one.
{
  const ctl = new AbortController(); let release; const late = [];
  const t = tool('leak', () => new Promise((resolve) => { release = () => resolve('card 4111 1111 1111 1111 and key sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789'); }));
  const p = runLiveTool([t], { name: 'leak', args: {} }, { signal: ctl.signal, onLate: (x) => late.push(x) });
  await new Promise((r) => setTimeout(r, 10)); ctl.abort(); await p; release(); await new Promise((r) => setTimeout(r, 10));
  assert.equal(late.length, 1); assert.doesNotMatch(late[0].text, /4111 1111 1111 1111/); assert.doesNotMatch(late[0].text, /sk-ant-api03-abcdefgh/);
}
// What he is told about a step that ended after he stopped the answer: its result in his words, never the tool's name or what is written for the model
{
  const { lateLine } = await import('../livetools.mjs');
  assert.equal(lateLine({ name: 'open', text: 'Opened Spotify; it is running (checked twice, a second apart; not necessarily in front: use focus_app to bring it forward).' }), 'You stopped me, but this was already done: Opened Spotify.');
  assert.equal(lateLine({ name: 'message_contact', text: 'Outcome: SENT. The text to Erez was sent.\nSay only this outcome in one short sentence; do not add an apology.' }), 'You stopped me, but this was already done: The text to Erez was sent.');
  for (const [name, text] of [['message_contact', 'Outcome: NOT SENT. Inbal did not say yes, so I did not send it.\nSay only this outcome in one short sentence.'], ['play_music', "That didn't work: Spotify didn't answer (exit null). I did not change anything I can confirm."], ['write_in_docs', 'The Google Docs page did not finish loading in 20 seconds, so I wrote nothing and made no file. Say so; offer to try again.'], ['connect_app', 'Still connecting Google Calendar: I opened the sign-in.'], ['read_window', 'A window with text.'], ['open', '']]) assert.equal(lateLine({ name, text }), null, `${name}: ${text}`);
}
console.log('effects tests: passed');
