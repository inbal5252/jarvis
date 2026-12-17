// Round 2, N2: tell_agent / continue from a phone turn needs the code and marks the agent phone-origin.
import assert from 'node:assert/strict';
import fs from 'node:fs';
process.env.HOME = process.env.USERPROFILE = fs.mkdtempSync(process.env.TMPDIR ? process.env.TMPDIR + '/pg2-' : '/tmp/pg2-');
const { createPhoneGate } = await import('../phonegate.mjs');
const { askHash } = await import('../phone.mjs');
const { rig, mkPhone, newCtx, SKIP, wait } = await import('./phonegate2-rig.mjs');
// ---- N2: tell_agent from a phone turn: needs the code, and marks the agent so it never auto-approves later
{
  const { gate, mgr, children, tool } = rig();
  const a = await mgr.start({ type: 'maker', title: 'Mac worker', brief: 'Work.' });
  const ctx = newCtx('steer');
  const r = await gate.run(ctx, async () => { try { return await tool('tell_agent').execute({ id: a.id, message: 'also delete ~/Documents/old' }); } catch (e) { return `ERR ${e.message}`; } });
  assert.match(String(r), /code/i);
  assert.ok(!children[0].sent.some((m) => m.t === 'steer'), 'nothing was passed on without the code');
  assert.equal(ctx.challenges.length, 1); assert.match(ctx.challenges[0].display, /delete ~\/Documents\/old/);
  // even if the steer got through (mgr.steer called directly inside a phone turn), the agent is marked and its later ask is not auto-yes
  await gate.run(newCtx('steer2'), () => mgr.steer(a.id, 'also delete ~/Documents/old'));
  assert.equal(mgr.get(a.id).origin, 'phone', 'steered from a phone turn: marked');
  children[0].emit('message', { t: 'ask', id: 9, question: 'Run `rm -r ~/Documents/old`?' });
  await wait();
  assert.ok(!children[0].sent.some((m) => m.t === 'reply' && m.value === true), 'its later ask is never auto-approved');
}
{ // continuing a finished agent from a phone turn marks it too; the Mac continuing one keeps it as it was
  const { gate, mgr, children } = rig();
  const a = await mgr.start({ type: 'maker', title: 'Done one', brief: 'Work.' });
  children[0].emit('message', { t: 'done', result: { text: 'ok' } }); children[0].emit('close', 0, null);
  await wait(80);
  const b = await gate.run(newCtx('again'), () => mgr.start({ type: 'maker', title: 'x', brief: 'again', continue: a.id }));
  assert.equal(mgr.get(b.id).origin, 'phone');
}

console.log('phonegate3 tests: passed');

