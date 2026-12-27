import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createKnowledge } from '../knowledge.mjs';
import { classify, findDate, memoryCard, parseLife, soundsMemorable } from '../lifememory.mjs';
import { createLife } from '../lifewire.mjs';
import { moreCards, offered } from '../moretabs.mjs';

let t = new Date(2026, 11, 1, 12, 0).getTime(); const now = () => t;
const facts = [], config = { morningBrief: true };
const knowledge = createKnowledge({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'life-')), now });
const told = [];
const life = createLife({ knowledge, config, now, events: async () => ({ state: 'ok', events: [] }), where: () => ({}), notify() {}, tell: (x) => told.push(x), ring: () => false,
  facts: { add: async (x) => facts.push({ id: `f${facts.length}`, text: x }), list: async () => facts, forget: async (id) => facts.splice(facts.findIndex((f) => f.id === id), 1) } });
const say = async (w) => { const p = life.route(w); return p ? p : null; };

assert.equal(parseLife('remember to buy milk'), null);
assert.equal(parseLife('remind me to call Noa'), null);
assert.equal(parseLife('forget it'), null);
assert.equal(parseLife('forget my place reminders'), null);
assert.equal(parseLife('Jarvis, remember that Noa is my cousin.').do, 'save');
assert.deepEqual(findDate('12 March', t), { month: 3, day: 12 });
assert.equal(findDate('31/2', t), null);
assert.deepEqual(classify('my mom’s birthday is March 12th', t), { kind: 'date', date: '--03-12', name: 'Mom', topic: null });
assert.equal(classify('I told Erez I’d send the file tomorrow', t).kind, 'promise');
assert.equal(classify('I told Erez I’d send the file tomorrow', t).date, '2026-12-02');
assert.deepEqual(classify('we decided the logo is blue', t), { kind: 'decision', date: null, name: null, topic: 'logo' });
assert.equal(classify('the domain renews on 20 December', t).date, '2026-12-20');

assert.equal(await say('remember that Erez’s birthday is 3 December'), 'OK, I’ll remember that.');
await say('note that we decided the logo is blue');
await say('remember that I told Erez I’d send the file tomorrow');
await say('remember that the domain renews on 20 December');
await say('remember that Noa is my cousin');
assert.equal(facts.length, 5);
assert.match(await say('when is Erez’s birthday?'), /3 December/);
assert.match(await say('what did I decide about the logo?'), /logo is blue/);
assert.match(await say('what did we decide about the office'), /no decision saved/);
assert.match(await say('what do I know about Noa'), /cousin/);
assert.equal(await say('what do I know about quantum physics'), null); // left to the chat
assert.equal(await say('when is Dana’s birthday'), null);
assert.match(await say('what did I promise this week'), /send the file/);
assert.equal(life.memory.view().length, 5);

// Reminders: the day before a promise and a birthday, a week before a renewal; each once.
t = new Date(2026, 11, 1, 19, 30).getTime(); await life.tick();
assert.deepEqual(told.map((x) => x.title), ['You promised, for tomorrow']);
t = new Date(2026, 11, 2, 19, 0).getTime(); await life.tick(); await life.tick();
assert.equal(told.filter((x) => x.title === 'Tomorrow').length, 1);
t = new Date(2026, 11, 3, 9, 0).getTime();
assert.match(await life.memory.briefing(), /Erez’s birthday/);
t = new Date(2026, 11, 13, 10, 0).getTime(); told.length = 0; await life.tick(); await life.tick();
assert.deepEqual(told.map((x) => x.title), ['In a week']);

// Forgetting takes the chat's fact with it; the screen can delete and add.
assert.match(await say('forget that Noa is my cousin'), /Forgotten/);
assert.equal(facts.length, 4);
const cards = moreCards('people', { memory: life.memory.view() }, t), mem = cards.find((c) => c.title === 'Memory');
const del = mem.groups[0].lines[0].off; assert.ok(offered(cards).has(del) && offered(cards).has('lifeadd'));
assert.equal(memoryCard([]).groups, undefined);
assert.match(await say(`change the memory “we decided the logo is blue” to we decided the logo is green`), /Changed/);
assert.match(await say('what did I decide about the logo'), /green/);

// Offered, never silent: asked once, saved only on yes, three a day, never health, money or passwords.
assert.ok(soundsMemorable('I told Dana I’ll bring the cable'));
for (const no of ['I told Dana I’d pay her 200 shekels', 'I told mom I’d see the doctor', 'we decided the password is tiger', 'what did we decide?', 'open the thing we decided']) assert.ok(!soundsMemorable(no), no);
const before = life.memory.view().length;
assert.equal(await say('I told Dana I’ll bring the cable'), null);
assert.equal(life.memory.ask(false), null);
assert.equal(life.memory.ask(true), 'Should I remember that?');
assert.equal(life.memory.view().length, before);
assert.equal(await say('yes'), 'OK, I’ll remember that.');
assert.equal(life.memory.view().length, before + 1);
assert.equal(await say('yes'), null); // nothing asked
await say('we decided to meet on Sundays'); life.memory.ask(true); assert.equal(await say('no'), 'OK.');
await say('we decided to paint it red'); assert.equal(life.memory.ask(true), 'Should I remember that?'); assert.equal(await say('open Safari'), null); assert.equal(await say('yes'), null);
await say('we decided to hire Tom'); assert.equal(life.memory.ask(true), null); // the fourth that day
life.route('I’ve decided to start on Monday', { offer: false }); assert.equal(life.memory.ask(true), null);
console.log('lifememory ok');
