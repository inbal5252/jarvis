// search_memory, search_conversations, index_folder tools, and remember_fact/forget_fact feeding the knowledge base.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'roamies-ktools-test-'));
process.env.HOME = TMP; process.env.USERPROFILE = TMP;
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
const { createTools } = await import('../tools.mjs');
const { createKnowledge } = await import('../knowledge.mjs');
const { createConvSearch } = await import('../convsearch.mjs');
const noop = async () => {};
const knowledge = createKnowledge({ dir: path.join(TMP, 'k'), embed: null, home: TMP });
const convsearch = createConvSearch({ readSessions: async () => [{ id: 's1', lastActiveAt: 5, messages: [{ role: 'user', content: 'plan the kayak trip' }] }] });
const { tools } = createTools({ allowActions: false, ui: () => {}, ask: async () => false, openUrl: noop, onCommitments: noop, showList: noop, fmtWhen: String, commitmentsText: () => '', userName: 'Test', knowledge, convsearch });
const run = (name, args) => tools.find((t) => t.name === name).execute(args);

assert.match(await run('search_memory', { query: 'kayak' }), /Nothing in memory/);
await run('remember_fact', { text: 'Loves kayak trips on the lake' });
assert.match(await run('search_memory', { query: 'kayak' }), /kayak trips/);
await run('forget_fact', { about: 'kayak' });
assert.match(await run('search_memory', { query: 'kayak' }), /Nothing in memory/);
assert.match(await run('search_conversations', { query: 'kayak' }), /plan the kayak trip/);
fs.mkdirSync(path.join(TMP, 'Notes')); fs.writeFileSync(path.join(TMP, 'Notes/a.md'), 'budget meeting notes');
assert.match(await run('index_folder', { path: '~/Notes' }), /Indexed 1 file/);
assert.match(await run('search_memory', { query: 'budget' }), /a\.md/);
await assert.rejects(run('index_folder', { path: '/etc' }), /home folder/);
await assert.rejects(run('index_folder', { path: '~/.ssh' }), /./);
console.log('knowledgetools ok');
