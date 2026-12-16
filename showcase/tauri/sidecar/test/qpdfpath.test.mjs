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
