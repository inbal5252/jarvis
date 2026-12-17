// Round 2, N1: answer_agent with allow:true inside a phone turn is a code challenge, never a plain yes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
process.env.HOME = process.env.USERPROFILE = fs.mkdtempSync(process.env.TMPDIR ? process.env.TMPDIR + '/pg2-' : '/tmp/pg2-');
const { createPhoneGate } = await import('../phonegate.mjs');
const { askHash } = await import('../phone.mjs');
const { rig, mkPhone, newCtx, SKIP, wait } = await import('./phonegate2-rig.mjs');
// ---- N1: answer_agent with allow:true inside a phone turn is a code challenge, never a yes
{
  const { gate, mgr, children, tool } = rig();
  const a = await mgr.start({ type: 'maker', title: 'Cleaner', brief: 'Tidy it.' }); // a Mac agent that will wait
  const child = children[0];
  child.emit('message', { t: 'ask', id: 7, question: 'Run `rm -r Downloads/old`?', always: true });
  await wait();
  assert.equal(mgr.get(a.id).state, 'waiting');
  const ctx = newCtx('allow it');
  const r = await gate.run(ctx, async () => { try { return await tool('answer_agent').execute({ id: a.id, allow: true }); } catch (e) { return `ERR ${e.message}`; } });
  assert.match(String(r), /code/i, 'refused with a pointer to the code');
  assert.ok(!child.sent.some((m) => m.t === 'reply' && m.value === true), 'the child got NO reply value:true without a code');
  assert.equal(ctx.challenges.length, 1); assert.match(ctx.challenges[0].display, /rm -r Downloads\/old/, 'the phone is shown the agent\'s whole question');
  assert.equal(mgr.get(a.id).state, 'waiting', 'still waiting');
  // "no" is always fine
  const no = await gate.run(newCtx('no'), () => tool('answer_agent').execute({ id: a.id, allow: false }));
  assert.match(no, /no/i); assert.deepEqual(child.sent.at(-1), { t: 'reply', id: 7, value: false });
}
{ // with the code (the replay carries exactly that grant) the same answer goes through, once; a changed question does not
  const { gate, mgr, children, tool, asked } = rig();
  const a = await mgr.start({ type: 'maker', title: 'Cleaner', brief: 'Tidy it.' });
  const child = children[0];
  child.emit('message', { t: 'ask', id: 7, question: 'Run `rm -r Downloads/old`?', always: true });
  await wait();
  await gate.run(newCtx('allow it'), async () => { try { await tool('answer_agent').execute({ id: a.id, allow: true }); } catch {} });
  const replay = newCtx('allow it'); replay.grants = new Set([askHash(asked.at(-1))]);
  const ok = await gate.run(replay, () => tool('answer_agent').execute({ id: a.id, allow: true }));
  assert.match(ok, /Allowed/); assert.deepEqual(child.sent.at(-1), { t: 'reply', id: 7, value: true });
  assert.equal(replay.grants.size, 0, 'the grant is used up');
  // a different question waiting now: the old grant does not cover it
  children[0].emit('message', { t: 'ask', id: 8, question: 'Run `rm -r Documents`?', always: true });
  await wait();
  const stale = newCtx('allow it'); stale.grants = new Set([askHash(asked.at(-1))]);
  const r2 = await gate.run(stale, async () => { try { return await tool('answer_agent').execute({ id: a.id, allow: true }); } catch (e) { return `ERR ${e.message}`; } });
  assert.match(String(r2), /code/i);
  assert.ok(!child.sent.some((m) => m.id === 8 && m.value === true), 'the old code never approves a different ask');
}
{ // a phone-STARTED agent waiting on a classless ask: allow from the phone also needs the code
  const { gate, mgr, children, tool } = rig();
  const a = await gate.run(newCtx('start'), () => mgr.start({ type: 'maker', title: 'From phone', brief: 'Do it.' }));
  children[0].emit('message', { t: 'ask', id: 3, question: 'Run `ls`?' });
  await wait();
  await gate.run(newCtx('allow'), async () => { try { await tool('answer_agent').execute({ id: a.id, allow: true }); } catch {} });
  assert.ok(!children[0].sent.some((m) => m.t === 'reply' && m.value === true));
}
{ // control: the Mac (no phone turn) can still say yes
  const { mgr, children, tool } = rig();
  const a = await mgr.start({ type: 'maker', title: 'Mac', brief: 'x', });
  children[0].emit('message', { t: 'ask', id: 5, question: 'Run `rm x`?', always: true });
  await wait();
  await tool('answer_agent').execute({ id: a.id, allow: true });
  assert.deepEqual(children[0].sent.at(-1), { t: 'reply', id: 5, value: true });
}

console.log('phonegate2 tests: passed');

