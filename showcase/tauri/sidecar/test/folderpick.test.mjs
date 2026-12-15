// "Index my Notes folder": a bare folder name is looked up in the home folder; a missing one is explained honestly; a folder
// macOS blocks says so. Fake fs seams, then the real tool against a temp home.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveFolder } from '../folderpick.mjs';

const HOME = '/Users/inbal';
const tree = { [HOME]: ['Documents', 'Desktop', 'Downloads', '.config', 'Library', 'readme.txt', 'Projects'], [`${HOME}/Documents`]: ['a.txt'] };
const dirs = new Set([HOME, ...['Documents', 'Desktop', 'Downloads', '.config', 'Library', 'Projects'].map((d) => `${HOME}/${d}`)]);
const mkfs = (extra = {}) => ({
  isDir: (p) => dirs.has(p),
  list: (p) => { if (extra.denied?.includes(p)) throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); return (tree[p] ?? []).slice(); },
});
const expand = (p) => (p.startsWith('~') ? path.join(HOME, p.slice(1)) : path.resolve(p));
const run = (name, extra) => resolveFolder(name, { home: HOME, expand, fs: mkfs(extra) });

assert.deepEqual(run('Documents'), { path: `${HOME}/Documents` });
assert.deepEqual(run('documents'), { path: `${HOME}/Documents` }, 'case does not matter');
assert.deepEqual(run('~/Documents'), { path: `${HOME}/Documents` });
assert.deepEqual(run(`${HOME}/Projects`), { path: `${HOME}/Projects` });
// an explicit path outside the home folder is passed through (the tool's own confinement answers it)
assert.deepEqual(run('/etc'), { path: '/etc' });
// Notes does not exist: honest, mentions the app, lists real folders (visible only, max 8)
{
  const r = run('Notes');
  assert.match(r.message, /There is no folder called Notes in your home folder\./);
  assert.match(r.message, /Notes app keeps its notes inside the app, so I can't index it/);
  assert.match(r.message, /Tell me a folder \(for example Documents\)/);
  for (const d of ['Documents', 'Desktop', 'Downloads', 'Library', 'Projects']) assert.match(r.message, new RegExp(d));
  assert.ok(!/\.config|readme/.test(r.message), 'no hidden folders or files');
}
// other missing names: no Notes sentence; a long list is capped at 8
{
  const big = { [HOME]: Array.from({ length: 12 }, (_, i) => `Dir${i}`) };
  const f = { isDir: (p) => p === HOME || /Dir\d+$/.test(p), list: (p) => big[p] ?? [] };
  const r = resolveFolder('Taxes', { home: HOME, expand, fs: f });
  assert.match(r.message, /no folder called Taxes/); assert.ok(!/Notes app/.test(r.message));
  assert.equal((r.message.split('Folders in your home folder:')[1].match(/Dir\d+/g) ?? []).length, 8);
}
// a missing explicit path says so too
assert.match(run('~/Nope/Deep').message, /no folder called ~\/Nope\/Deep/);
// macOS blocks it
{
  const r = run('Desktop', { denied: [`${HOME}/Desktop`] });
  assert.match(r.message, /macOS blocked/); assert.match(r.message, /Privacy & Security, Files and Folders/); assert.match(r.message, /Desktop/);
}

// the real tool, against a temp home
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'idx-'));
process.env.HOME = tmp;
fs.mkdirSync(path.join(tmp, 'Documents')); fs.writeFileSync(path.join(tmp, 'Documents', 'a.txt'), 'hello world');
const { createTools } = await import('../tools.mjs');
const noop = () => {};
const seen = [];
const knowledge = { indexFolder: async (abs) => { seen.push(abs); return { ok: true, indexed: 1, skipped: 0 }; }, search: async () => [], remember: async () => {} };
const { tools } = createTools({ allowActions: () => false, ui: noop, ask: async () => false, openUrl: noop, onCommitments: noop, showList: noop, fmtWhen: String, commitmentsText: () => '', userName: 'Test', knowledge });
const idx = tools.find((t) => t.name === 'index_folder');
assert.equal(os.homedir(), tmp, 'the tool module sees the temp home');
{
  assert.match(await idx.execute({ path: 'documents' }), /Indexed 1 file/); assert.deepEqual(seen.map((s) => s.toLowerCase()), [path.join(tmp, 'Documents').toLowerCase()]); // macOS matches names case-insensitively
  await assert.rejects(idx.execute({ path: 'Notes' }), /There is no folder called Notes[\s\S]*Documents/);
  await assert.rejects(idx.execute({ path: '/etc' }), /inside your home folder/);
  assert.equal(seen.length, 1, 'nothing else was indexed');
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log('folderpick ok');
