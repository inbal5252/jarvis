// Fix D3: a markdown/text file opens in the default text editor (open -t), never plain `open` (which gave Xcode).
import assert from 'node:assert/strict';
import { macOpenArgs, openArgsFor } from '../actions.mjs';

const P = (p, o = {}) => macOpenArgs({ isUrl: false, isPath: true, reveal: false, target: p, expanded: p, ...o });
for (const f of ['/a/essay.md', '/a/b.markdown', '/a/n.TXT', '/a/x.json', '/a/d.csv', '/a/l.log', '/a/c.yml', '/a/c.yaml', '/a/c.toml']) assert.deepEqual(P(f), ['-a', 'TextEdit', f], f);
assert.deepEqual(P('/a/doc.pdf'), ['/a/doc.pdf']);
assert.deepEqual(P('/a/pic.png'), ['/a/pic.png']);
assert.deepEqual(P('/a/essay.md', { app: 'Typora' }), ['-a', 'Typora', '/a/essay.md'], 'an app named wins');
assert.deepEqual(P('/a/essay.md', { reveal: true }), ['-R', '/a/essay.md'], 'reveal wins');
assert.deepEqual(macOpenArgs({ isUrl: true, isPath: false, target: 'https://x.y/a.md' }), ['https://x.y/a.md'], 'a link is never a text file');
assert.deepEqual(openArgsFor('/Users/x/Agents/a/files/essay.md'), ['-a', 'TextEdit', '/Users/x/Agents/a/files/essay.md']);
assert.deepEqual(openArgsFor('https://example.com/a.md'), ['https://example.com/a.md']);
assert.deepEqual(openArgsFor('/Users/x/Agents/a/files'), ['/Users/x/Agents/a/files']);
console.log('openmd ok');
// The window that shows a file, and the words that only ask where it is.
const { showsFile, wantsShown } = await import('../actions.mjs');
const W = [{ app: 'Google Chrome', title: 'report.md - GitHub' }, { app: 'TextEdit', title: 'report.md — Edited' }, { app: 'TextEdit', title: 'notes' }];
assert.equal(showsFile(W, '/a/report.md', 'TextEdit').app, 'TextEdit');
assert.equal(showsFile(W, '/a/notes.md', 'TextEdit').title, 'notes');
assert.equal(showsFile(W, '/a/other.md', 'TextEdit'), null);
assert.equal(showsFile(null, '/a/other.md'), null);
assert.ok(wantsShown('show it in Finder') && wantsShown('which folder is it in') && !wantsShown('open the report') && !wantsShown('open the md file'));
console.log('openmd windows ok');
