// annotate_copy: writes notes (text or highlights) on a COPY of a PDF, never on the original. A PDF is edited as
// QDF text by qpdf (already the tool the Mac uses for PDFs; no npm dependency): new annotation objects are added to
// the pages, qpdf writes the result. Images are not supported here (no image library is a declared dependency).
import { execFile } from 'node:child_process';
import fs, { constants } from 'node:fs';
import { copyFile, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const exec = (cmd, args) => new Promise((res) => execFile(cmd, args, { maxBuffer: 64 << 20, timeout: 60_000, windowsHide: true }, (err, stdout, stderr) => res({ err, stdout: String(stdout), stderr: String(stderr) })));
export const SUPPORTED = /\.pdf$/i;
export const MAX_NOTES = 40;

/** "<name> (annotated).<ext>" next to the source; "(annotated 2)", "(annotated 3)" … when it exists. `exists(p)` → boolean. */
export function annotatedName(source, exists) {
  const dir = path.dirname(source), ext = path.extname(source), base = path.basename(source, ext);
  for (let n = 1; n < 1000; n++) {
    const p = path.join(dir, `${base} (annotated${n > 1 ? ` ${n}` : ''})${ext}`);
    if (!exists(p)) return p;
  }
  throw new Error('There are already hundreds of annotated copies of this file; tidy some away first.');
}

/** Checks the notes against a page count. Returns { notes } (page defaulted to 1) or { error } (honest text). */
export function checkNotes(notes, pageCount) {
  if (!Array.isArray(notes) || !notes.length) return { error: 'There are no notes to write.' };
  if (notes.length > MAX_NOTES) return { error: `That is ${notes.length} notes; I write at most ${MAX_NOTES} at a time.` };
  const out = [];
  for (const [i, n] of notes.entries()) {
    const tag = `Note ${i + 1}`;
    const page = n?.page ?? 1;
    if (!Number.isInteger(page) || page < 1 || page > pageCount) return { error: `${tag} is for page ${n?.page}, but the file has ${pageCount} page${pageCount === 1 ? '' : 's'}.` };
    for (const k of ['x', 'y']) if (typeof n?.[k] !== 'number' || !(n[k] >= 0 && n[k] <= 1)) return { error: `${tag}: ${k} must be a fraction of the page between 0 and 1.` };
    const kind = n.kind ?? 'text';
    if (!['text', 'highlight'].includes(kind)) return { error: `${tag}: kind must be "text" or "highlight".` };
    const text = String(n.text ?? '');
    if (text.length > 1000) return { error: `${tag} is longer than 1000 characters.` };
    if (kind === 'text' && !text.trim()) return { error: `${tag} has no text.` };
    out.push({ page, x: n.x, y: n.y, kind, text });
  }
  return { notes: out };
}

const num = (v) => String(Math.round(v * 100) / 100);
// PDF string: Latin-1 only (WinAnsi); anything else becomes "?" and is counted.
function pdfString(text, lost) {
  let s = '';
  for (const ch of String(text).replace(/\r?\n/g, ' ')) {
    const c = ch.codePointAt(0);
    if (c < 32 || c > 255) { s += '?'; if (c >= 256) lost.n++; continue; }
    s += ch === '(' || ch === ')' || ch === '\\' ? `\\${ch}` : ch;
  }
  return s;
}
function wrap(text, maxChars) {
  const lines = [];
  let line = '';
  for (const w of String(text).replace(/\s+/g, ' ').trim().split(' ')) {
    if (line && (line + ' ' + w).length > maxChars) { lines.push(line); line = w; } else line = line ? `${line} ${w}` : w;
  }
  if (line) lines.push(line);
  return lines.flatMap((l) => (l.length > maxChars ? l.match(new RegExp(`.{1,${maxChars}}`, 'g')) : [l]));
}

/** The PDF objects (as text) for one note on a page of size W x H. `first` is the first free object number, `font` the
 *  font object. Returns { objs: [text...], count } where the last object is the annotation itself. */
export function noteObjects(note, W, H, first, font, lost) {
  const size = 12, lead = 14, margin = 6;
  const x = Math.min(note.x * W, W - 20), top = H - note.y * H;
  const res = `<< /Font << /Helv ${font} 0 R >> /ExtGState << /G0 << /ca 0.4 /BM /Multiply >> >> >>`;
  const form = (w, h, body) => `<< /Type /XObject /Subtype /Form /BBox [0 0 ${num(w)} ${num(h)}] /Resources ${res} /Length ${body.length} >>\nstream\n${body}\nendstream`;
  if (note.kind === 'highlight') {
    const w = Math.max(0.2 * W, Math.min(W - x - 4, note.text.length * 6.5)), h = lead;
    const y0 = Math.max(0, top - h), x1 = x + w, y1 = y0 + h;
    const ap = form(w, h, `/G0 gs 1 1 0 rg 0 0 ${num(w)} ${num(h)} re f`);
    const annot = `<< /Type /Annot /Subtype /Highlight /Rect [${num(x)} ${num(y0)} ${num(x1)} ${num(y1)}] /QuadPoints [${num(x)} ${num(y1)} ${num(x1)} ${num(y1)} ${num(x)} ${num(y0)} ${num(x1)} ${num(y0)}] /C [1 1 0] /CA 0.4 /F 4 /Contents (${pdfString(note.text, lost)}) /AP << /N ${first} 0 R >> >>`;
    return { objs: [ap, annot] };
  }
  const maxChars = Math.max(8, Math.floor((W - x - 2 * margin - 4) / (size * 0.52)));
  const lines = wrap(note.text, maxChars);
  const w = Math.min(W - x - 4, Math.max(...lines.map((l) => l.length)) * size * 0.52 + 2 * margin), h = lines.length * lead + 2 * margin / 2;
  const y0 = Math.max(0, top - h);
  // First line Tj, the next ones T*.
  const parts = lines.map((l, i) => `${i ? 'T* ' : ''}(${pdfString(l, { n: 0 })}) Tj`);
  const stream = `BT /Helv ${size} Tf 0 0 0 rg ${lead} TL ${margin} ${num(h - lead + 3)} Td ${parts.join(' ')} ET`;
  const ap = form(w, h, `1 1 0.85 rg 0 0 ${num(w)} ${num(h)} re f ${stream}`);
  const annot = `<< /Type /Annot /Subtype /FreeText /Rect [${num(x)} ${num(y0)} ${num(x + w)} ${num(y0 + h)}] /Contents (${pdfString(note.text, lost)}) /DA (/Helv ${size} Tf 0 0 0 rg) /F 4 /AP << /N ${first} 0 R >> >>`;
  return { objs: [ap, annot] };
}

export const QPDF_MISSING = 'qpdf is not installed. Install it with: brew install qpdf';

/** Where qpdf is. Checked with fs.accessSync(X_OK), in order: $QPDF_BIN (if absolute and executable), /opt/homebrew/bin/qpdf (Apple Silicon),
 *  /usr/local/bin/qpdf (Intel), then 'qpdf' in the absolute PATH folders (relative and empty entries are skipped). A Finder / menu-bar launch often has no Homebrew in PATH.
 *  Returns the path, or null when it isn't installed. Runs nothing. `env` and `fs` are injectable for tests. */
export function qpdfBinary({ env = process.env, fs: fsx = fs } = {}) {
  const ok = (p) => { try { if (!fsx.statSync(p).isFile()) return false; fsx.accessSync(p, constants.X_OK); return true; } catch { return false; } };
  if (env.QPDF_BIN && path.isAbsolute(env.QPDF_BIN) && ok(env.QPDF_BIN)) return env.QPDF_BIN;
  for (const c of ['/opt/homebrew/bin/qpdf', '/usr/local/bin/qpdf']) if (ok(c)) return c;
  for (const d of String(env.PATH ?? '').split(path.delimiter)) {
    if (!path.isAbsolute(d)) continue; // '', '.', './', 'bin': never search the current folder
    const c = path.join(d, 'qpdf');
    if (ok(c)) return c;
  }
  return null;
}
export async function findQpdf() { return qpdfBinary(); }

/** fix-qdf lives next to qpdf (Homebrew installs both in one folder). Returns its absolute path when it is an executable file there, else null
 *  (the step is then skipped and qpdf rebuilds the xref itself). Never a bare name, so PATH and the current folder are not searched. */
export function fixQdfBinary(qpdfPath, { fs: fsx = fs } = {}) {
  if (!qpdfPath || !path.isAbsolute(qpdfPath)) return null;
  const p = path.join(path.dirname(qpdfPath), 'fix-qdf');
  try { if (!fsx.statSync(p).isFile()) return null; fsx.accessSync(p, constants.X_OK); return p; } catch { return null; }
}
const execStdin = (cmd, args, input) => new Promise((res) => { const c = execFile(cmd, args, { maxBuffer: 64 << 20, encoding: 'buffer', timeout: 60_000, windowsHide: true }, (err, stdout) => res({ err, stdout })); c.stdin?.on('error', () => {}); c.stdin?.end(input); });

const objRe = (n) => new RegExp(`(^|\\n)${n} 0 obj\\n`);
function objSpan(q, n) {
  const m = objRe(n).exec(q);
  if (!m) return null;
  const start = m.index + m[0].length, end = q.indexOf('\nendobj', start);
  return end < 0 ? null : { start, end };
}
function mediaBox(q, pageStart, pageEnd) {
  let at = { start: pageStart, end: pageEnd };
  for (let i = 0; i < 12 && at; i++) {
    const s = q.slice(at.start, at.end);
    const m = /\/MediaBox\s*\[([^\]]*)\]/.exec(s);
    if (m) { const v = m[1].trim().split(/\s+/).map(Number); if (v.length === 4 && v.every(Number.isFinite)) return v; }
    const p = /\/Parent\s+(\d+)\s+0\s+R/.exec(s);
    at = p ? objSpan(q, Number(p[1])) : null;
  }
  return [0, 0, 612, 792];
}

