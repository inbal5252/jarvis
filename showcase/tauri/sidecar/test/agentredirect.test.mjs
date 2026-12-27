// One plain question sent to the Scout is answered by web_search; real research work still goes to an agent.
import test from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createAgents, holdAfterLaunch, REDIRECTED } from '../agents.mjs';
import { isPlainQuestion, specialistFor } from '../subagents.mjs';

test('questions are told from research briefs', () => {
  for (const [b, w] of [['Find and summarize the latest news regarding the iPhone.', 'What is the latest news about the iPhone?'], ['What is the price of a PS5 in Israel?', ''], ['Who is the CEO of Intel', ''], ['Weather in Tel Aviv tomorrow', ''], ['מה החדשות האחרונות על אייפון?', '']]) assert.equal(isPlainQuestion(b, w), true, b);
  for (const [b, w] of [['Compare 10 sources on the iPhone and write a report.', ''], ['Research the latest iPhone news and save a document', ''], ['Latest iPhone news', 'ask the scout for the latest iPhone news'], ['Find me chairs to buy with prices and links', ''], ['Make a list of the latest phones', ''], ['Look into why sales fell. Read the filings. Then judge the outlook.', '']]) assert.equal(isPlainQuestion(b, w), false, b);
});

test('proactive delegation does not point a plain question at the Scout', () => {
  const crew = [{ id: 'scout' }];
  assert.equal(specialistFor('What is the latest news about the iPhone?', crew, () => ['web']), null);
  assert.equal(specialistFor('search the web and compare office chairs for me', crew, () => ['web'])?.id, 'scout');
});

function make(words, search) {
  const asked = [], logs = [];
  const agents = createAgents({ ui: () => {}, root: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'redir-')), 'A'), log: (k) => logs.push(k), config: { userWords: () => words, allowActions: () => false, search: async (q) => { asked.push(q); return search(); } } });
  return { send: agents.tools.find((t) => t.name === 'send_agent'), tools: agents.tools, asked, logs };
}
const found = () => 'Web search results for: "x"\n\n1. [Apple](https://apple.com)';
const BRIEF = { subagent: 'scout', title: 'Latest iPhone News', brief: 'Find and summarize the latest news regarding the iPhone.' };

test('send_agent answers a question with his own words searched, and starts nothing', async () => {
  const m = make('What is the latest news about the iPhone?', found);
  const out = await m.send.execute(BRIEF, {});
  assert.ok(out.startsWith(REDIRECTED)); assert.match(out, /apple\.com/); assert.deepEqual(m.asked, ['What is the latest news about the iPhone?']); assert.ok(m.logs.includes('agent_redirect'));
});

test('the redirect does not count as a launch', async () => {
  const tools = holdAfterLaunch([{ name: 'send_agent', execute: async () => `${REDIRECTED} x` }, { name: 'web_fetch', execute: async () => 'page' }], () => 1);
  await tools[0].execute({}); assert.equal(await tools[1].execute({}), 'page');
});

test('research, an asked-for agent, or a search that finds nothing still goes the agent way', async () => {
  for (const [words, args, search] of [
    ['', { ...BRIEF, brief: 'Compare 10 sources and write a report on the iPhone.' }, found],
    ['send an agent to find the latest iPhone news', BRIEF, found],
    ['', BRIEF, () => 'No results.'],
  ]) {
    const m = make(words, search);
    await assert.rejects(m.send.execute(args, {}), /launch failed|no subagent|switched off/i);
  }
});
