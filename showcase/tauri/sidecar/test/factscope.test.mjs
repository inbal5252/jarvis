// Automatic memory keeps to the workspace it was learned in, like remember_fact: a memory pass sees and changes only
// the facts that workspace can see, and forgetting by id cannot reach another workspace's fact. Run: npm test
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'roamies-factscope-test-'));
process.env.HOME = TMP; process.env.USERPROFILE = TMP; delete process.env.ROAMIES_DATA_DIR;
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
const S = await import('../store.mjs');

const g = await S.addFact('Inbal drinks tea'), r = await S.addFact('Research notes go in Obsidian', { ws: 'research' });

// A pass in coding: new facts stay in coding; a "replaces" of a research fact is not allowed to delete it.
const coding = await S.learnFacts([{ text: 'Uses pnpm in this repo' }, { text: 'Prefers Bun now', replaces: r.id }], { ws: 'coding' });
assert.deepEqual(coding.map((f) => f.ws), ['coding', 'coding']);
assert.ok(S.listFacts().some((f) => f.id === r.id), 'another workspace keeps its fact');
assert.deepEqual(S.factsFor('research').map((f) => f.text).sort(), ['Inbal drinks tea', 'Research notes go in Obsidian']);
assert.ok(!S.factsFor('research').some((f) => f.ws === 'coding'), 'coding facts stay out of research');

// A replace inside the workspace, or of a global fact, still works.
const [tea] = await S.learnFacts([{ text: 'Inbal drinks green tea', replaces: g.id }], { ws: 'everyday' });
assert.equal(tea.ws, undefined, 'everyday facts are global');
assert.ok(!S.listFacts().some((f) => f.id === g.id));

// forgetFact with a workspace: only what that workspace can see.
assert.equal(await S.forgetFact(r.id, { ws: 'coding' }), null);
assert.ok(await S.forgetFact(r.id, { ws: 'research' }));
// Without one (his own click in the panel): any fact.
const c = S.listFacts().find((f) => f.ws === 'coding');
assert.ok(await S.forgetFact(c.id));
console.log('factscope ok');
