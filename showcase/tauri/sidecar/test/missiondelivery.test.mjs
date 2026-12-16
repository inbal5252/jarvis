// M1/M2/M5: a mission's end is never silent. It is kept until it has been told, re-said by a plain line when the chat turn did not
// get through (a dead Live socket, a failed turn), and a mission cut off by a restart is reported to the owner.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'roamies-missiondelivery-'));
process.env.HOME = TMP; process.env.USERPROFILE = TMP; delete process.env.ROAMIES_DATA_DIR;
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
const { createMissions, DELIVERY_RETRY_MS } = await import('../mission.mjs');
const { createMissionApprovals } = await import('../approvals.mjs');

const T0 = new Date(2026, 11, 14, 10, 0, 0).getTime();
const OBJ = 'Research three laptops and write a comparison';
const until = async (cond, what) => { for (let i = 0; i < 400; i++) { if (cond()) return; await new Promise((r) => setTimeout(r, 5)); } assert.fail(`timed out: ${what}`); };
function rig({ leftovers = [] } = {}) {
  const r = { clock: T0, saved: [], delivered: [], runs: [] };
  r.m = createMissions({
    orchestrator: { run: (o, x) => new Promise((resolve) => { r.runs.push({ resolve, ...x }); }) },
    approvals: { begin() {}, end() {}, granted: () => [] },
    startTask: () => 't-1', logEvent: async () => {}, finishTask: async () => {},
    store: { read: () => null, write() {} }, saveMission: async (s) => { r.saved.push(s); }, loadMissions: async () => leftovers,
    liveTokens: () => ({ in: 0, out: 0 }), deliver: (s) => r.delivered.push(s), now: () => r.clock,
    setTimer: () => 0, clearTimer() {}, delay: () => 0, clearDelay() {},
  });
  return r;
}
const lastSaved = (r, id) => [...r.saved].reverse().find((s) => s.id === id);

// The end is kept as not told, and survives until told.
{
  const r = rig();
  const st = r.m.start(OBJ); await until(() => r.runs.length, 'run');
  r.runs[0].resolve({ status: 'done', summary: 'Made the page.', steps: {}, files: [], tokens: { in: 1, out: 1 }, reviewed: true });
  await until(() => r.delivered.length, 'delivered');
  assert.equal(lastSaved(r, st.id).told, false, 'saved as not told yet');
  assert.equal(r.m.undelivered().length, 1);
  assert.equal(r.m.overdue(), 0, 'not overdue straight away');
  r.clock += DELIVERY_RETRY_MS + 1;
  assert.equal(r.m.overdue(), 1, 'the chat turn did not confirm: a plain line is queued');
  const line = r.m.news().find((i) => i.endOf === st.id);
  assert.ok(line, 'a news item for the end'); assert.match(line.text, /finished/i); assert.match(line.text, /Made the page/);
  assert.equal(r.m.overdue(), 0, 'queued once');
  r.m.markTold([line.id]);
  assert.equal(r.m.undelivered().length, 0); await until(() => lastSaved(r, st.id).told === true, 'told is saved');
  assert.equal(r.m.news().length, 0);
}
// The chat turn started (markEndTold): done, no plain line later.
{
  const r = rig();
  const st = r.m.start(OBJ); await until(() => r.runs.length, 'run');
  r.runs[0].resolve({ status: 'failed', summary: 'The search broke.', steps: {}, files: [], tokens: { in: 1, out: 1 } });
  await until(() => r.delivered.length, 'delivered');
  r.m.markEndTold(st.id);
  r.clock += DELIVERY_RETRY_MS * 5;
  assert.equal(r.m.overdue(), 0); await until(() => lastSaved(r, st.id).told === true, 'told saved');
}
// A restart: a mission left running is stopped AND reported; a finished one never told is reported; a told one is not.
{
  const r = rig({ leftovers: [
    { id: 'm-aaaa', taskId: 't-a', status: 'running', objective: 'Build the dog brand site', endedAt: null, steps: { total: 4, done: 2 } },
    { id: 'm-bbbb', taskId: 't-b', status: 'done', objective: 'Sort my downloads folder', endedAt: T0 - 1000, told: false, outcome: { summary: 'Sorted 40 files.' } },
    { id: 'm-cccc', taskId: 't-c', status: 'done', objective: 'old one', endedAt: T0 - 1000, told: true },
    { id: 'm-dddd', taskId: 't-d', status: 'stopped', objective: 'older still', endedAt: T0 - 1000 },
  ] });
  const fixed = await r.m.recover();
  assert.deepEqual(fixed, ['m-aaaa']);
  const a = lastSaved(r, 'm-aaaa');
  assert.equal(a.status, 'stopped'); assert.match(a.stopReason, /Roamies closed/); assert.equal(a.told, false);
  const news = r.m.news();
  assert.equal(news.length, 2, news.map((n) => n.text).join('\n'));
  const na = news.find((n) => n.endOf === 'm-aaaa'), nb = news.find((n) => n.endOf === 'm-bbbb');
  assert.match(na.text, /Build the dog brand site/); assert.match(na.text, /stopped when Roamies closed/); assert.match(na.text, /did not finish/); assert.match(na.text, /2 of 4/);
  assert.match(nb.text, /Sort my downloads/); assert.match(nb.text, /finished/i);
  r.m.markTold([na.id, nb.id]);
  await until(() => lastSaved(r, 'm-aaaa').told === true && lastSaved(r, 'm-bbbb').told === true, 'told saved');
  assert.equal(r.m.news().length, 0);
}

// M5: a question nobody answered in time is reported as unanswered, never as the owner saying no.
{
  const timed = [];
  const ap = createMissionApprovals({ ask: () => new Promise(() => {}), timeoutMs: 20, onTimeout: (info) => timed.push(info) });
  ap.begin('m-1');
  const ok = await ap.decide('m-1', { question: 'Run `git push`? It publishes code.', always: true });
  assert.equal(ok, false);
  assert.equal(timed.length, 1); assert.equal(timed[0].missionId, 'm-1'); assert.match(timed[0].question, /git push/);
  assert.ok(ap.held('m-1').some((h) => h.cls === 'timeout' && /git push/.test(h.question)), 'kept for the final report');
  // an answer that arrives in time is not a timeout
  const ap2 = createMissionApprovals({ ask: async () => 'Allow', timeoutMs: 1000, onTimeout: (i) => timed.push(i) });
  ap2.begin('m-2'); assert.equal(await ap2.decide('m-2', { question: 'Run `git push`? x', always: true }), true); assert.equal(timed.length, 1);
  // so is a "no" or a stop of the mission
  const ap3 = createMissionApprovals({ ask: async () => "Don't allow", timeoutMs: 1000, onTimeout: (i) => timed.push(i) });
  ap3.begin('m-3'); assert.equal(await ap3.decide('m-3', { question: 'Run `git push`? x', always: true }), false); assert.equal(timed.length, 1);
}
console.log('mission delivery tests: passed');
