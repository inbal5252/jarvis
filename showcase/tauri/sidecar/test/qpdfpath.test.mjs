// qpdf lookup: the app is started from Finder / the menu bar, so PATH may lack Homebrew. qpdfBinary() checks
// QPDF_BIN, /opt/homebrew/bin/qpdf, /usr/local/bin/qpdf, then PATH, with fs.accessSync(X_OK). Never runs real qpdf.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { annotatePdf, qpdfBinary } from '../annotate.mjs';
import { makePdf } from './pdffixture.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qpdfpath-'));
try {
const fake = path.join(dir, 'fake-qpdf');
fs.writeFileSync(fake, '#!/bin/sh\nexit 0\n');
fs.chmodSync(fake, 0o755);
const plain = path.join(dir, 'not-exec');
fs.writeFileSync(plain, 'x');
fs.chmodSync(plain, 0o644);

// Fake accessSync: only the listed paths are executable; every call is recorded.
const fakeFs = (ok, dirs = []) => { const seen = []; return { seen, accessSync(p, mode) { seen.push(p); assert.equal(mode, fs.constants.X_OK); if (!ok.includes(p)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); }, statSync(p) { seen.push(p); if (!ok.includes(p)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); return { isFile: () => !dirs.includes(p) }; } }; };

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
    for (const P of ['.', './', 'bin', '']) assert.equal(qpdfBinary({ env: { PATH: P }, fs: { accessSync: (p, m) => { if (!path.isAbsolute(p) || p.startsWith(planted)) return fs.accessSync(p, m); throw new Error('no'); }, statSync: (p) => fs.statSync(p) } }) , null, `real cwd PATH=${JSON.stringify(P)}`);
    // An absolute PATH folder holding an executable qpdf is still found (real accessSync).
    const found = qpdfBinary({ env: { PATH: `${planted}${path.delimiter}.` }, fs: { accessSync: (p, m) => { if (p.startsWith('/opt/homebrew') || p.startsWith('/usr/local')) throw new Error('no'); return fs.accessSync(p, m); }, statSync: (p) => fs.statSync(p) } });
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

// A directory passes access(X_OK) but is not a program: QPDF_BIN = a directory, or a folder named qpdf in a PATH folder, is skipped.
{
  const f = fakeFs(['/some/dir', '/opt/homebrew/bin/qpdf'], ['/some/dir']);
  assert.equal(qpdfBinary({ env: { QPDF_BIN: '/some/dir', PATH: '' }, fs: f }), '/opt/homebrew/bin/qpdf');
  const g = fakeFs(['/a/qpdf', '/b/qpdf'], ['/a/qpdf']);
  assert.equal(qpdfBinary({ env: { PATH: `/a${path.delimiter}/b` }, fs: g }), '/b/qpdf');
  // Real filesystem.
  const realDir = fs.mkdtempSync(path.join(dir, 'realdir-'));
  const notHome = { accessSync: (p, m) => { if (p.startsWith('/opt/homebrew') || p.startsWith('/usr/local')) throw new Error('no'); return fs.accessSync(p, m); }, statSync: (p) => fs.statSync(p) };
  assert.equal(qpdfBinary({ env: { QPDF_BIN: realDir, PATH: '' }, fs: notHome }), null);
  const p1 = fs.mkdtempSync(path.join(dir, 'p1-')), p2 = fs.mkdtempSync(path.join(dir, 'p2-'));
  fs.mkdirSync(path.join(p1, 'qpdf'), { mode: 0o755 });
  fs.writeFileSync(path.join(p2, 'qpdf'), '#!/bin/sh\nexit 0\n'); fs.chmodSync(path.join(p2, 'qpdf'), 0o755);
  assert.equal(qpdfBinary({ env: { PATH: `${p1}${path.delimiter}${p2}` }, fs: notHome }), path.join(p2, 'qpdf'));
}

// annotatePdf refuses a relative source or out (a name like -foo.pdf must never reach qpdf as an option).
{
  const never = async () => { throw new Error('runner must not run'); };
  const n = [{ page: 1, x: 0.1, y: 0.1, text: 'a' }];
  await assert.rejects(annotatePdf({ source: '-foo.pdf', out: path.join(dir, 'o.pdf'), notes: n, runner: never, locate: () => fake }), /absolute/);
  await assert.rejects(annotatePdf({ source: path.join(dir, 'x.pdf'), out: 'o.pdf', notes: n, runner: never, locate: () => fake }), /absolute/);
}

// fix-qdf: found next to the qpdf that the lookup returned, run by absolute path; skipped when absent. Never a bare name.
{
  const src = fs.readFileSync(new URL('../annotate.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /execFile\(\s*['"`]/, 'a bare-name execFile(\'...\' is back');
  assert.doesNotMatch(src, /['"`]fix-qdf['"`]\s*,\s*\[/, 'fix-qdf must not be run by bare name');
  const real = ['/usr/bin/qpdf', '/opt/homebrew/bin/qpdf', '/usr/local/bin/qpdf'].find((p) => fs.existsSync(p));
  const realFix = ['/usr/bin/fix-qdf', '/opt/homebrew/bin/fix-qdf', '/usr/local/bin/fix-qdf'].find((p) => fs.existsSync(p));
  if (!real || !realFix) console.log('qpdfpath: fix-qdf end-to-end check skipped (needs real qpdf and fix-qdf)');
  else {
    const bin = fs.mkdtempSync(path.join(dir, 'bin-'));
    fs.symlinkSync(real, path.join(bin, 'qpdf'));
    const src1 = path.join(dir, 'in.pdf'); fs.writeFileSync(src1, makePdf(1));
    const note = [{ page: 1, x: 0.1, y: 0.1, text: 'a' }];
    const exec = (cmd, args) => new Promise((res) => execFile(cmd, args, (err, stdout, stderr) => res({ err, stdout: String(stdout), stderr: String(stderr) })));
    // Absent: the step is skipped, qpdf rebuilds the xref itself.
    let fixCalls = [];
    const fixer = async (cmd, args, input) => { fixCalls.push(cmd); return { err: new Error('stub'), stdout: Buffer.alloc(0) }; };
    await annotatePdf({ source: src1, out: path.join(dir, 'o1.pdf'), notes: note, runner: exec, locate: () => path.join(bin, 'qpdf'), fixRunner: fixer });
    assert.deepEqual(fixCalls, []);
    // Present next to qpdf: runner gets an absolute path inside that folder.
    fs.symlinkSync(realFix, path.join(bin, 'fix-qdf'));
    await annotatePdf({ source: src1, out: path.join(dir, 'o2.pdf'), notes: note, runner: exec, locate: () => path.join(bin, 'qpdf'), fixRunner: fixer });
    assert.equal(fixCalls.length, 1);
    assert.ok(path.isAbsolute(fixCalls[0]));
    assert.equal(fixCalls[0], path.join(bin, 'fix-qdf'));
    // Present but not executable, or a directory: skipped.
    fs.rmSync(path.join(bin, 'fix-qdf')); fs.mkdirSync(path.join(bin, 'fix-qdf'));
    fixCalls = [];
    await annotatePdf({ source: src1, out: path.join(dir, 'o3.pdf'), notes: note, runner: exec, locate: () => path.join(bin, 'qpdf'), fixRunner: fixer });
    assert.deepEqual(fixCalls, []);
  }
}
console.log('qpdfpath: ok');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
