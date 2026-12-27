// The first real run of the crew (22 Dec): "needs you" about nothing, and a Tidier that would not start on a folder.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { realNeed, agentSystem } from '../agents.mjs';
for (const t of ['No action needed.', 'None', 'N/A', 'Nothing needed from you', 'No further action required', 'Nothing', '', null, undefined, 'No action is required']) assert.equal(realNeed(t), '', String(t));
for (const t of ['Pick a colour', 'No access to Gmail: sign in', 'Nothing was saved because the disk is full', 'Approve the plan']) assert.equal(realNeed(t), t);
const src = fs.readFileSync(new URL('../agents.mjs', import.meta.url), 'utf8');
assert.ok(!src.includes('Give files, not folders'), 'a folder is no reason to fail a launch');
assert.match(src, /What it is about: /);
assert.match(agentSystem('organizer', { dir: '/x' }), /only for a plan or a suggestion, move nothing/);
for (const returns of ['answer', 'files']) assert.match(agentSystem('researcher', { dir: '/x', returns }), /direct link to a page that sells it/);
console.log('agentneeds ok');
