// 1 Jan fixes for the Command screen jobs, the Studio and the ready-made jobs: parsing, web search for an idea, version time limit, missing apps.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createWorkshop, VERSION_MS } from '../workshop.mjs';
import { parsePlay } from '../playbooks.mjs';
import { parseExperiment } from '../experiments.mjs';
import { parseApps, createApps } from '../applibrary.mjs';
import { createStudio } from '../studio.mjs';

assert.equal(parsePlay('validate: a hat for dogs').play.search, true);
assert.equal(parsePlay('learn how to clean a mechanical keyboard').play.skill, true);
assert.equal(parsePlay('try a landing page three ways').play.id, 'realities');
assert.equal(parseExperiment('which is faster; a for loop or reduce for adding a list in javascript').do, 'speed');
assert.equal(parseExperiment('is a for loop faster than reduce?').do, 'speed');
assert.deepEqual(parseApps('build me a water tracking app'), { do: 'make', what: 'water tracking app' });
assert.equal(parseApps('make a small app'), null);

const home = await fs.mkdtemp(path.join(os.tmpdir(), 'jobs-')), dir = path.join(home, 'Roamies');
let mem = {}, told = [], started = [], stopped = [], working = [], saved = null, clock = 1e12, n = 0, hits = true, asks = [];
const agents = { list: () => working, stop: (id) => { stopped.push(id); return true; }, start: async (o) => { const a = { id: `a${++n}`, dir: path.join(dir, `a${n}`), ...o }; await fs.mkdir(path.join(a.dir, 'files'), { recursive: true }); started.push(a); working.push({ id: a.id, state: 'working' }); return a; } };
const d = { home, dir, agents, now: () => clock, run: async () => ({ ok: true, out: '' }), files: { load: (k) => mem[k], save: async (k, v) => { mem[k] = v; } }, facts: () => [], goals: () => [], tell: (x) => told.push(x), ask: async () => 'OK', yes: async (q) => { asks.push(q); return false; }, openFile: async () => {}, there: async () => false,
  web: async () => (hits ? '1. [Dog hats](https://example.com/hats)\n   People buy them.' : 'No search results found'), parseSkill: (t) => ({ name: 's', description: 'x', steps: t }), screenSkill: () => null, saveSkill: async (s) => { saved = s; },
  idle: async () => 0, front: async () => null, away: () => false, ready: () => false, events: async () => [], decisions: async () => [], search: async () => [], tasks: async () => [] };
const w = createWorkshop(d);

// An idea: searched first, links in the brief; an answer without them is called out; nothing found means no verdict.
await w.said('validate: a hat for dogs'); assert.match(started.at(-1).brief, /https:\/\/example\.com\/hats/);
await w.ended({ ...started.at(-1), state: 'done', result: { report: 'Go on.' } }); assert.match(told.at(-1).body, /no link and no cheap test.*example\.com/);
hits = false; let c = started.length; assert.match(await w.said('validate: nothing here'), /found nothing.*no verdict/); assert.equal(started.length, c); hits = true;

// A skill handed in as the answer still asks, and is only kept with a yes.
await w.said('learn how to clean a keyboard'); await w.ended({ ...started.at(-1), state: 'done', result: { report: '1. Unplug it. 2. Turn it over and shake it. 3. Wipe the keys.' } }); assert.match(asks.at(-1), /Keep this skill/); assert.equal(saved, null);

// Three versions: the slow one is stopped and named, the two finished ones are compared.
await w.said('try a landing page three ways'); const [a, b, s] = started.slice(-3); await w.ended({ ...a, state: 'done' }); await w.ended({ ...b, state: 'done' }); working = [{ id: s.id, state: 'working' }]; c = started.length;
await w.tick(); assert.deepEqual(stopped, []); clock += VERSION_MS + 1000; await w.tick(); assert.deepEqual(stopped, [s.id]); assert.match(told.at(-1).body, /Version 3 .*did not finish within 8 minutes/); assert.equal(started.length, c + 1); assert.match(started.at(-1).title, /^Compare/);
await w.ended({ ...s, state: 'failed' }); assert.equal(started.length, c + 1);

// Nothing on “find everything” is a web search by itself, and a little time gets one thing.
assert.match(await w.said('find everything about zebras'), /found nothing.*search the web/); assert.match(await w.said('I have a little time'), /^With about 30 minutes: /);

// Studio: a missing app is said to be missing; an export leaves a real file; a tracker is not “the water tracker”.
const store = {}; const studio = createStudio({ dir, home, files: (k) => ({ load: () => store[k] ?? {}, save: async (v) => { store[k] = v; } }), installed: (q) => q === 'notes', eyes: { on: () => false }, me: () => '', interests: () => [], log: () => {}, changed: () => {}, tell: () => {}, box: {}, page: (x) => x });
await studio.apps.put(`<title>Daily habit tracker</title>${'<p>habits</p>'.repeat(30)}`, { name: 'Daily habit tracker' });
assert.match(await studio.said('open my water tracker app'), /no app called .*opened nothing/); assert.match(await studio.said('export my water app'), /exported nothing/); assert.equal(studio.said('open my notes app'), null);
assert.match(await studio.said('export my habit tracker app'), /on your Desktop/); assert.ok((await fs.stat(path.join(home, 'Desktop', 'Daily habit tracker.html'))).size > 100);
studio.apps.close();
console.log('jobs-1jan tests: passed'); process.exit(0);
