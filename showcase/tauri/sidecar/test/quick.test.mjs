// He never waits on a model that is at its limit (23 December: 22 seconds of "I am still working on it", then nothing).
import assert from 'node:assert/strict'; import test from 'node:test'; import { firstAnswer, noWaiting } from '../quick.mjs'; import { limitFrom } from '../limits.mjs'; import { buildHey } from '../hey.mjs'; import { KINDS } from '../healthkinds.mjs'; import { buildShortcut } from '../healthlink.mjs'; import fs from 'node:fs';
const zz = (ms, v) => new Promise((r) => setTimeout(r, ms, v)), all = async (g) => { const out = []; for await (const e of g) out.push(e); return out; };
test('the first "try again later" ends the call, and says which model is full', async () => {
  async function* full() { yield { type: 'turn_start' }; yield { type: 'retry', reason: 'rate_limit', attempt: 1 }; await zz(5000); yield { type: 'text_delta', text: 'late' }; }
  let stopped = 0; const e = await all(noWaiting(full(), { model: 'gemini-3.8-flash', stop: () => { stopped++; } })).catch((x) => x); assert.equal(stopped, 1); const l = limitFrom(e); assert.equal(l.kind, 'limit'); assert.equal(l.model, 'gemini-3.8-flash'); assert.ok(l.until > Date.now());
  async function* slow() { yield { type: 'retry', reason: 'stream_stall' }; yield { type: 'retry', reason: 'rate_limit' }; yield { type: 'text_delta', text: 'yes' }; }
  assert.equal((await all(noWaiting(slow(), { model: 'x', may: () => false }))).length, 3, 'with no other model it waits as before');
});
test('the next model joins when one fails or is slow; nothing is said when none answers', async () => {
  assert.equal(await firstAnswer([async () => { throw new Error('full'); }, async () => 'two'], { gap: 9999 }), 'two'); assert.equal(await firstAnswer([() => zz(300, 'one'), () => zz(10, 'two')], { gap: 20 }), 'two'); assert.equal(await firstAnswer([() => zz(10, 'one'), async () => 'two'], { gap: 100 }), 'one');
  assert.equal(await firstAnswer([async () => '', async () => { throw new Error('x'); }], { gap: 5 }), null); assert.equal(await firstAnswer([() => zz(500, 'late')], { limit: 30 }), null); assert.equal(await firstAnswer([]), null);
});
test('Hey Jarvis only opens Jarvis: no Siri, no dictation, so no red box; health shares day totals where the iPhone can add them up', () => {
  const x = buildHey({ url: 'https://m.ts.net' }); assert.ok(!/dictatetext|actions\.ask|speaktext/.test(x)); assert.ok(x.includes('is.workflow.actions.openurl'));
  const h = buildShortcut({ url: 'https://m.ts.net', key: 'K'.repeat(32) }); assert.equal(h.split('WFHKSampleFilteringGroupBy').length - 1, KINDS.filter((k) => k.label && k.grouped).length * 2);
});
test('the app is wired to it', () => {
  const s = fs.readFileSync(new URL('../sidekick.mjs', import.meta.url), 'utf8'); assert.match(s, /noWaiting\(agentEvents\(agent\.prompt\(content\)\)/); assert.match(s, /const more = \[\.\.\.sparePicks\(\), \.\.\.writerPick\(\)\]/); assert.match(s, /const turnOrder = \(\) => \[\.\.\.\(writerTurn \? phonePicks\(\) : \[\]\), \.\.\.chainOrder\(\)\]/); assert.match(s, /modelWanted = null; logLine\('model_changed', \{ to: config\.model, why: 'picked'/);
});
