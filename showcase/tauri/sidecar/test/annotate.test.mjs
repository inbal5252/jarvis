// annotate_copy: a note-written COPY of a PDF. Name rules, never overwriting, unsupported types, bad notes, checkWrite on the
// output, and (where qpdf is installed) a real annotated copy of a small fixture PDF. Opening in Preview needs the Mac.
import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { annotatedName, annotatePdf, checkNotes, findQpdf } from '../annotate.mjs';
import { createTools } from '../tools.mjs';
import { makePdf } from './pdffixture.mjs';

// Copy name rules: "<name> (annotated).<ext>", then a number, next to the source.
{
  const have = new Set();
  const ex = (p) => have.has(p);
  assert.equal(annotatedName('/a/b/Report.pdf', ex), '/a/b/Report (annotated).pdf');
  have.add('/a/b/Report (annotated).pdf');
  assert.equal(annotatedName('/a/b/Report.pdf', ex), '/a/b/Report (annotated 2).pdf');
  have.add('/a/b/Report (annotated 2).pdf');
  assert.equal(annotatedName('/a/b/Report.pdf', ex), '/a/b/Report (annotated 3).pdf');
  assert.equal(annotatedName('/a/b/My.File.PDF', () => false), '/a/b/My.File (annotated).PDF');
}
// Notes out of range or malformed are rejected with a reason.
assert.match(checkNotes([{ page: 3, x: 0.1, y: 0.1, text: 'a' }], 2).error, /page 3.*2 pages/);
assert.match(checkNotes([{ page: 0, x: 0.1, y: 0.1, text: 'a' }], 2).error, /page 0/);
assert.match(checkNotes([{ x: 1.5, y: 0.1, text: 'a' }], 2).error, /x must be a fraction/);
assert.match(checkNotes([{ x: 0.5, y: -1, text: 'a' }], 2).error, /y must be/);
assert.match(checkNotes([{ x: 0.5, y: 0.5, text: '  ' }], 2).error, /no text/);
assert.match(checkNotes([{ x: 0.5, y: 0.5, text: 'a', kind: 'stamp' }], 2).error, /kind/);
assert.match(checkNotes([], 2).error, /no notes/);
assert.match(checkNotes([{ x: 0.5, y: 0.5, text: 'a'.repeat(1001) }], 2).error, /longer than 1000/);
assert.match(checkNotes(Array.from({ length: 41 }, () => ({ x: 0.5, y: 0.5, text: 'a' })), 2).error, /at most 40/);
assert.match(checkNotes([{ page: 1.5, x: 0.5, y: 0.5, text: 'a' }], 2).error, /page 1.5/);
assert.deepEqual(checkNotes([{ x: 0.5, y: 0.5, text: 'a' }], 1).notes, [{ page: 1, x: 0.5, y: 0.5, kind: 'text', text: 'a' }]);

const noop = async () => {};
const base = { allowActions: () => true, ui: () => {}, ask: async () => null, openUrl: noop, onCommitments: noop, showList: noop, fmtWhen: String, commitmentsText: () => '', userName: 'Test' };
// Under the home folder (checkWrite only allows files there, and on macOS os.tmpdir() is /var/folders, outside it).
const dir = fs.mkdtempSync(path.join(os.homedir(), 'roamies-annotate-test-'));
process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true })); // also when an assertion fails
const { tools } = createTools({ ...base, workdir: dir });
const tool = tools.find((t) => t.name === 'annotate_copy');
assert.ok(tool, 'annotate_copy is a tool');
const note = { x: 0.2, y: 0.2, text: 'Look at this' };

// Unsupported types say so plainly and change nothing.
fs.writeFileSync(path.join(dir, 'a.png'), 'x');
fs.writeFileSync(path.join(dir, 'a.docx'), 'x');
await assert.rejects(tool.execute({ source: path.join(dir, 'a.png'), notes: [note] }, {}), /only write on PDF/);
await assert.rejects(tool.execute({ source: path.join(dir, 'a.docx'), notes: [note] }, {}), /only write on PDF/);
assert.deepEqual(fs.readdirSync(dir).sort(), ['a.docx', 'a.png']);
// A source that is a secret is refused by checkRead; an output outside the user's folders is refused by checkWrite.
await assert.rejects(tool.execute({ source: '~/.ssh/id_rsa.pdf', notes: [note] }, {}), /Blocked for safety/);
await assert.rejects(tool.execute({ source: '/var/lib/nowhere/x.pdf', notes: [note] }, {}), /Blocked for safety.*only write files inside your home/);
// Actions switched off.
await assert.rejects(createTools({ ...base, allowActions: () => false, workdir: dir }).tools.find((t) => t.name === 'annotate_copy').execute({ source: 'x.pdf', notes: [note] }, {}), /switched off/);
// Missing file.
await assert.rejects(tool.execute({ source: path.join(dir, 'gone.pdf'), notes: [note] }, {}), /no file at/);

