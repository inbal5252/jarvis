// Round 2 nits: a timed-out turn closes the gate, a full waiting queue is said, an email handle matches whatever its case.
import assert from 'node:assert/strict';
import fs from 'node:fs';
process.env.HOME = process.env.USERPROFILE = fs.mkdtempSync(process.env.TMPDIR ? process.env.TMPDIR + '/pg2-' : '/tmp/pg2-');
const { createPhoneGate } = await import('../phonegate.mjs');
const { askHash } = await import('../phone.mjs');
const { rig, mkPhone, newCtx, SKIP, wait } = await import('./phonegate2-rig.mjs');
// ---- the timeout closes the gate
{
  const phone = mkPhone();
  const gate = createPhoneGate({ approve: (q, c) => phone.approve(q, c) });
  const ctx = newCtx('slow');
  let release; const hold = new Promise((r) => { release = r; });
  const turn = gate.run(ctx, async () => { await hold; return gate.ctx(); });
  ctx.closed = true; // what the 15-minute timeout does
  assert.equal(await Promise.race([Promise.resolve('pending'), turn]), 'pending');
  release();
  assert.equal(await turn, null, 'after the timeout the turn no longer owns asks');
  const late = newCtx('late'); late.closed = true;
  assert.equal(phone.approve({ question: 'Run `ls`?' }, late), false, 'a closed turn cannot even raise a challenge');
  assert.equal(late.challenges.length, 0);
}

// ---- nits: a full waiting queue is said, not silent
{
  const phone = mkPhone();
  const ctx = newCtx('many');
  for (const q of ['Delete a.txt?', 'Delete b.txt?', 'Delete c.txt?', 'Delete d.txt?']) phone.approve({ question: q }, ctx);
  assert.equal(ctx.challenges.length, 3);
  assert.ok(ctx.notes.some((n) => /waiting|too many|three/i.test(n)), 'the phone is told the queue is full');
}

{
  const sk = fs.readFileSync(new URL('../sidekick.mjs', import.meta.url), 'utf8');
  assert.match(sk, /ctx\.closed = true/, 'the 15-minute timeout closes the gate');
  assert.match(sk, /try \{ say\(`Pairing code:[^\n]*catch \{ phone\.cancelPairing\(\)/, 'if the code cannot be shown the pairing is cancelled and he is told');
  const ph = fs.readFileSync(new URL('../phone.mjs', import.meta.url), 'utf8');
  assert.match(ph, /lower\(h\.id\)/, 'an email handle matches whatever its case');
}
console.log('phonegate5 tests: passed');
