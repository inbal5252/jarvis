// A local, searchable knowledge base: what the user asked to remember, plus folders they asked to index.
// Nothing gets in except through remember() (the explicit "remember" or the approved memory path) and indexFolder()
// (an explicit request, read-only on the folder). Items live in knowledge.jsonl, their embeddings in embeddings.jsonl, both
// private (0600) under the given dir. Search is keyword, semantic (embed injected) or auto (semantic, else keyword);
// when meaning isn't available it says so. The Gemini embedder sends the key in a header, never in a URL, never logged.
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BLOCK, checkRead } from './safety.mjs';
import { GEMINI_API } from './gemini.mjs';

const ITEMS = 'knowledge.jsonl', VECS = 'embeddings.jsonl';
export const MAX_ITEMS = 5000, MAX_BYTES = 25 * 1024 * 1024;
const CHUNK = 1500, MAX_CHUNKS_PER_FILE = 20, EMBED_BATCH = 50, LAZY_EMBED_CAP = 100, TEXT_CAP = 4000;
export const FALLBACK_NOTE = "I couldn't search by meaning just now, so this is a keyword search.";

const STOP = new Set('the a an and or but to of in on at for with is are was were be it this that my me i you your his her its our their what how when where why can do does about from have has had will would should could not no yes so if then than'.split(' '));
export const wordsOf = (t) => [...new Set(String(t ?? '').toLowerCase().match(/[\p{L}\p{N}]{2,}/gu)?.filter((w) => !STOP.has(w)) ?? [])];
export function cosine(a, b) {
  let d = 0, x = 0, y = 0;
  for (let i = 0; i < a.length && i < b.length; i++) { d += a[i] * b[i]; x += a[i] * a[i]; y += b[i] * b[i]; }
  return x && y ? d / Math.sqrt(x * y) : 0;
}
/** Share of the query's words found in the text (0..1). */
export function keywordScore(queryWords, text) {
  if (!queryWords.length) return 0;
  const t = String(text ?? '').toLowerCase();
  let hit = 0; for (const w of queryWords) if (t.includes(w)) hit++;
  return hit / queryWords.length;
}
/** Results array tagged with how it was found: { mode, note? }. */
export const tagged = (hits, mode, note) => Object.assign(hits, { mode }, note ? { note } : {});
/** Visible from workspace `ws`: global items (no scope) and the workspace's own. No workspace asked → global only. */
export const visible = (itemWs, ws) => !itemWs || itemWs === ws;

/** Embeds texts with Gemini. The key is read per call by getKey() and sent only in the x-goog-api-key header. */
export function createGeminiEmbed({ getKey, fetchImpl = fetch, model = 'gemini-embedding-001', timeout = 6000, coolOffMs = 300_000, now = Date.now } = {}) {
  let downUntil = 0; // after a failure, skip the service for a while so a voice answer never waits on it twice
  return async function embed(texts) {
    if (now() < downUntil) throw new Error('the embedding service is paused after a failure');
    try { return await embedOnce(texts); } catch (e) { downUntil = now() + coolOffMs; throw e; }
  };
  async function embedOnce(texts) {
    const key = await getKey();
    if (!key) throw new Error('no Gemini key set');
    const out = [];
    for (let i = 0; i < texts.length; i += 100) {
      const batch = texts.slice(i, i + 100);
      let r;
      try {
        r = await fetchImpl(`${GEMINI_API}/models/${model}:batchEmbedContents`, {
          method: 'POST',
          headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
          body: JSON.stringify({ requests: batch.map((t) => ({ model: `models/${model}`, content: { parts: [{ text: String(t).slice(0, 8000) }] } })) }),
          signal: AbortSignal.timeout(timeout),
        });
      } catch { throw new Error('the embedding service could not be reached'); }
      if (r.status === 429) throw new Error('the embedding service is rate limited');
      if (!r.ok) throw new Error(`the embedding service answered ${r.status}`);
      const j = await r.json();
      const vs = (j.embeddings ?? []).map((e) => e.values);
      if (vs.length !== batch.length || vs.some((v) => !Array.isArray(v))) throw new Error('the embedding service sent something unexpected');
      out.push(...vs);
    }
    return out;
  };
}

