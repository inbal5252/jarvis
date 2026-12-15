// Conversation search over saved chats (normal and Live) by keyword and by meaning.
import assert from 'node:assert/strict';
const { createConvSearch } = await import('../convsearch.mjs');
const CONCEPTS = [['dog', 'puppy', 'canine'], ['car', 'vehicle'], ['tax', 'invoice']];
const embed = async (texts) => texts.map((t) => CONCEPTS.map((g) => g.reduce((n, w) => n + (String(t).toLowerCase().includes(w) ? 1 : 0), 0)));
const sessions = [
  { id: '20261201-100000-aaaaaa', startedAt: 1000, lastActiveAt: 2000, messages: [
    { role: 'user', content: 'How do I train my puppy to sit?' },
    { role: 'assistant', content: [{ type: 'text', text: 'Use treats and repeat the command.' }] }] },
  { id: '20261202-100000-bbbbbb', startedAt: 3000, lastActiveAt: 4000, messages: [
    { role: 'user', content: '[Dec 2, 10:00] what is the tax deadline', provenance: { kind: 'live' } },
    { role: 'assistant', content: [{ type: 'text', text: 'The invoice deadline is April 15.' }], provenance: { kind: 'live' } },
    { role: 'tool', content: [{ type: 'tool_result', toolCallId: 'x', content: 'ignored tool output with puppy' }] }] },
  { id: '20261203-100000-cccccc', ws: 'coding', startedAt: 5000, lastActiveAt: 6000, messages: [{ role: 'user', content: 'refactor the parser module' }] },
];
const readSessions = async () => sessions;
{
  const c = createConvSearch({ readSessions, embed });
  const r = await c.search('tax deadline', { mode: 'keyword' });
  assert.equal(r[0].session, '20261202-100000-bbbbbb'); assert.match(r[0].snippet, /tax deadline/); assert.equal(typeof r[0].when, 'number');
  assert.ok(!(await c.search('puppy', { mode: 'keyword' })).some((h) => h.session.startsWith('20261202')), 'tool output not searched');
  const m = await c.search('canine', { mode: 'semantic' });
  assert.equal(m[0].session, '20261201-100000-aaaaaa'); assert.equal(m.mode, 'semantic');
  const none = await c.search('zzzzqq', { mode: 'keyword' });
  assert.equal(none.length, 0);
}
{
  const c = createConvSearch({ readSessions, embed: async () => { throw new Error('no key'); } });
  const r = await c.search('parser', { mode: 'auto', workspaceId: 'coding' });
  assert.equal(r.mode, 'keyword'); assert.equal(r[0].session, '20261203-100000-cccccc'); assert.equal(r.note, undefined, 'a word match answers at once, without waiting on the embedding service');
  const miss = await c.search('zzzzqq', { mode: 'auto', workspaceId: 'coding' });
  assert.equal(miss.mode, 'keyword'); assert.match(miss.note, /keyword/i, 'no match and the service is down: says it fell back');
  assert.equal((await c.search('parser', { mode: 'keyword', workspaceId: 'research' })).length, 0, 'other workspace chat hidden');
  assert.equal((await c.search('parser', { mode: 'keyword', workspaceId: 'coding' })).length, 1);
}
console.log('convsearch ok');
