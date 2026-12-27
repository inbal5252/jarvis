// Scheduler (Task 9): voice-made one-time and recurring reminders, research and checks on top of jobs.mjs, with caps.
// Fake clock, fake missions, throwaway HOME. Run: npm test
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
process.env.TZ = 'Asia/Jerusalem';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'roamies-sched-test-'));
process.env.HOME = TMP; process.env.USERPROFILE = TMP; delete process.env.ROAMIES_DATA_DIR;
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
const { nextCron, parseCron, minCronGapMs } = await import('../cron.mjs');
const { createScheduler, SCHED } = await import('../scheduler.mjs');
const { createMissionApprovals } = await import('../approvals.mjs');
const { createMissions } = await import('../mission.mjs');
const S = await import('../store.mjs');
assert.ok(S.DIR.startsWith(TMP));

const at = (y, mo, d, h = 9, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const iso = (ms) => new Date(ms).toISOString();
const clock = { t: at(2026, 12, 15, 8, 0) };
let seq = 0;

// ---- cron: 5 fields, local time
assert.equal(nextCron('30 8 * * *', at(2026, 12, 15, 8, 0)), at(2026, 12, 15, 8, 30));
assert.equal(nextCron('30 8 * * *', at(2026, 12, 15, 8, 30)), at(2026, 12, 16, 8, 30), 'strictly after');
assert.equal(nextCron('*/20 * * * *', at(2026, 12, 15, 8, 5)), at(2026, 12, 15, 8, 20));
assert.equal(nextCron('0 9 * * 1-5', at(2026, 12, 18, 10, 0)), at(2026, 12, 21, 9, 0), 'Friday 10:00 -> Monday 9:00');
assert.equal(nextCron('0 9 1 * *', at(2026, 12, 15)), at(2027, 1, 1, 9, 0));
assert.equal(nextCron('0 9 * * 0', at(2026, 12, 15)), at(2026, 12, 20, 9, 0), 'Sunday');
assert.equal(nextCron('0 9 * * 7', at(2026, 12, 15)), at(2026, 12, 20, 9, 0), '7 is Sunday too');
assert.equal(nextCron('0 8 15,20 * 1', at(2026, 12, 14, 12)), at(2026, 12, 15, 8, 0), 'day-of-month OR day-of-week when both are set');
for (const bad of ['', '* * * *', '* * * * * *', '60 * * * *', '* 24 * * *', '* * 0 * *', '* * * 13 *', '*/0 * * * *', 'a b c d e', '5-1 * * * *', null]) assert.throws(() => parseCron(bad), /cron/i, `bad cron ${bad}`);
assert.equal(minCronGapMs('*/10 * * * *', clock.t), 10 * 60_000);
assert.ok(minCronGapMs('0 9 * * *', clock.t) >= 24 * 3600_000 - 3600_000);
assert.ok(minCronGapMs('0,10 9 * * *', clock.t) <= 10 * 60_000, 'a burst inside an hour is seen');

// ---- DST (Asia/Jerusalem: clocks go forward Fri 2026-03-27 02:00, back Sun 2026-10-25 02:00)
assert.equal(nextCron('30 8 * * *', at(2026, 3, 26, 9)), at(2026, 3, 27, 8, 30));
assert.equal(new Date(nextCron('30 8 * * *', at(2026, 3, 27, 9))).getHours(), 8, 'still 08:30 local after the change');
assert.equal(nextCron('30 2 * * *', at(2026, 3, 26, 3)), at(2026, 3, 28, 2, 30), '02:30 does not exist on 27 March: that day is skipped, never fired twice or looped');
{
  const a = nextCron('30 1 * * *', at(2026, 10, 24, 12)), b = nextCron('30 1 * * *', a);
  assert.equal(new Date(a).getDate(), 25);
  assert.equal(new Date(b).getDate(), 26, '01:30 on the day the clocks go back is one run, not two');
}
assert.equal(nextCron('0 * * * *', at(2026, 3, 27, 1, 0)), at(2026, 3, 27, 3, 0), 'hourly steps over the missing hour');

// ---- the rig
async function rig(opts = {}) {
  const id = ++seq; clock.t = at(2026, 12, 15, 8, 0);
  await S.flushWrites();
  for (const f of fs.existsSync(S.DIR) ? fs.readdirSync(S.DIR) : []) if (/^jobs\.json/.test(f)) fs.rmSync(path.join(S.DIR, f), { force: true });
  const r = { notes: [], started: [], hist: { started: [], events: [], finished: [] }, mode: opts.mode ?? 'ok', current: null };
  return import(`../jobs.mjs?r${id}`).then((jobs) => {
    r.jobs = jobs;
    r.missions = {
      current: () => r.current,
      start: (objective, o) => {
        if (r.refuse) return { refused: r.refuse };
        r.started.push({ objective, ...o });
        r.current = { id: `m-${r.started.length}` };
        return r.current;
      },
    };
    r.end = (state = {}) => { const o = r.started.at(-1); r.current = null; o.onEnd({ id: 'm', status: 'done', outcome: { summary: 'All good.' }, held: [], tokens: { in: 1, out: 1 }, ...state }); };
    r.s = createScheduler({
      jobs, missions: r.missions, userName: 'Inbal', now: () => clock.t,
      notify: async (text, meta) => { if (r.notifyThrows) throw new Error('no voice'); r.notes.push({ text, ...meta }); },
      history: {
        startTask: (a) => { r.hist.started.push(a); return `t-${r.hist.started.length}`; },
        logEvent: async (id2, e) => { r.hist.events.push([id2, e]); },
        finishTask: async (id2, f) => { r.hist.finished.push([id2, f]); },
      },
      dayFile: path.join(TMP, `sched-day-${id}.json`),
    });
    return r;
  });
}
const tickAt = async (r, t) => { clock.t = t; await r.s.tick(); await S.flushWrites?.(); };

// ---- validation: the model passes ISO or cron, never free text
{
  const r = await rig();
  await assert.rejects(async () => r.s.schedule({ when: 'tomorrow at nine', instruction: 'Drink water', kind: 'reminder' }), /ISO/);
  await assert.rejects(async () => r.s.schedule({ when: iso(clock.t - 3600_000), instruction: 'Drink water', kind: 'reminder' }), /already|past/i);
  await assert.rejects(async () => r.s.schedule({ instruction: 'Drink water', kind: 'reminder' }), /when|cron/i);
  await assert.rejects(async () => r.s.schedule({ when: iso(clock.t + 3600_000), cron: '0 9 * * *', instruction: 'Drink water', kind: 'reminder' }), /one of/i);
  await assert.rejects(async () => r.s.schedule({ when: iso(clock.t + 3600_000), instruction: '', kind: 'reminder' }), /instruction/i);
  await assert.rejects(async () => r.s.schedule({ when: iso(clock.t + 3600_000), instruction: 'x y z', kind: 'poem' }), /kind/i);
  await assert.rejects(async () => r.s.schedule({ cron: '*/10 * * * *', instruction: 'Poll the status page', kind: 'check' }), /15 minutes/);
  await assert.rejects(async () => r.s.schedule({ when: iso(clock.t + 3600_000), every: 'every 10 minutes', instruction: 'Poll the status page', kind: 'check' }), /15 minutes/);
  await assert.rejects(async () => r.s.schedule({ cron: 'nope', instruction: 'Poll the status page', kind: 'check' }), /cron/i);
  assert.equal(r.s.list().length, 0, 'nothing was saved by a rejected request');
  const ok = await r.s.schedule({ when: iso(clock.t + 3600_000), every: 'every 15 minutes', instruction: 'Poll the status page', kind: 'check' });
  assert.match(ok, /^j/);
  const c = await r.s.schedule({ cron: '0 9 * * 1-5', instruction: 'Weekday news', kind: 'research', workspaceId: 'work' });
  const row = r.s.list().find((j) => j.id === c);
  assert.equal(row.kind, 'research'); assert.equal(row.workspaceId, 'work'); assert.equal(row.due, at(2026, 12, 15, 9, 0), 'Tuesday 15 Dec 08:00 -> today 09:00');
}

// ---- one-time fires once; a reminder spawns nothing
{
  const r = await rig();
  const id = await r.s.schedule({ when: iso(at(2026, 12, 15, 9, 0)), instruction: 'Call the dentist', kind: 'reminder' });
  await tickAt(r, at(2026, 12, 15, 8, 59));
  assert.equal(r.notes.length, 0, 'not yet');
  await tickAt(r, at(2026, 12, 15, 9, 0));
  assert.equal(r.notes.length, 1);
  assert.match(r.notes[0].text, /Call the dentist/);
  assert.doesNotMatch(r.notes[0].text, /late/i, 'on time: no late note');
  await tickAt(r, at(2026, 12, 15, 9, 1));
  await tickAt(r, at(2026, 12, 16, 9, 0));
  assert.equal(r.notes.length, 1, 'fires once');
  assert.equal(r.started.length, 0, 'a reminder never starts a mission or agent');
  assert.equal(r.hist.started.length, 1, 'the run is in task history');
  assert.equal(r.hist.started[0].source, 'scheduled');
  assert.equal(r.hist.finished[0][1].status, 'done');
  assert.ok(r.s.list().some((j) => j.id === id), 'the finished one-off stays listed, with no next run');
  assert.equal(r.s.list().find((j) => j.id === id).due, null);
}

// ---- recurring across a restart (fresh module state reading the same file)
{
  const r = await rig();
  const id = await r.s.schedule({ when: iso(at(2026, 12, 17, 9, 0)), every: 'daily', instruction: 'Stretch', kind: 'reminder' });
  await tickAt(r, at(2026, 12, 17, 9, 0));
  assert.equal(r.notes.length, 1);
  await S.flushWrites?.();
  const again = await (async () => { // "restart": a new jobs module reads jobs.json afresh; the file is shared by the process
    const jobs = await import(`../jobs.mjs?restart${++seq}`);
    const notes = [];
    const s = createScheduler({ jobs, missions: r.missions, userName: 'Inbal', now: () => clock.t, notify: async (text) => { notes.push(text); }, history: { startTask: () => 't-x', logEvent: async () => {}, finishTask: async () => {} }, dayFile: path.join(TMP, 'sched-day-restart.json') });
    return { s, notes };
  })();
  assert.equal(again.s.list().find((j) => j.id === id).due, at(2026, 12, 18, 9, 0), 'the next time survived the restart');
  clock.t = at(2026, 12, 18, 8, 59); await again.s.tick(); assert.equal(again.notes.length, 0);
  clock.t = at(2026, 12, 18, 9, 0); await again.s.tick(); assert.equal(again.notes.length, 1);
  assert.equal(again.s.list().find((j) => j.id === id).due, at(2026, 12, 19, 9, 0));
}

// ---- missed jobs: once, said to be late
{
  const r = await rig();
  await r.s.schedule({ when: iso(at(2026, 12, 20, 9, 0)), instruction: 'Pay the rent', kind: 'reminder' });
  const rec = await r.s.schedule({ when: iso(at(2026, 12, 20, 7, 0)), every: 'daily', instruction: 'Morning stretch', kind: 'reminder' });
  await tickAt(r, at(2026, 12, 20, 15, 0)); // the Mac slept
  assert.equal(r.notes.length, 2);
  assert.ok(r.notes.every((n) => /late/i.test(n.text) && n.late === true), 'both say they were late');
  const before = r.notes.length;
  await tickAt(r, at(2026, 12, 20, 15, 1));
  assert.equal(r.notes.length, before, 'no repeat');
  // asleep for 6 days: one run for the recurring job, not six
  clock.t = at(2026, 12, 21, 7, 0);
  const n0 = r.notes.length;
  await tickAt(r, at(2026, 12, 27, 12, 0));
  assert.equal(r.notes.length - n0, 1, 'many missed occurrences collapse to one');
  assert.match(r.notes.at(-1).text, /late/i);
  assert.equal(r.s.list().find((j) => j.id === rec).due, at(2026, 12, 28, 7, 0));
}

// ---- research and check start through the mission path, unattended, one at a time
{
  const r = await rig();
  const a = await r.s.schedule({ when: iso(at(2026, 12, 15, 9, 0)), instruction: 'Research the best standing desks and write a short comparison', kind: 'research', workspaceId: 'work' });
  const b = await r.s.schedule({ when: iso(at(2026, 12, 15, 9, 0)), instruction: 'Check that the project builds and list failures', kind: 'check' });
  await tickAt(r, at(2026, 12, 15, 9, 0));
  assert.equal(r.started.length, 1, 'only one research/check at a time');
  assert.equal(r.started[0].unattended, true, 'nobody is there to answer approvals');
  assert.equal(r.started[0].workspaceId, 'work');
  assert.match(r.started[0].objective, /standing desks/);
  assert.ok(r.s.list().find((j) => j.id === b).due > clock.t, 'the second one is put back a little, not dropped');
  await tickAt(r, at(2026, 12, 15, 9, 6));
  assert.equal(r.started.length, 1, 'still busy');
  r.end({ status: 'done' });
  await r.s.idle();
  assert.ok(r.notes.some((n) => /standing desks|finished|done/i.test(n.text)), 'the result is told');
  await tickAt(r, at(2026, 12, 15, 9, 12));
  assert.equal(r.started.length, 2, 'the second runs once the first is over');
  assert.match(r.started[1].objective, /project builds/);
  r.end({ status: 'done' });
  await tickAt(r, at(2026, 12, 15, 9, 30));
  assert.equal(r.started.length, 2, 'both were one-offs');
  assert.ok(r.hist.finished.length >= 2 && r.hist.finished.every(([, f]) => ['done', 'failed', 'stopped'].includes(f.status)));
  // the missions module also being busy (a mission Inbal started herself) holds a job off
  const c = await r.s.schedule({ when: iso(at(2026, 12, 15, 10, 0)), instruction: 'Research quiet keyboards for the office', kind: 'research' });
  r.current = { id: 'm-user' };
  await tickAt(r, at(2026, 12, 15, 10, 0));
  assert.equal(r.started.length, 2, 'not while another mission runs');
  r.current = null;
  await tickAt(r, at(2026, 12, 15, 10, 6));
  assert.equal(r.started.length, 3);
  assert.ok(c);
  r.end({ status: 'done' });
}

// ---- a held approval is reported, never granted
{
  const r = await rig();
  await r.s.schedule({ when: iso(at(2026, 12, 15, 9, 0)), instruction: 'Research gifts and order the best one', kind: 'research' });
  await tickAt(r, at(2026, 12, 15, 9, 0));
  r.end({ status: 'partial', outcome: { summary: 'Found gifts; stopped before ordering.' }, held: [{ cls: 'payment', question: 'Click "Buy now"' }] });
  await r.s.idle();
  const said = r.notes.at(-1).text;
  assert.match(said, /payment/i);
  assert.match(said, /held|waiting|did not|didn't/i);
  assert.match(said, /Inbal/);
}

// ---- real approvals: an unattended run never asks, never grants, and keeps what it held
{
  let asked = 0;
  const ap = createMissionApprovals({ ask: async () => { asked++; return true; } });
  ap.begin('m-u', { unattended: true });
  assert.equal(await ap.decide('m-u', { question: 'Click "Buy now"' }), false, 'payment is held');
  assert.equal(await ap.decide('m-u', { question: 'Run `rm -rf ~/Documents/old`?' }), false, 'delete is held');
  assert.equal(await ap.decide('m-u', { question: 'Click "Send message"' }), false, 'message is held');
  assert.equal(asked, 0, 'with nobody there, no question is even asked (a stray yes could not approve it)');
  assert.deepEqual(ap.held('m-u').map((h) => h.cls).sort(), ['delete', 'message', 'payment']);
  assert.deepEqual(ap.granted('m-u'), []);
  assert.equal(await ap.decide('m-u', { question: 'Click "Buy now"' }), false, 'still held the second time');
  assert.equal(ap.held('m-u').filter((h) => h.cls === 'payment').length, 1, 'held list has no duplicates');
  ap.begin('m-a'); // an attended mission is unchanged
  assert.equal(await ap.decide('m-a', { question: 'Click "Buy now"' }), true);
  assert.equal(asked, 1);
}
{ // and through the real missions module: start(..., {unattended, onEnd}) begins unattended approvals and hands the held list to onEnd instead of the global delivery
  const begun = [], ended = [], delivered = [], got = [];
  let finish;
  const m = createMissions({
    orchestrator: { run: () => new Promise((res) => { finish = res; }) },
    approvals: { begin: (id, o) => begun.push([id, o]), end: (id) => ended.push(id), granted: () => [], held: () => [{ cls: 'payment', question: 'x' }] },
    startTask: () => 't-1', logEvent: async () => {}, finishTask: async () => {},
    store: { read: () => null, write: () => {} }, saveMission: async () => {}, loadMissions: async () => [],
    deliver: (s) => delivered.push(s), setTimer: () => 0, clearTimer: () => {}, delay: () => 0, clearDelay: () => {},
  });
  const st = m.start('Research gifts and order the best one', { unattended: true, onEnd: (s) => got.push(s) });
  assert.equal(begun[0][1].unattended, true);
  finish({ status: 'partial', summary: 's', steps: {}, files: [], tokens: { in: 1, out: 1 } });
  for (let i = 0; i < 50 && !got.length; i++) await new Promise((x) => setImmediate(x));
  assert.equal(got.length, 1);
  assert.deepEqual(got[0].held, [{ cls: 'payment', question: 'x' }]);
  assert.equal(got[0].id, st.id);
  assert.equal(delivered.length, 0, 'the scheduler tells it itself, once');
}

// ---- caps: runs per day, token budget, 50 jobs
{
  const r = await rig();
  for (let i = 0; i < SCHED.runsPerDay + 2; i++) await r.s.schedule({ when: iso(at(2026, 12, 15, 11, i)), instruction: `Reminder number ${i}`, kind: 'reminder' });
  await tickAt(r, at(2026, 12, 15, 12, 0));
  assert.equal(r.notes.filter((n) => /^Inbal, a reminder/.test(n.text)).length, SCHED.runsPerDay, 'ten runs a day, no more');
  const told = r.notes.filter((n) => /daily limit|today's limit|limit/i.test(n.text));
  assert.equal(told.length, 1, 'the limit is said once, honestly');
  assert.equal(r.s.list().filter((j) => j.due != null).length, 2, 'the two that did not fit wait for tomorrow');
  await tickAt(r, at(2026, 12, 15, 23, 0));
  assert.equal(r.notes.filter((n) => /^Inbal, a reminder/.test(n.text)).length, SCHED.runsPerDay, 'still not today');
  await tickAt(r, at(2026, 12, 16, 9, 0));
  assert.equal(r.notes.filter((n) => /^Inbal, a reminder/.test(n.text)).length, SCHED.runsPerDay + 2, 'tomorrow they run');
  assert.ok(r.notes.filter((n) => /^Inbal, a reminder.*Reminder number (10|11)/.test(n.text)).every((n) => n.late !== undefined));
}
{
  const r = await rig();
  r.refuse = "Today's mission budget is used up. Try again tomorrow.";
  const id = await r.s.schedule({ when: iso(at(2026, 12, 15, 9, 0)), every: 'daily', instruction: 'Research daily AI news', kind: 'research' });
  await tickAt(r, at(2026, 12, 15, 9, 0));
  assert.equal(r.started.length, 0);
  assert.match(r.notes.at(-1).text, /budget/i, 'honest about why it did not run');
  const j = r.s.list().find((x) => x.id === id);
  assert.equal(j.paused, false, 'a used-up budget is not a failure of the job');
  assert.equal(j.fails ?? 0, 0);
  assert.ok(r.hist.finished.some(([, f]) => f.status === 'stopped'));
  r.refuse = null;
  await tickAt(r, at(2026, 12, 16, 9, 0));
  assert.equal(r.started.length, 1, 'tomorrow it runs');
  r.end({ status: 'done' });
}
{
  const r = await rig();
  for (let i = 0; i < SCHED.maxJobs; i++) await r.s.schedule({ when: iso(at(2027, 1, 1 + (i % 20), 9, i % 60)), instruction: `Job ${i} of many`, kind: 'reminder' });
  await assert.rejects(r.s.schedule({ when: iso(at(2027, 2, 1)), instruction: 'One too many', kind: 'reminder' }), /50/);
  assert.equal(SCHED.maxJobs, 50); assert.equal(SCHED.runsPerDay, 10); assert.equal(SCHED.minIntervalMs, 15 * 60_000);
}

// ---- three failures in a row pause the job, and Inbal is told
{
  const r = await rig();
  const id = await r.s.schedule({ when: iso(at(2026, 12, 15, 9, 0)), every: 'daily', instruction: 'Check the site is up and report', kind: 'check' });
  for (let d = 0; d < 3; d++) {
    await tickAt(r, at(2026, 12, 15 + d, 9, 0));
    assert.equal(r.started.length, d + 1);
    r.end({ status: 'failed', stopReason: 'The site could not be reached.', outcome: { summary: 'The site could not be reached.' } });
    await r.s.idle();
  }
  const j = r.s.list().find((x) => x.id === id);
  assert.equal(j.paused, true, 'paused after the third');
  assert.match(r.notes.at(-1).text, /paused/i);
  assert.match(r.notes.at(-1).text, /three|3/);
  assert.match(r.notes.at(-1).text, /could not be reached/);
  await tickAt(r, at(2026, 12, 18, 9, 0));
  assert.equal(r.started.length, 3, 'a paused job does not run');
  await r.s.resume(id);
  assert.equal(r.s.list().find((x) => x.id === id).paused, false);
}
{ // a success in between resets the count
  const r = await rig();
  const id = await r.s.schedule({ when: iso(at(2026, 12, 15, 9, 0)), every: 'daily', instruction: 'Check the site is up and report', kind: 'check' });
  const results = ['failed', 'failed', 'done', 'failed', 'failed'];
  for (let d = 0; d < results.length; d++) {
    await tickAt(r, at(2026, 12, 15 + d, 9, 0));
    r.end({ status: results[d], outcome: { summary: 'x' } });
    await r.s.idle();
  }
  assert.equal(r.s.list().find((x) => x.id === id).paused, false);
}
{ // a reminder that cannot be spoken counts too, and is not lost silently
  const r = await rig();
  r.notifyThrows = true;
  const id = await r.s.schedule({ when: iso(at(2026, 12, 15, 9, 0)), every: 'every 15 minutes', instruction: 'Sip water', kind: 'reminder' });
  await tickAt(r, at(2026, 12, 15, 9, 0));
  await tickAt(r, at(2026, 12, 15, 9, 15));
  await tickAt(r, at(2026, 12, 15, 9, 30));
  const j = r.s.list().find((x) => x.id === id);
  assert.equal(j.paused, true);
  assert.match(j.lastError, /no voice/);
}

// ---- pause, resume, cancel
{
  const r = await rig();
  const a = await r.s.schedule({ when: iso(at(2026, 12, 16, 9, 0)), instruction: 'Take out the trash', kind: 'reminder' });
  const b = await r.s.schedule({ when: iso(at(2026, 12, 16, 9, 0)), every: 'daily', instruction: 'Water the plants', kind: 'reminder' });
  await r.s.pause(b);
  await tickAt(r, at(2026, 12, 16, 9, 0));
  assert.deepEqual(r.notes.map((n) => /trash/.test(n.text)), [true], 'the paused one stays quiet');
  await r.s.cancel(b);
  assert.ok(!r.s.list().some((j) => j.id === b), 'a paused job can be cancelled');
  const c = await r.s.schedule({ when: iso(at(2026, 12, 17, 9, 0)), instruction: 'Call mum', kind: 'reminder' });
  await r.s.cancel(c);
  await tickAt(r, at(2026, 12, 17, 9, 0));
  assert.equal(r.notes.length, 1, 'a cancelled pending job never fires');
  await assert.rejects(r.s.cancel('jnope'), /No scheduled/);
  // One that is running right now stops with it; another one's run does not.
  const d = await r.s.schedule({ when: iso(at(2026, 12, 18, 9, 0)), every: 'daily', instruction: 'Find new studio microphones', kind: 'research' }); await tickAt(r, at(2026, 12, 18, 9, 0));
  assert.equal(r.started.length, 1); let stopped = 0; r.missions.stop = () => { stopped++; return true; };
  assert.equal(r.s.stopRun('jother'), false); await r.s.cancel(d); assert.equal(stopped, 1); assert.ok(!r.s.list().some((j) => j.id === d));
  assert.ok(a);
}

// ---- the voice tools
{
  const { createTools } = await import('../tools.mjs');
  const r = await rig();
  const noop = () => {};
  const { tools } = createTools({ allowActions: false, ui: noop, ask: async () => { throw new Error('cancel and schedule need no approval'); }, openUrl: noop, onCommitments: noop, showList: noop, fmtWhen: (ms) => new Date(ms).toISOString(), commitmentsText: () => '', userName: 'Inbal', scheduler: r.s });
  const t = Object.fromEntries(tools.map((x) => [x.name, x]));
  for (const n of ['schedule_task', 'list_scheduled', 'cancel_scheduled']) assert.ok(t[n], n);
  assert.ok(!createTools({ allowActions: false, ui: noop, ask: async () => false, openUrl: noop, onCommitments: noop, showList: noop, fmtWhen: String, commitmentsText: () => '', userName: 'Inbal' }).tools.some((x) => x.name === 'schedule_task'), 'no scheduler, no tools');
  const said = await t.schedule_task.execute({ kind: 'research', instruction: 'Summarise AI news', cron: '0 8 * * 1-5' });
  assert.match(said, /AI news/); assert.match(said, /Inbal/); assert.equal(said.split(/[.!?](\s|$)/).filter((x) => x && x.trim()).length <= 3, true, 'stated back briefly');
  assert.match(await t.list_scheduled.execute({}), /AI news/);
  const id = r.s.list()[0].id;
  assert.match(await t.cancel_scheduled.execute({ id }), /Cancelled/);
  assert.equal(r.s.list().length, 0);
  await assert.rejects(t.schedule_task.execute({ kind: 'check', instruction: 'Poll the status page', cron: '*/5 * * * *' }), /15 minutes/);
}

console.log('scheduler ok');
