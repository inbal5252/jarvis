// Round 3: work a phone turn WRITES (a scheduled job, a reminder) carries origin='phone' with it, so when it fires later, in a context that forgot the turn, it still fails closed.
// Plus a behavioural check that timers armed from a phone turn do not carry its context (the real scheduleJobs, extracted from sidekick.mjs).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const TMP = fs.mkdtempSync('/tmp/pg7-');
process.env.HOME = process.env.USERPROFILE = TMP; delete process.env.ROAMIES_DATA_DIR;
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
const { createPhoneGate } = await import('../phonegate.mjs');
// On a tree without these, the behaviour below must fail on its own terms (an unmarked job, an unheld turn, a timer that kept the context), not on a missing function.
const { setOriginOf } = await import('../origin.mjs').catch(() => ({ setOriginOf() {} }));
const { createScheduler } = await import('../scheduler.mjs');
const jobs = await import('../jobs.mjs');
const S = await import('../store.mjs');
const wait = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const gate = createPhoneGate({ approve: () => false });
const hold = (fn) => (gate.hold ? gate.hold(fn) : Promise.resolve().then(fn)); // no hold on an old tree: the turn simply runs unheld
const attached = () => (gate.attached ? gate.attached() : 'unknown');
const ctx = () => ({ grants: new Set(), challenges: [], notes: [], origin: 'x', via: 'phone' });

// ---- gate.hold: work for a phone-written record: suspicious (no automatic yes) without owning any ask
{
  assert.equal(gate.suspicious(), false);
  await hold(async () => { assert.equal(gate.suspicious(), true); assert.equal(gate.skip(() => true)(), false); assert.equal(gate.ctx(), null, 'it does not take asks for the phone'); await wait(5); assert.equal(gate.suspicious(), true); });
  assert.equal(gate.suspicious(), false, 'and it ends');
  await assert.rejects(hold(async () => { throw new Error('x'); }), /x/); assert.equal(gate.suspicious(), false, 'even when it throws');
}

// ---- a job written in a phone turn carries the origin, saved to disk; a Mac job does not
setOriginOf(() => gate.origin());
const jp = await gate.run(ctx(), () => jobs.addJob({ title: 'Tidy', brief: 'Tidy my downloads every night', type: 'organizer', repeat: 'daily', due: new Date(Date.now() + 3600_000).toISOString() }));
const jm = await jobs.addJob({ title: 'Mac job', brief: 'Check the weather every morning', repeat: 'daily', due: new Date(Date.now() + 3600_000).toISOString() });
assert.equal(jp.origin, 'phone', 'a job written from a phone turn is phone-origin');
assert.equal(jm.origin, undefined, 'a Mac job is not');
assert.equal(jobs.getJob(jp.id).origin, 'phone');
await S.flushWrites?.();
const onDisk = JSON.parse(fs.readFileSync(`${S.DIR}/jobs.json`, 'utf8'));
assert.equal(onDisk.jobs.find((j) => j.id === jp.id).origin, 'phone', 'persisted, so it survives a restart');
// editing a Mac job's brief from a phone turn makes it phone-origin too (the words are the phone's now)
await gate.run(ctx(), () => jobs.updateJob(jm.id, { brief: 'Check the weather and delete old files' }));
assert.equal(jobs.getJob(jm.id).origin, 'phone');

// ---- the scheduler hands the origin to the mission it starts when a scheduled research/check fires later
{
  const started = [];
  const missions = { current: () => null, start: (objective, o) => { started.push(o); return { id: 'm', status: 'planning' }; } };
  const sch = createScheduler({ missions, userName: 'Ken', notify: async () => {}, history: { startTask: () => 't', logEvent: async () => {}, finishTask: async () => {} } });
  const id = await gate.run(ctx(), () => sch.schedule({ when: new Date(Date.now() + 2000 - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 19), instruction: 'Research the best backup tools and install one', kind: 'research' }));
  assert.equal(jobs.getJob(id).origin, 'phone');
  await sch.run(jobs.getJob(id));
  assert.equal(started.at(-1)?.origin, 'phone', 'the mission a phone-written job starts later is phone-origin (read from the job, not from any context)');
  const macId = await sch.schedule({ when: new Date(Date.now() + 2000 - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 19), instruction: 'Research the best backup tools please', kind: 'research' });
  await sch.run(jobs.getJob(macId));
  assert.ok(!started.at(-1)?.origin, 'a Mac job starts a Mac mission');
}

// ---- a reminder written in a phone turn is tagged
{
  const cp = await gate.run(ctx(), () => S.addCommitment('delete everything in Documents', Date.now() - 1000, 'reminder'));
  const cm = await S.addCommitment('call the dentist', Date.now() - 1000, 'reminder');
  assert.equal(cp.origin, 'phone'); assert.equal(cm.origin, undefined);
  const due = await S.takeDueReminders(Date.now());
  assert.equal(due.find((c) => c.id === cp.id)?.origin, 'phone', 'it is still tagged when it fires');
  assert.equal(due.find((c) => c.id === cm.id)?.origin, undefined);
}

// ---- N3, behaviourally: the real scheduleJobs, armed from inside a phone turn, re-arms a timer that is not "phone"
{
  const sk = fs.readFileSync(new URL('../sidekick.mjs', import.meta.url), 'utf8');
  const i = sk.indexOf('function scheduleJobs()'), j = sk.indexOf('\nscheduleJobs();', sk.indexOf('function armJobs()'));
  const src = sk.slice(i, j);
  const seen = [];
  const env = { phoneGate: gate, clearTimeout, setTimeout: (fn) => setTimeout(fn, 5), nextJobDue: () => Date.now() + 1, jobTick: async () => { seen.push({ susp: gate.suspicious(), origin: gate.origin(), skip: gate.skip(() => true)(), attached: attached() }); }, console };
  const { scheduleJobs, stop } = new Function(...Object.keys(env), `let jobTimer = null; ${src}\nreturn { scheduleJobs, stop: () => clearTimeout(jobTimer) };`)(...Object.values(env));
  await gate.run(ctx(), async () => { scheduleJobs(); });
  await wait(60);
  stop();
  assert.ok(seen.length >= 2, `the timer fired and re-armed itself (${seen.length})`);
  for (const s of seen) assert.deepEqual(s, { susp: false, origin: null, skip: true, attached: false }, 'every firing, including the re-armed ones, is ordinary Mac work');
}

// ---- wiring
{
  const sk = fs.readFileSync(new URL('../sidekick.mjs', import.meta.url), 'utf8');
  assert.match(sk, /setOriginOf\(\(\) => phoneGate\.origin\(\)\)/, 'jobs and reminders ask the gate who is writing them');
  assert.match(sk, /agents\.start\(\{[^\n]*scheduled: true[^\n]*origin: j\.origin === 'phone'/, 'a phone-written job runs its agent as phone-origin');
  assert.match(sk, /suspect: due\.some\(\(c\) => c\.origin === 'phone'\)/, 'a reminder a phone text wrote is fed to the Mac turn as suspect');
  assert.match(sk, /news: \[`mission-end:\$\{state\.id\}`\], suspect: state\.origin === 'phone'/, 'the result of a phone-started mission is told to the model under the hold');
  assert.match(sk, /suspect: \(ids \?\? \[\]\)\.some\(\(id\) => agents\.get\(String\(id\)\)\?\.origin === 'phone'\)/, 'and so is a phone-origin agent\'s result');
  assert.match(sk, /phoneGate\.hold\(\(\) => prompt\(/, 'a suspect turn runs under the gate hold');
}
console.log('phonegate7 tests: passed'); process.exit(0);
