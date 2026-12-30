// Apps found by their bundle when macOS can't find them by name (30 Dec: "There's no app called Chrome", then Safari). Run: npm test
import assert from 'node:assert/strict';
import { appBundle, NEW_DOC } from '../appfind.mjs';

const disk = { '/Applications': ['Google Chrome.app', 'Pages.app', 'Safari.app', 'Google Chrome 2.app', 'notes.txt'], '/System/Applications': ['Calculator.app', 'Notes.app'], '/Users/i/Applications': ['Chrome Apps.localized'] };
const readdir = (d) => { if (!disk[d]) throw new Error('ENOENT'); return disk[d]; };
const find = (n) => appBundle(n, { home: '/Users/i', readdir });
assert.equal(find('Chrome'), '/Applications/Google Chrome.app');
assert.equal(find('Google Chrome'), '/Applications/Google Chrome.app', 'the exact name, not the numbered copy');
assert.equal(find('pages'), '/Applications/Pages.app');
assert.equal(find('Calculator.app'), '/System/Applications/Calculator.app');
assert.equal(find('Zoom'), null);
assert.equal(find(''), null);
assert.equal(appBundle('Chrome', { home: '/Users/i', readdir: (d) => (d === '/Applications' ? ['Google Chrome 2.app'] : []) }), '/Applications/Google Chrome 2.app', 'only a numbered copy: that one');
for (const w of ['New Document', 'a new doc', 'blank document', 'new spreadsheet']) assert.ok(NEW_DOC.test(w), w);
for (const w of ['Pages', 'my essay', 'Jarvis Changes']) assert.ok(!NEW_DOC.test(w), w);
console.log('appfind ok');
