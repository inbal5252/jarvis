// Round 2, N3 and the nits: no phone context in re-armed timers, a timed-out turn closes the gate, a full queue is said, schedule_task needs the code, wiring.
import assert from 'node:assert/strict';
import fs from 'node:fs';
process.env.HOME = process.env.USERPROFILE = fs.mkdtempSync(process.env.TMPDIR ? process.env.TMPDIR + '/pg2-' : '/tmp/pg2-');
const { createPhoneGate } = await import('../phonegate.mjs');
const { askHash } = await import('../phone.mjs');
const { rig, mkPhone, newCtx, SKIP, wait } = await import('./phonegate2-rig.mjs');
// ---- N3: a timer armed from a phone turn does not carry the phone context
{
  const phone = mkPhone();
  const gate = createPhoneGate({ approve: (q, c) => phone.approve(q, c) });
  let probe;
  const arm = () => gate.detach(() => { probe = setTimeout(() => { seen.push({ susp: gate.suspicious(), origin: gate.origin(), skip: gate.skip(SKIP)() }); }, 5); });
  const seen = [];
  await gate.run(newCtx('remind me'), async () => { arm(); });
  await wait(30);
  assert.deepEqual(seen, [{ susp: false, origin: null, skip: true }], 'a timer armed from a phone turn runs as ordinary Mac work: skipAllow kept, origin null');
  // work that is not detached still sees the (closed) store but is not "suspicious" once the turn is over: origin is carried by the objects it created
  const seen2 = [];
  await gate.run(newCtx('x'), async () => { setTimeout(() => seen2.push(gate.suspicious()), 5); });
  await wait(30);
  assert.deepEqual(seen2, [false], 'after the turn ends nothing is suspicious by the raw store alone');
  // while the turn is open, suspicious stays on
  await gate.run(newCtx('y'), async () => { assert.equal(gate.suspicious(), true); });
}

// ---- wiring
{
  const sk = fs.readFileSync(new URL('../sidekick.mjs', import.meta.url), 'utf8');
  assert.match(sk, /phoneGate\.guard\(t, [^\n]*\)/);
  assert.match(sk, /t\.name === 'schedule_task'/, 'schedule_task needs the code from a phone turn');
  assert.match(sk, /phoneOK: \(/, 'agents ask the gate before answering or steering');
  assert.match(sk, /unattended: turnByApp \|\| \(phoneGate\.suspicious\(\) && !phone\)/, 'held on suspicious(), except in his own phone turn, where his Allow button is');
  assert.match(sk, /function scheduleJobs\(\) \{ phoneGate\.detach\(/, 'scheduleJobs re-arms outside the phone context');
  assert.match(sk, /function scheduleReminders\(\) \{ phoneGate\.detach\(/, 'scheduleReminders too');
}
console.log('phonegate4 tests: passed');

