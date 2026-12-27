// Real Word documents: write_file to a .docx turns the text (plain or light Markdown) into a simple page, and macOS's own textutil makes the
// Word file. The text he asked for is what goes in: headings, lists, bold, italic and links; no images, no macros. macOS only.
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const WORD = /\.docx$/i;
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const inline = (s) => esc(s).replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>').replace(/(^|[\s(])[*_]([^*_\n]+)[*_](?=[\s).,;:!?]|$)/g, '$1<i>$2</i>').replace(/`([^`\n]+)`/g, '<tt>$1</tt>').replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2">$1</a>');
const RTL = /[\u0590-\u08FF]/;
/** Plain text or light Markdown → the page textutil reads. */
export function toPage(text) {
  const out = []; let list = null, para = [];
  const dir = (s) => (RTL.test(s.slice(0, 40)) ? ' dir="rtl" style="text-align:right"' : ''), flush = () => { if (para.length) out.push(`<p${dir(para[0])}>${para.map(inline).join('<br>')}</p>`); para = []; }, end = () => { if (list) out.push(`</${list}>`); list = null; };
  for (const line of String(text).replace(/\r/g, '').split('\n')) {
    const h = /^(#{1,4})\s+(.+)$/.exec(line), li = /^\s*(?:([-*•])|\d+[.)])\s+(.+)$/.exec(line);
    if (h) { flush(); end(); out.push(`<h${h[1].length}${dir(h[2])}>${inline(h[2])}</h${h[1].length}>`); } else if (li) { flush(); const k = li[1] ? 'ul' : 'ol'; if (list !== k) { end(); out.push(`<${k}>`); list = k; } out.push(`<li${dir(li[2])}>${inline(li[2])}</li>`); } else if (!line.trim()) { flush(); end(); } else { end(); para.push(line.trim()); }
  }
  flush(); end();
  return `<!doctype html><html><head><meta charset="utf-8"><style>body{font:12pt Calibri,Arial;line-height:1.35}h1{font-size:20pt}h2{font-size:15pt}h3,h4{font-size:12.5pt}</style></head><body>${out.join('\n')}</body></html>`;
}
/** Writes the Word file and checks that it is one. → bytes */
export async function writeWord(file, text, { run = (args) => new Promise((res, rej) => execFile('/usr/bin/textutil', args, { timeout: 30_000 }, (e) => (e ? rej(e) : res()))) } = {}) {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'jarvis-word-')), page = path.join(tmp, 'page.html'), made = path.join(tmp, 'page.docx');
  try {
    await fs.writeFile(page, toPage(text)); await run(['-convert', 'docx', '-encoding', 'UTF-8', '-inputencoding', 'UTF-8', '-output', made, page]);
    const b = await fs.readFile(made); if (b.length < 500 || b.toString('latin1', 0, 2) !== 'PK') throw new Error('not a Word file');
    await fs.writeFile(file, b); return b.length;
  } catch { throw new Error('I could not make the Word file on this Mac, so nothing was saved. A Markdown or HTML version would work.'); } finally { await fs.rm(tmp, { recursive: true, force: true }).catch(() => {}); }
}