/** Writes `out` (a new file) as a copy of the PDF `source` with the notes on it. Never touches `source`.
 *  Returns { pages, notes, lost } or throws an Error with honest text. */
export async function annotatePdf({ source, out, notes, runner = exec, qpdf = null, locate = qpdfBinary, fixRunner = execStdin }) {
  if (!path.isAbsolute(String(source)) || !path.isAbsolute(String(out))) throw new Error('annotatePdf needs absolute source and out paths.');
  qpdf ??= locate();
  if (!qpdf) throw new Error(QPDF_MISSING);
  const dir = await mkdtemp(path.join(os.tmpdir(), 'annotate-'));
  try {
    const np = await runner(qpdf, ['--show-npages', source]);
    if (np.err) throw new Error(/password|encrypt/i.test(np.stderr) ? 'That PDF is password-protected, so I can\'t write on a copy of it.' : `I couldn't read that PDF (${np.stderr.trim().split('\n')[0] || 'it may be damaged'}).`);
    const pageCount = Number(np.stdout.trim());
    const checked = checkNotes(notes, pageCount);
    if (checked.error) throw new Error(checked.error);
    const qdf = path.join(dir, 'in.qdf');
    const r1 = await runner(qpdf, ['--qdf', '--object-streams=disable', '--stream-data=preserve', source, qdf]);
    if (r1.err && r1.err.code !== 3) throw new Error(`I couldn't prepare that PDF (${r1.stderr.trim().split('\n')[0] || 'qpdf failed'}).`);
    let q = await readFile(qdf, 'latin1');
    const size = Number(/\/Size\s+(\d+)/.exec(q.slice(q.lastIndexOf('trailer')))?.[1]);
    if (!Number.isInteger(size)) throw new Error('I couldn\'t read that PDF\'s structure, so I left it alone.');
    let next = size;
    const lost = { n: 0 };
    const font = next++;
    const added = [`${font} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n`];
    const byPage = new Map();
    for (const n of checked.notes) { if (!byPage.has(n.page)) byPage.set(n.page, []); byPage.get(n.page).push(n); }
    const edits = []; // { at, text } insertions into q, applied back to front
    for (const [page, list] of byPage) {
      const mark = q.indexOf(`%% Page ${page}\n`);
      const head = mark < 0 ? null : /(\d+) 0 obj\n/.exec(q.slice(mark, mark + 200));
      const span = head ? objSpan(q, Number(head[1])) : null;
      if (!span) throw new Error(`I couldn't find page ${page} inside that PDF.`);
      const pageText = q.slice(span.start, span.end);
      if (/\/Rotate\s+(?!0\b)-?\d+/.test(pageText)) throw new Error(`Page ${page} is rotated, and I can't place notes on rotated pages yet.`);
      const [x0, y0, x1, y1] = mediaBox(q, span.start, span.end);
      const refs = [];
      for (const note of list) {
        const first = next;
        const { objs } = noteObjects({ ...note }, x1 - x0, y1 - y0, first, font, lost);
        // Move the box to the page's own origin.
        const shifted = x0 || y0 ? objs.map((o) => o.replace(/\/Rect \[([^\]]*)\]/, (_, v) => { const a = v.split(' ').map(Number); return `/Rect [${num(a[0] + x0)} ${num(a[1] + y0)} ${num(a[2] + x0)} ${num(a[3] + y0)}]`; }).replace(/\/QuadPoints \[([^\]]*)\]/, (_, v) => `/QuadPoints [${v.split(' ').map(Number).map((a, i) => num(a + (i % 2 ? y0 : x0))).join(' ')}]`)) : objs;
        shifted.forEach((o) => { added.push(`${next++} 0 obj\n${o}\nendobj\n`); });
        refs.push(`${next - 1} 0 R`);
      }
      const inline = /\/Annots\s*\[/.exec(pageText), indirect = /\/Annots\s+(\d+)\s+0\s+R/.exec(pageText);
      if (inline) edits.push({ at: span.start + inline.index + inline[0].length, text: ` ${refs.join(' ')} ` });
      else if (indirect) {
        const a = objSpan(q, Number(indirect[1]));
        const br = a ? q.slice(a.start, a.end).indexOf('[') : -1;
        if (br < 0) throw new Error(`Page ${page} has a notes list I can't extend, so I left the file alone.`);
        edits.push({ at: a.start + br + 1, text: ` ${refs.join(' ')} ` });
      } else {
        const d = pageText.indexOf('<<');
        edits.push({ at: span.start + d + 2, text: ` /Annots [ ${refs.join(' ')} ] ` });
      }
    }
    const tail = q.lastIndexOf('\nxref\n');
    if (tail < 0) throw new Error('I couldn\'t read that PDF\'s structure, so I left it alone.');
    edits.push({ at: tail + 1, text: added.join('') });
    for (const e of edits.sort((a, b) => b.at - a.at)) q = q.slice(0, e.at) + e.text + q.slice(e.at);
    q = q.replace(/(\/Size\s+)\d+(?![\s\S]*\/Size)/, `$1${next}`);
    const edited = path.join(dir, 'edited.qdf'), fixed = path.join(dir, 'fixed.qdf'), result = path.join(dir, 'out.pdf');
    await writeFile(edited, q, 'latin1');
    // fix-qdf rewrites lengths and the xref table when it's there; otherwise qpdf rebuilds the table itself (exit 3 = warnings).
    let from = edited;
    const fixBin = fixQdfBinary(qpdf);
    const fx = fixBin ? await fixRunner(fixBin, [], q.length ? Buffer.from(q, 'latin1') : '') : { err: new Error('no fix-qdf'), stdout: null };
    if (!fx.err && fx.stdout?.length) { await writeFile(fixed, fx.stdout); from = fixed; }
    const r2 = await runner(qpdf, [from, result]);
    if (r2.err && r2.err.code !== 3) throw new Error(`I couldn't save the annotated copy (${r2.stderr.trim().split('\n')[0] || 'qpdf failed'}).`);
    const chk = await runner(qpdf, ['--show-npages', result]);
    if (chk.err || Number(chk.stdout.trim()) !== pageCount) throw new Error('The annotated copy did not come out right, so I did not keep it.');
    try {
      await copyFile(result, out, constants.COPYFILE_EXCL); // never overwrites
    } catch (e) {
      // Plain words only: no temp path, and nothing of the other file touched.
      throw new Error(e?.code === 'EEXIST' ? 'A file with that name appeared while I was working, so I did not overwrite it. Ask again and I will pick the next free name.' : `I couldn't save the annotated copy (${e?.code ?? 'write failed'}).`);
    }
    return { pages: pageCount, notes: checked.notes.length, lost: lost.n, bytes: (await stat(out)).size };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
