// The monthly budget, a recorded workflow that stops when the screen is not what it should be, and which Google key a question used.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { budgetLine, budgetView, createGoals, parseGoals, runGoals } from '../goals.mjs';
import { applyMacro, parseMacro, runText } from '../macros.mjs';
import { createUsageLog } from '../usage.mjs';

const dir = mkdtempSync(path.join(tmpdir(), 'ev22c-')), NOW = new Date(2026, 11, 22, 12).getTime();
const money = (out, currency = 'ILS', month = '2026-12') => ({ currency, months: [{ month: '2026-11', out: 900, in: 0 }, { month, out, in: 0 }] });
test('a budget is set, asked about and removed by voice', async () => {
  const g = createGoals({ file: path.join(dir, 'g.json'), now: () => NOW });
  const say = (s, m = null) => { const c = parseGoals(s, { now: NOW }); assert.ok(c, s); return runGoals(g, c, { money: async () => m }); };
  assert.match(await say('how much of my budget is left?'), /no monthly budget yet/);
  assert.match(await say('set my monthly budget to 2,000 shekels'), /2,000 ILS/);
  assert.deepEqual(g.view().budget, { amount: 2000, cur: 'ILS' });
  assert.match(await say('how is my budget doing', null), /no payments to compare/);
  assert.match(await say('set my budget to $500'), /500 USD/); assert.deepEqual(g.view().budget, { amount: 500, cur: 'USD' });
  assert.match(await say('my budget is 300 a month'), /300/); assert.deepEqual(g.view().budget, { amount: 300 });
  assert.match(await say('remove my budget'), /removed/); assert.equal(g.view().budget, null);
  const again = createGoals({ file: path.join(dir, 'g.json'), now: () => NOW }); assert.equal(again.view().budget, null);
});
test('a budget in an answer about shopping is not a monthly budget', () => {
  for (const s of ['my budget is 500 dollars', 'a budget of 500', 'find the best budget microphones', 'send the scout to find a budget keyboard', 'set my budget microphone to 5']) assert.equal(parseGoals(s, { now: NOW }), null, s);
});
test('what is left is counted for this month only, never across currencies', () => {
  assert.deepEqual(budgetView({ amount: 2000 }, money(1500.5), NOW), { amount: 2000, cur: 'ILS', used: 1500.5, left: 499.5, over: 0 });
  assert.equal(budgetView({ amount: 1000 }, money(1500), NOW).over, 500);
  assert.equal(budgetView({ amount: 1000 }, money(700, 'ILS', '2026-10'), NOW).used, 0, 'last months do not count');
  assert.match(budgetLine(budgetView({ amount: 1000, cur: 'ILS' }, money(10, 'USD'), NOW)), /budget is in ILS and your payments are in USD/);
  assert.match(budgetLine(budgetView({ amount: 1000 }, money(1500), NOW)), /500 ILS over.*PayPal only/); assert.equal(budgetView(null, money(1), NOW), null);
});
test('a recorded workflow checks each step and stops; his own spoken macros run as before', () => {
  const list = applyMacro([], { kind: 'create', name: 'morning check', steps: ['open https://a.com in Safari'], watched: true }).list;
  const run = parseMacro('run morning check', list); assert.equal(run.watched, true);
  assert.match(runText(run), /stop there.*which step.*1\. open https:\/\/a\.com/s);
  const own = applyMacro([], parseMacro('create a macro called good night: pause the music, then close Chrome', [])).list;
  assert.doesNotMatch(runText(parseMacro('good night', own)), /stop there/);
});
test('requests are counted per Google key, and old lines without a key still load', () => {
  const u = createUsageLog(path.join(dir, 'u.jsonl'), { now: () => NOW });
  for (const key of [1, 1, 2, undefined]) u.record({ t: NOW, in: 5, out: 1, ...(key ? { key } : {}) });
  assert.deepEqual([u.today().requests, u.today().key1, u.today().key2], [4, 2, 1]); assert.equal(u.total(7).key1, 2);
});
test('every screen gets his goals (Money showed no savings goal, because only three screens did)', () => {
  const s = readFileSync(new URL('../sidekick.mjs', import.meta.url), 'utf8');
  assert.match(s, /return \{ goals: v, .*\.\.\.\(area === 'money' \? \{ budget: budgetView\(/); assert.match(s, /safe\(\(\) => dashScreen\(dashArea\), \{\}\)/);
});
