// The night shift: 3 jobs, caps, the 7:00 stop, and real report files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createOvernight, parseOvernight, MAX_STEPS } from '../overnight.mjs';
import { collectReport, reportRules } from '../nightreport.mjs';

const at = (d, h, m = 0) => new Date(2026, 11, d, h, m).getTime(), mem = (v = {}) => ({ load: () => v, save: async (x) => { v = x; }, get v() { return v; } });

test('his words and the rules for the report', () => {
  assert.deepEqual(parseOvernight('Overnight, research 10 business ideas for students'), { kind: 'add', text: 'research 10 business ideas for students' });
  assert.deepEqual(parseOvernight('Tonight, build a page for my idea'), { kind: 'add', text: 'build a page for my idea' });
  assert.equal(parseOvernight('tonight remind me to call mum'), null);
  const r = reportRules('research 10 business ideas'); assert.match(r, /link to the source/); assert.match(r, /time to first income/);
});

test('3 jobs at most; a job over its steps is stopped; nothing runs past 7', async () => {
  let t = at(23, 20), n = 0; const f = mem(), stopped = [], agents = {}, said = [];
  const o = createOvernight({ load: f.load, save: f.save, now: () => t, agent: (id) => agents[id] ?? null, stop: (id, why) => stopped.push(why), tell: (x) => said.push(x), saveText: async () => '/x',
    collect: async ({ job, state }) => ({ short: `I researched ${job.text} (${state}).`, file: '/r.md' }), start: async () => { const id = `a${++n}`; agents[id] = { state: 'working', turns: 1 }; return id; } });
  for (const x of ['research one', 'research two', 'research three']) await o.run({ kind: 'add', text: x });
  assert.match(await o.run({ kind: 'add', text: 'research four' }), /3 overnight jobs already/);
  t = at(24, 1, 1); await o.tick(); agents.a1.turns = MAX_STEPS; t += 60_000; await o.tick(); assert.deepEqual(stopped, ['it used all its steps']); assert.equal(n, 2);
  t = at(24, 7, 0); await o.tick(); await o.tick(); assert.equal(stopped.at(-1), 'it was 7 in the morning'); assert.equal(n, 2, 'the third never starts');
  assert.equal(said.length, 1); assert.match(said[0].body, /0 of 3/); assert.match(said[0].body, /I researched research one \(late\)/); assert.equal(o.view().report.jobs[0].report, '/r.md');
});

test('report files, short version, missing sources', async () => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'nr-')), dir = path.join(home, 'agent'); await fs.mkdir(path.join(dir, 'files'), { recursive: true });
  await fs.writeFile(path.join(dir, 'files/report.md'), '# Ideas\nSee https://example.com'); await fs.writeFile(path.join(dir, 'files/short.md'), 'I researched ten ideas. Tutoring is first.');
  const r = await collectReport({ job: { text: 'research ten business ideas' }, dir, home, now: at(24, 6) });
  assert.match(r.file, /Developer\/Reports\/2026-12-24 /); assert.equal(r.short, 'I researched ten ideas. Tutoring is first.'); assert.match(await fs.readFile(r.shortFile, 'utf8'), /Full report:/);
  await fs.writeFile(path.join(dir, 'files/report.md'), '# Ideas');
  const u = await collectReport({ job: { text: 'research ten business ideas' }, dir, home, now: at(24, 6) }); assert.match(u.short, /names no sources/); assert.notEqual(u.file, r.file);
  const none = await collectReport({ job: { text: 'research moons' }, dir: path.join(home, 'no'), state: 'failed', outcome: 'the model was at its limit', home });
  assert.equal(none.file, null); assert.match(none.short, /^I could not get anywhere/);
});
