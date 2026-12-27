// Jarvis never changes his own code: he says so, and no part of him can write into it.
import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import { test } from 'node:test'; import { fileURLToPath } from 'node:url';
import { asksSelfChange, NO_SELF_CHANGE } from '../selfchange.mjs'; import { checkWrite } from '../safety.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
test('asking him to change himself is recognised, everyday words are not', () => {
  for (const t of ['Jarvis, add a button that opens Waze', 'change how you say good morning', 'Can you fix the thing where you repeat yourself?', 'upgrade yourself to tell jokes', 'improve yourself', 'change your code', 'make the Home greeting say Hi', 'undo the last upgrade']) assert.ok(asksSelfChange(t), t);
  for (const t of ['add a button to my website', 'add a meeting at 5', 'go back', 'update jarvis', 'open a new tab', 'fix my sleep', 'change the song', 'improve my email', 'add a new tab for youtube']) assert.ok(!asksSelfChange(t), t);
  assert.match(NO_SELF_CHANGE, /Claude/);
});
test('the machinery is gone and his source folder is closed to every tool', () => {
  assert.ok(!fs.existsSync(path.join(HERE, '../upgrade.mjs'))); assert.ok(!fs.existsSync(path.join(HERE, '../../scripts/jarvis-upgrade.sh')));
  assert.doesNotMatch(fs.readFileSync(path.join(HERE, '../sidekick.mjs'), 'utf8'), /createUpgrade|jarvis-upgrades/); assert.doesNotMatch(fs.readFileSync(path.join(HERE, '../../../panel/panel.js'), 'utf8'), /Change Jarvis/);
  const v = checkWrite("/Users/x/Developer/roamies-src/showcase/panel/dash.js", "/Users/x"); assert.equal(v.level, "block");
});
