import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contactCard, fileCard, focusCard, noteCard, scheduledCard, timerCard, weatherCard, withCards } from '../dropcards.mjs';
import { createEveryday } from '../everyday.mjs';
import { createCapture } from '../capture.mjs';

test('each finished task has its card, and nothing to show means no card', () => {
  assert.equal(timerCard({ name: 'pasta', ends: Date.now() + 5000 }).head, 'Pasta timer');
  assert.equal(timerCard(undefined), null);
  assert.equal(weatherCard({ now: 18, high: 21, low: 12, rainChance: 0, what: 'clear' }).big, '18°');
  assert.equal(weatherCard({ high: 20 }, 1).head, 'Tomorrow');
  assert.equal(weatherCard(null), null);
  assert.equal(noteCard('  '), null);
  assert.equal(noteCard('buy oat milk').copy, 'buy oat milk');
  assert.equal(scheduledCard({ kind: 'reminder', brief: 'stretch', due: '2027-01-02T09:00:00' }).head, 'Reminder');
  assert.equal(focusCard({}), null);
  assert.equal(fileCard('/h/site/app.mjs', 'x', '/h'), null, 'code files are not announced');
  assert.equal(fileCard('/h/Documents/plan.md', 'Step one', '/h').rows[1].v, '~/Documents');
  assert.equal(contactCard([{ name: 'A' }, { name: 'B' }]), null, 'two matches: he is asked which');
  assert.equal(contactCard([{ name: 'Dana', phones: [{ label: 'mobile', value: '050-0000000' }], emails: [] }]).rows[0].v, '050-0000000');
});

test('a card follows what the tool reported, never a refusal or a background job', async () => {
  const drops = [];
  const tools = [
    { name: 'schedule_task', execute: async () => "Done, Inbal: I'll remind you: stretch, at 9:00 (id j1)." },
    { name: 'write_file', execute: async (a) => { if (a.refuse) throw new Error('said no'); return `Created ${a.path}: wrote 4 bytes (checked on disk).`; } },
    { name: 'other', execute: async () => 'x' },
  ];
  withCards(tools, { drop: (c) => c && drops.push(c.type), job: (id) => (id === 'j1' ? { kind: 'reminder', brief: 'stretch', due: Date.now() + 1000 } : null) });
  await tools[0].execute({});
  await tools[1].execute({ path: '/tmp/a.md', content: 'text' });
  await tools[1].execute({ path: '/tmp/b.md', content: 'text' }, { background: true });
  await assert.rejects(tools[1].execute({ path: '/tmp/c.md', refuse: true }));
  assert.equal(await tools[2].execute({}), 'x');
  assert.deepEqual(drops, ['scheduled', 'file']);
});

test('a timer and a saved note announce themselves', async () => {
  const set = [], notes = [];
  const everyday = createEveryday({ config: {}, save: () => {}, files: { load: () => [], save: async () => {} }, timerSet: (t) => set.push(t.name) });
  everyday.handle('set a pasta timer for 9 minutes');
  everyday.handle('set a tea timer for 3 minutes', { phone: true });
  assert.deepEqual(set, ['pasta'], 'a timer set from the phone drops nothing on the Mac');
  for (const t of everyday.timers.list()) everyday.timers.remove(t.id);
  const capture = createCapture({ knowledge: { remember: async () => 'n1', search: async () => [], list: async () => [], forget: async () => true }, saved: (b) => notes.push(b) });
  await capture.handle('note this: buy oat milk');
  assert.deepEqual(notes, ['buy oat milk']);
});
