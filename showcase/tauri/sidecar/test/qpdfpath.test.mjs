// qpdf lookup: the app is started from Finder / the menu bar, so PATH may lack Homebrew. qpdfBinary() checks
// QPDF_BIN, /opt/homebrew/bin/qpdf, /usr/local/bin/qpdf, then PATH, with fs.accessSync(X_OK). Never runs real qpdf.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { annotatePdf, qpdfBinary } from '../annotate.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qpdfpath-'));
const fake = path.join(dir, 'fake-qpdf');
fs.writeFileSync(fake, '#!/bin/sh\nexit 0\n');
fs.chmodSync(fake, 0o755);
const plain = path.join(dir, 'not-exec');
fs.writeFileSync(plain, 'x');
fs.chmodSync(plain, 0o644);

// Fake accessSync: only the listed paths are executable; every call is recorded.
const fakeFs = (ok) => { const seen = []; return { seen, accessSync(p, mode) { seen.push(p); assert.equal(mode, fs.constants.X_OK); if (!ok.includes(p)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); } }; };

// QPDF_BIN wins when executable (real temp file, real accessSync), even when Homebrew has one too.
assert.equal(qpdfBinary({ env: { QPDF_BIN: fake, PATH: '' } }), fake);
{
  const f = fakeFs(['/opt/homebrew/bin/qpdf', fake]);
  assert.equal(qpdfBinary({ env: { QPDF_BIN: fake, PATH: '' }, fs: f }), fake);
}
// QPDF_BIN set but not executable (or missing): ignored, falls through to the Homebrew paths.
{
  const f = fakeFs(['/opt/homebrew/bin/qpdf']);
  assert.equal(qpdfBinary({ env: { QPDF_BIN: plain, PATH: '' }, fs: f }), '/opt/homebrew/bin/qpdf');
  assert.equal(qpdfBinary({ env: { QPDF_BIN: plain, PATH: '' } }) === plain, false);
}
// Order: Apple Silicon Homebrew, then Intel Homebrew, then PATH.
{
  const f = fakeFs(['/usr/local/bin/qpdf', '/somewhere/bin/qpdf']);
  assert.equal(qpdfBinary({ env: { PATH: '/somewhere/bin' }, fs: f }), '/usr/local/bin/qpdf');
  assert.deepEqual(f.seen.slice(0, 2), ['/opt/homebrew/bin/qpdf', '/usr/local/bin/qpdf']);
}
{
  const f = fakeFs(['/somewhere/bin/qpdf']);
  assert.equal(qpdfBinary({ env: { PATH: '/nope:/somewhere/bin' }, fs: f }), '/somewhere/bin/qpdf');
}
// Nothing anywhere: null.
assert.equal(qpdfBinary({ env: { PATH: '/nope' }, fs: fakeFs([]) }), null);

// Relative or empty PATH entries are never searched: a qpdf planted in the current folder must not be found.
{
  for (const P of ['.', './', 'bin', '']) {
    const f = fakeFs(['qpdf', './qpdf', 'bin/qpdf']);
    assert.equal(qpdfBinary({ env: { PATH: P }, fs: f }), null, `PATH=${JSON.stringify(P)}`);
    assert.deepEqual(f.seen.filter((p) => !path.isAbsolute(p)), [], `PATH=${JSON.stringify(P)} touched a relative path`);
  }
  // Mixed: relative entries are skipped, the absolute one after them is still found.
  assert.equal(qpdfBinary({ env: { PATH: `.${path.delimiter}bin${path.delimiter}${path.delimiter}/somewhere/bin` }, fs: fakeFs(['qpdf', 'bin/qpdf', '/somewhere/bin/qpdf']) }), '/somewhere/bin/qpdf');
  // Real filesystem: an executable qpdf in the current folder is not returned for any relative PATH.
  const planted = fs.mkdtempSync(path.join(dir, 'cwd-'));
  fs.mkdirSync(path.join(planted, 'bin'));
  for (const rel of ['qpdf', path.join('bin', 'qpdf')]) { fs.writeFileSync(path.join(planted, rel), '#!/bin/sh\nexit 0\n'); fs.chmodSync(path.join(planted, rel), 0o755); }
  const before = process.cwd();
  process.chdir(planted);
  try {
    for (const P of ['.', './', 'bin', '']) assert.equal(qpdfBinary({ env: { PATH: P }, fs: { accessSync: (p, m) => { if (!path.isAbsolute(p) || p.startsWith(planted)) return fs.accessSync(p, m); throw new Error('no'); } } }) , null, `real cwd PATH=${JSON.stringify(P)}`);
    // An absolute PATH folder holding an executable qpdf is still found (real accessSync).
    const found = qpdfBinary({ env: { PATH: `${planted}${path.delimiter}.` }, fs: { accessSync: (p, m) => { if (p.startsWith('/opt/homebrew') || p.startsWith('/usr/local')) throw new Error('no'); return fs.accessSync(p, m); } } });
    assert.equal(found, path.join(planted, 'qpdf'));
  } finally { process.chdir(before); }
}
// QPDF_BIN must be absolute: a relative value is ignored (even if it is executable from here) and the next candidate is used.
{
  const f = fakeFs(['qpdf', './qpdf', 'bin/qpdf', '/opt/homebrew/bin/qpdf']);
  for (const rel of ['qpdf', './qpdf', 'bin/qpdf']) assert.equal(qpdfBinary({ env: { QPDF_BIN: rel, PATH: '' }, fs: f }), '/opt/homebrew/bin/qpdf', `QPDF_BIN=${rel}`);
  assert.deepEqual(f.seen.filter((p) => !path.isAbsolute(p)), []);
}

// annotatePdf with no qpdf: the one-line install message, and nothing is run.
let ran = 0;
const runner = async () => { ran++; return { err: null, stdout: '', stderr: '' }; };
await assert.rejects(
  annotatePdf({ source: path.join(dir, 'x.pdf'), out: path.join(dir, 'y.pdf'), notes: [{ page: 1, x: 0.1, y: 0.1, text: 'a' }], runner, locate: () => null }),
  (e) => e.message === 'qpdf is not installed. Install it with: brew install qpdf' && !e.message.includes('\n'));
assert.equal(ran, 0);

// No shell string: the runner gets the binary path and an args ARRAY (and the module uses execFile, never exec/shell).
{
  const calls = [];
  const rec = async (cmd, args) => { calls.push([cmd, args]); return { err: new Error('stop'), stdout: '', stderr: 'stop' }; };
  fs.writeFileSync(path.join(dir, 'x.pdf'), '%PDF-1.4\n');
  await annotatePdf({ source: path.join(dir, 'x.pdf'), out: path.join(dir, 'y.pdf'), notes: [{ page: 1, x: 0.1, y: 0.1, text: 'a' }], runner: rec, locate: () => fake }).catch(() => {});
  assert.ok(calls.length >= 1);
  for (const [cmd, args] of calls) { assert.equal(cmd, fake); assert.ok(Array.isArray(args)); }
  const src = fs.readFileSync(new URL('../annotate.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /shell\s*:\s*true/);
  assert.doesNotMatch(src, /\bexecSync\b|\bspawnSync\b|\bspawn\(|(?<![.\w])exec\(/);
  assert.match(src, /execFile\(cmd, args/);
}
fs.rmSync(dir, { recursive: true, force: true });
console.log('qpdfpath: ok');