// No qpdf: an honest, actionable message (runner that always fails).
await assert.rejects(annotatePdf({ source: path.join(dir, 'x.pdf'), out: path.join(dir, 'y.pdf'), notes: [note], runner: async () => ({ err: Object.assign(new Error('nope'), { code: 'ENOENT' }), stdout: '', stderr: '' }) }), /needs qpdf.*brew install qpdf/);

if (!(await findQpdf())) console.log('annotate: real-PDF checks skipped (qpdf is not installed here; they need the Mac with qpdf)');
else {
  const src = path.join(dir, 'Report.pdf');
  const bytes = makePdf(2);
  fs.writeFileSync(src, bytes);
  const r = await tool.execute({ source: src, notes: [{ page: 2, ...note }, { x: 0.1, y: 0.5, text: 'key line', kind: 'highlight' }, { page: 1, x: 0.5, y: 0.8, text: 'long '.repeat(60) }] }, {});
  const out = path.join(dir, 'Report (annotated).pdf');
  assert.match(r, /Made .*Report \(annotated\)\.pdf: 3 notes on a 2-page PDF\. The original is untouched\./);
  assert.ok(fs.existsSync(out));
  assert.ok(fs.readFileSync(src).equals(bytes), 'the original is byte-for-byte unchanged');
  const q = (args) => spawnSync('qpdf', args, { encoding: 'latin1' });
  assert.equal(q(['--check', out]).status, 0);
  assert.equal(q(['--show-npages', out]).stdout.trim(), '2');
  const dump = q(['--qdf', '--object-streams=disable', out, '-']).stdout;
  assert.equal((dump.match(/\/Subtype \/FreeText/g) ?? []).length, 2);
  assert.equal((dump.match(/\/Subtype \/Highlight/g) ?? []).length, 1);
  assert.match(dump, /Look at this/);
  // A second run never overwrites: a numbered copy, the first untouched.
  const first = fs.readFileSync(out);
  const r2 = await tool.execute({ source: src, notes: [note] }, {});
  assert.match(r2, /Report \(annotated 2\)\.pdf: 1 note on a 2-page PDF/);
  assert.ok(fs.readFileSync(out).equals(first));
  // Out-of-range page: rejected, and no file made.
  const before = fs.readdirSync(dir).length;
  await assert.rejects(tool.execute({ source: src, notes: [{ page: 5, ...note }] }, {}), /page 5.*2 pages/);
  assert.equal(fs.readdirSync(dir).length, before);
  // An existing annotation list on a page is extended (annotate the annotated copy).
  await tool.execute({ source: out, notes: [{ page: 2, x: 0.6, y: 0.6, text: 'more' }] }, {});
  const again = q(['--qdf', '--object-streams=disable', path.join(dir, 'Report (annotated) (annotated).pdf'), '-']).stdout;
  assert.equal((again.match(/\/Subtype \/FreeText/g) ?? []).length, 3);
  // Latin-1 only: other characters become "?" and are counted.
  const r3 = await tool.execute({ source: src, notes: [{ x: 0.1, y: 0.1, text: 'café 日本' }] }, {});
  assert.match(r3, /2 characters outside basic Latin became "\?"/);
  // A file that appears at the chosen name while qpdf works is never overwritten, and the message has no temp path.
  {
    const target = path.join(dir, 'Race (annotated).pdf');
    fs.writeFileSync(path.join(dir, 'Race.pdf'), bytes);
    let calls = 0;
    const runner = (cmd, args) => { if (args[0] === '--show-npages' && /out\.pdf$/.test(args[1])) fs.writeFileSync(target, 'someone else'); calls++; return new Promise((res) => execFile(cmd, args, (err, stdout, stderr) => res({ err, stdout: String(stdout), stderr: String(stderr) }))); };
    await assert.rejects(annotatePdf({ source: path.join(dir, 'Race.pdf'), out: target, notes: [note], runner }), (e) => /appeared while I was working, so I did not overwrite it/.test(e.message) && !/annotate-|tmp/.test(e.message));
    assert.equal(fs.readFileSync(target, 'utf8'), 'someone else');
    assert.ok(calls > 0);
  }
  // Not a PDF with a .pdf name.
  fs.writeFileSync(path.join(dir, 'bad.pdf'), 'not a pdf');
  await assert.rejects(tool.execute({ source: path.join(dir, 'bad.pdf'), notes: [note] }, {}), /couldn't read that PDF/);
}
fs.rmSync(dir, { recursive: true, force: true });
console.log('annotate: ok');
