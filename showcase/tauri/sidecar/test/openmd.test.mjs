// Fix D3: a markdown/text file opens in the default text editor (open -t), never plain `open` (which gave Xcode).
import assert from 'node:assert/strict';
import { macOpenArgs, openArgsFor } from '../actions.mjs';

const P = (p, o = {}) => macOpenArgs({ isUrl: false, isPath: true, reveal: false, target: p, expanded: p, ...o });
for (const f of ['/a/essay.md', '/a/b.markdown', '/a/n.TXT', '/a/x.json', '/a/d.csv', '/a/l.log', '/a/c.yml', '/a/c.yaml', '/a/c.toml']) assert.deepEqual(P(f), ['-t', f], f);
assert.deepEqual(P('/a/doc.pdf'), ['/a/doc.pdf']);
assert.deepEqual(P('/a/pic.png'), ['/a/pic.png']);
assert.deepEqual(P('/a/essay.md', { app: 'Typora' }), ['-a', 'Typora', '/a/essay.md'], 'an app named wins');
assert.deepEqual(P('/a/essay.md', { reveal: true }), ['-R', '/a/essay.md'], 'reveal wins');
assert.deepEqual(macOpenArgs({ isUrl: true, isPath: false, target: 'https://x.y/a.md' }), ['https://x.y/a.md'], 'a link is never -t');
assert.deepEqual(openArgsFor('/Users/x/Agents/a/files/essay.md'), ['-t', '/Users/x/Agents/a/files/essay.md']);
assert.deepEqual(openArgsFor('https://example.com/a.md'), ['https://example.com/a.md']);
assert.deepEqual(openArgsFor('/Users/x/Agents/a/files'), ['/Users/x/Agents/a/files']);
console.log('openmd ok');
