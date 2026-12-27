// Clips and songs from his iPhone's Photos and Files, sent through the phone app in pieces (a long video never has to fit in memory, and a broken connection goes on where it stopped).
// Only a paired phone gets here. A piece is added only where the last one ended; only films, pictures and sounds are taken; nothing that is there is ever written over.
import fs from 'node:fs/promises';
import path from 'node:path';

export const PIECE = 8 << 20, MOST = 4 * 1024 ** 3, SPARE = 3 * 1024 ** 3; export const MEDIA = /\.(?:mp4|mov|m4v|webm|mkv|avi|jpe?g|png|heic|webp|mp3|m4a|wav|aac|flac|aiff?|ogg)$/i;
const bad = (status, error, more = {}) => ({ ok: false, status, error, ...more });
export const safeName = (n) => { const b = path.basename(String(n ?? '').replace(/\\/g, '/')).normalize('NFC').replace(/[^\p{L}\p{M}\p{N} ._()-]+/gu, ' ').replace(/\s+/g, ' ').replace(/^[. ]+/, '').trim(), e = path.extname(b); return `${b.slice(0, b.length - e.length).slice(0, 80).trim() || 'clip'}${e.toLowerCase()}`; };
/** d: { dir, free() -> bytes, done(path), log } */
export function createClipsIn(d) {
  const going = new Map(), busy = new Set(), exists = (p) => fs.stat(p).then(() => true, () => false);
  /** One piece. → { ok, at: how much is here, done? } */
  async function take({ id, name, size, at }, data) {
    if (!/^[a-z0-9]{8,40}$/.test(String(id)) || !Number.isSafeInteger(size) || !Number.isSafeInteger(at) || size < 1 || at < 0) return bad(400, 'That did not arrive in one piece. Try again.'); const n = safeName(name); if (!MEDIA.test(n)) return bad(415, 'I take videos, photos and songs.'); if (size > MOST) return bad(413, 'That one is over 4 GB. Send a shorter part.'); if (busy.has(id)) return bad(409, 'One moment.', { at: going.get(id)?.at ?? 0 }); busy.add(id);
    try {
      const part = path.join(d.dir, `.${id}.part`); let g = going.get(id); if (!g) { await fs.mkdir(d.dir, { recursive: true }); const there = (await fs.stat(part).catch(() => null))?.size ?? 0; if (await d.free() < size - there + SPARE) return bad(507, 'Your Mac’s disk is too full for this one.'); g = { at: there }; going.set(id, g); }
      if (at !== g.at) return bad(409, 'Going on where it stopped.', { at: g.at }); if (at + data.length > size || (!data.length && size !== at)) return bad(400, 'That did not arrive in one piece. Try again.'); if (data.length) { const h = await fs.open(part, at ? 'r+' : 'w'); try { await h.write(data, 0, data.length, at); } finally { await h.close(); } g.at = at + data.length; } if (g.at < size) return { ok: true, at: g.at };
      const e = path.extname(n), b = path.basename(n, e); let to = path.join(d.dir, n); for (let i = 2; await exists(to); i++) to = path.join(d.dir, `${b} ${i}${e}`); await fs.rename(part, to); going.delete(id); d.log?.('clip_in', { mb: Math.round(size / 1e6), kind: e }); await d.done(to); return { ok: true, at: size, done: path.basename(to) };
    } finally { busy.delete(id); }
  }
  /** Pieces of a clip he never finished sending, after two days. */
  async function tidy(now = Date.now()) { for (const f of await fs.readdir(d.dir).catch(() => [])) if (/^\.[a-z0-9]{8,40}\.part$/.test(f)) { const p = path.join(d.dir, f), s = await fs.stat(p).catch(() => null); if (s && now - s.mtimeMs > 2 * 864e5) await fs.rm(p, { force: true }); } }
  return { take, tidy };
}
