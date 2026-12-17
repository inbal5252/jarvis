// Round 5: the .agent.json guards ignore case.
import assert from 'node:assert/strict';
const { checkWrite, classifyCommand } = await import('../safety.mjs');
const HOME = '/tmp', DIR = '/tmp/Roamies/Agents/x';
assert.equal(checkWrite(`${DIR}/.Agent.JSON`, HOME, { exists: true, own: DIR }).level, 'block');
assert.equal(classifyCommand('echo {} > .AGENT.json', HOME, { cwd: DIR, own: DIR, exists: () => true }).level, 'block');
assert.equal(classifyCommand('tee .Agent.Json < x', HOME, { cwd: DIR, own: DIR, exists: () => true }).level, 'block');
console.log('phonegate12 tests: passed');