const read = (file) => { try { return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }); } catch { return []; } };
// Atomic: a temp file in the same folder, then a rename, so a crash never leaves a half-written file.
const writeAll = (file, rows) => {
  const tmp = `${file}.${process.pid}.${randomBytes(3).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : ''), { mode: 0o600 });
  fs.renameSync(tmp, file);
};
const sizeOf = (file) => { try { return fs.statSync(file).size; } catch { return 0; } };
const inside = (p, root) => p === root || p.startsWith(root + path.sep);
const append = (file, rows) => { if (rows.length) fs.appendFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n') + '\n', { mode: 0o600 }); };

// Files never indexed: by name. (Paths are also checked with safety.mjs's checkRead, so its BLOCK tables apply.)
const SECRET_NAME = /(passw|secret|credential|token|private|\.pem$|\.key$|\.p12$|\.pfx$|\.keystore$|\.jks$|id_rsa|id_ed25519|\.kdbx$|\.env)/i;
const SECRET_BODY = /-----BEGIN [A-Z ]*PRIVATE KEY-----|\bAIza[0-9A-Za-z_-]{20,}|\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}|\bgh[pousr]_[A-Za-z0-9]{20,}|\bAKIA[0-9A-Z]{12,}|\bxox[abprs]-[A-Za-z0-9-]{10,}/;
const SKIP_DIR = new Set(['node_modules', 'Library', 'AppData', '.git']);

export function createKnowledge({ dir, embed = null, now = Date.now, home = os.homedir(), maxItems = MAX_ITEMS, maxBytes = MAX_BYTES } = {}) {
  const itemsFile = path.join(dir, ITEMS), vecsFile = path.join(dir, VECS);
  const ensure = () => fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const items = () => read(itemsFile);
  // Items are the truth. Embeddings whose item is gone (a crash between the two writes) are dropped here; items without
  // one are embedded again lazily by search.
  const vecs = () => {
    const have = new Set(items().map((r) => r.id)), all = read(vecsFile), keep = all.filter((r) => have.has(r.id));
    if (keep.length !== all.length) writeAll(vecsFile, keep);
    return new Map(keep.map((r) => [r.id, r.v]));
  };
  const full = (more = 0, extra = 0) => (items().length + more > maxItems ? `My memory is full (${maxItems} items). Forget some things or index a smaller folder.` : sizeOf(itemsFile) + extra > maxBytes ? 'My memory file is too big to add more. Forget some things first.' : null);
  const scope = (ws) => (ws && ws !== 'everyday' ? String(ws) : null);

  async function embedInto(list) {
    list=list.filter(r=>!r.localOnly); // best effort: stores embeddings for items that have none; one failure stops the attempt
    if (!embed || !list.length || sizeOf(vecsFile) >= maxBytes) return; // over the size cap: keyword search only
    try {
      for (let i = 0; i < list.length; i += EMBED_BATCH) {
        const batch = list.slice(i, i + EMBED_BATCH), v = await embed(batch.map((x) => x.text));
        const there = new Set(items().map((r) => r.id)); // it may have been forgotten meanwhile
        append(vecsFile, batch.map((x, j) => ({ id: x.id, v: v[j] })).filter((x) => there.has(x.id)));
      }
    } catch { /* stays without embeddings; keyword search still finds it */ }
  }

  function add(rows) {
    ensure();
    append(itemsFile, rows);
    return rows;
  }
  const row = ({ text, source, tags, id }, ws, maxText=TEXT_CAP) => ({ id: id ?? `k${randomBytes(4).toString('hex')}`, text: String(text).trim().slice(0, maxText), source: String(source ?? 'user'), ...(tags?.length ? { tags } : {}), ...(scope(ws) ? { ws: scope(ws) } : {}), at: now() });

  function drop(ids) {
    const gone = new Set(ids);
    const before = items();
    const keep = before.filter((r) => !gone.has(r.id));
    if (keep.length === before.length) return 0;
    ensure();
    writeAll(itemsFile, keep); // items first: a crash after this leaves only orphan embeddings, which loading drops
    writeAll(vecsFile, read(vecsFile).filter((r) => !gone.has(r.id)));
    return before.length - keep.length;
  }

  return {
    /** Stores one thing the user asked to keep. Returns its id. `item.id` lets a caller reuse its own id (a saved fact's). */
    async remember(item, { workspaceId, localOnly = false } = {}) {
      if (!String(item?.text ?? '').trim()) throw new Error('There is nothing to remember in that.');
      const previous=item.id?items().find(r=>r.id===item.id):null;
      const r0={...row(item,workspaceId,localOnly&&item.source==='note'?32000:TEXT_CAP),...(localOnly?{localOnly:true}:{})};
      const no=full(previous?0:1,JSON.stringify(r0).length+1-(previous?JSON.stringify(previous).length+1:0));
      if (no) return { ok: false, reason: no };
      if (item.id) drop([item.id]);
      const [r] = add([r0]);
      // He gets his "Noted" at once: what the search by meaning needs comes from the internet, and a slow line (six seconds, once twenty) is no reason to keep him waiting.
      if (localOnly) return r.id;
      let t; await Promise.race([embedInto([r]), new Promise((res) => { t = setTimeout(res, 200); })]); clearTimeout(t);
      return r.id;
    },
    /** Removes the item and its embedding. */
    async forget(id) { return drop([id]) > 0; },

    /** Items of one source (the quick notes are source 'note'), newest first: [{ id, text, source, tags, at }]. */
    async list({ source, limit = 200 } = {}) {
      return items().filter((r) => (!source || r.source === source)).sort((x, y) => y.at - x.at).slice(0, limit).map((r) => ({ id: r.id, text: r.text, source: r.source, tags: r.tags ?? [], at: r.at }));
    },

    async search(query, { mode = 'auto', workspaceId, limit = 8, source } = {}) {
      const pool = items().filter((r) => visible(r.ws, scope(workspaceId)) && (!source || r.source === source));
      const hit = (r, score) => ({ id: r.id, text: r.text, source: r.source, score, at: r.at });
      const byKeyword = (note) => {
        const q = wordsOf(query);
        const hits = pool.map((r) => [r, keywordScore(q, `${r.text} ${r.source} ${(r.tags ?? []).join(' ')}`)]).filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1] || b[0].at - a[0].at).slice(0, limit).map(([r, s]) => hit(r, s));
        return tagged(hits, 'keyword', note);
      };
      if (mode === 'keyword'||(pool.length&&pool.every(r=>r.localOnly))) return byKeyword();
      if (!embed) return byKeyword(mode === 'semantic' ? FALLBACK_NOTE : undefined);
      if (mode === 'auto') { const quick = byKeyword(); if (quick.length) return quick; } // a word match answers at once; search by meaning only when nothing matches
      try {
        let v = vecs();
        const missing = pool.filter((r) => !r.localOnly&&!v.has(r.id)).slice(0, LAZY_EMBED_CAP);
        if (missing.length) {
          const got = await embed(missing.map((r) => r.text));
          ensure(); append(vecsFile, missing.map((r, i) => ({ id: r.id, v: got[i] })));
          v = vecs();
        }
        const [qv] = await embed([String(query)]);
        const hits = pool.flatMap((r) => (v.has(r.id) ? [[r, cosine(qv, v.get(r.id))]] : [])).filter(([, s]) => s > 0.05).sort((a, b) => b[1] - a[1]).slice(0, limit).map(([r, s]) => hit(r, s));
        return tagged(hits, 'semantic');
      } catch {
        return byKeyword(FALLBACK_NOTE);
      }
    },

    /** Reads the text files under a folder into the knowledge base (read-only on the folder). → { indexed, skipped } */
    async indexFolder(folder, { maxFiles = 500, maxBytes = 2e6, workspaceId } = {}) {
      const top = checkRead(folder, home, { recursive: true });
      if (top.level === BLOCK) throw new Error(top.reason);
      // Only folders really inside the home folder: links and .. are resolved before the check.
      let root, realHome;
      try { root = fs.realpathSync(path.resolve(folder)); realHome = fs.realpathSync(home); } catch { throw new Error(`I can't read the folder ${folder}.`); }
      if (!(inside(path.resolve(folder), path.resolve(home)) || inside(path.resolve(folder), realHome)) || !inside(root, realHome)) throw new Error('I only index folders inside your home folder.');
      if (checkRead(root, home, { recursive: true }).level === BLOCK) throw new Error(checkRead(root, home, { recursive: true }).reason);
      let indexed = 0, skipped = 0, stopped = false;
      const fresh = [];
      const walk = (d) => {
        let entries;
        try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { skipped++; return; }
        for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
          if (stopped) return;
          const p = path.join(d, e.name);
          if (e.name.startsWith('.') || SKIP_DIR.has(e.name) || e.isSymbolicLink()) { skipped++; continue; }
          if (e.isDirectory()) { if (checkRead(p, home).level === BLOCK) skipped++; else walk(p); continue; }
          if (!e.isFile()) { skipped++; continue; }
          if (indexed >= maxFiles) { stopped = true; return; }
          if (SECRET_NAME.test(e.name) || checkRead(p, home).level === BLOCK) { skipped++; continue; }
          try {
            if (!inside(fs.realpathSync(p), root)) { skipped++; continue; }
            if (fs.statSync(p).size > maxBytes) { skipped++; continue; }
            const buf = fs.readFileSync(p);
            if (buf.subarray(0, 8000).includes(0)) { skipped++; continue; }
            const text = buf.toString('utf8');
            if (!text.trim() || SECRET_BODY.test(text)) { skipped++; continue; }
            const source = `file:${p}`;
            for (let i = 0, n = 0; i < text.length && n < MAX_CHUNKS_PER_FILE; i += CHUNK, n++) fresh.push(row({ text: text.slice(i, i + CHUNK), source }, workspaceId));
            indexed++;
          } catch { skipped++; }
        }
      };
      walk(root);
      const sources = new Set(fresh.map((r) => r.source));
      const old = items().filter((r) => sources.has(r.source)).map((r) => r.id);
      const no = fresh.length ? full(fresh.length - old.length, fresh.reduce((n, r) => n + JSON.stringify(r).length + 1, 0)) : null;
      if (no) return { ok: false, reason: no, indexed: 0, skipped };
      drop(old); // re-indexing replaces
      if (fresh.length) { add(fresh); await embedInto(fresh); }
      return { ok: true, indexed, skipped };
    },
  };
}
