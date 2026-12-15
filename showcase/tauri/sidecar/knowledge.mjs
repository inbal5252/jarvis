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
export function createGeminiEmbed({ getKey, fetchImpl = fetch, model = 'gemini-embedding-001', timeout = 15000 } = {}) {
  return async function embed(texts) {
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
const writeAll = (file, rows) => { fs.writeFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : ''), { mode: 0o600 }); fs.chmodSync(file, 0o600); };
const append = (file, rows) => { if (rows.length) fs.appendFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n') + '\n', { mode: 0o600 }); };

// Files never indexed: by name. (Paths are also checked with safety.mjs's checkRead, so its BLOCK tables apply.)
const SECRET_NAME = /(passw|secret|credential|token|private|\.pem$|\.key$|\.p12$|\.pfx$|\.keystore$|\.jks$|id_rsa|id_ed25519|\.kdbx$|\.env)/i;
const SECRET_BODY = /-----BEGIN [A-Z ]*PRIVATE KEY-----|\bAIza[0-9A-Za-z_-]{20,}|\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}|\bgh[pousr]_[A-Za-z0-9]{20,}|\bAKIA[0-9A-Z]{12,}|\bxox[abprs]-[A-Za-z0-9-]{10,}/;
const SKIP_DIR = new Set(['node_modules', 'Library', 'AppData', '.git']);

export function createKnowledge({ dir, embed = null, now = Date.now, home = os.homedir() } = {}) {
  const itemsFile = path.join(dir, ITEMS), vecsFile = path.join(dir, VECS);
  const ensure = () => fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const items = () => read(itemsFile);
  const vecs = () => new Map(read(vecsFile).map((r) => [r.id, r.v]));
  const scope = (ws) => (ws && ws !== 'everyday' ? String(ws) : null);

  async function embedInto(list) { // best effort: stores embeddings for items that have none; one failure stops the attempt
    if (!embed || !list.length) return;
    try {
      for (let i = 0; i < list.length; i += EMBED_BATCH) {
        const batch = list.slice(i, i + EMBED_BATCH), v = await embed(batch.map((x) => x.text));
        append(vecsFile, batch.map((x, j) => ({ id: x.id, v: v[j] })));
      }
    } catch { /* stays without embeddings; keyword search still finds it */ }
  }

  function add(rows) {
    ensure();
    append(itemsFile, rows);
    return rows;
  }
  const row = ({ text, source, tags, id }, ws) => ({ id: id ?? `k${randomBytes(4).toString('hex')}`, text: String(text).trim().slice(0, TEXT_CAP), source: String(source ?? 'user'), ...(tags?.length ? { tags } : {}), ...(scope(ws) ? { ws: scope(ws) } : {}), at: now() });

  function drop(ids) {
    const gone = new Set(ids);
    const before = items();
    const keep = before.filter((r) => !gone.has(r.id));
    if (keep.length === before.length) return 0;
    ensure();
    writeAll(itemsFile, keep);
    writeAll(vecsFile, read(vecsFile).filter((r) => !gone.has(r.id)));
    return before.length - keep.length;
  }

  return {
    /** Stores one thing the user asked to keep. Returns its id. `item.id` lets a caller reuse its own id (a saved fact's). */
    async remember(item, { workspaceId } = {}) {
      if (!String(item?.text ?? '').trim()) throw new Error('There is nothing to remember in that.');
      if (item.id) drop([item.id]);
      const [r] = add([row(item, workspaceId)]);
      await embedInto([r]);
      return r.id;
    },
    /** Removes the item and its embedding. */
    async forget(id) { return drop([id]) > 0; },

    async search(query, { mode = 'auto', workspaceId, limit = 8 } = {}) {
      const pool = items().filter((r) => visible(r.ws, scope(workspaceId)));
      const hit = (r, score) => ({ id: r.id, text: r.text, source: r.source, score });
      const byKeyword = (note) => {
        const q = wordsOf(query);
        const hits = pool.map((r) => [r, keywordScore(q, `${r.text} ${r.source} ${(r.tags ?? []).join(' ')}`)]).filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1] || b[0].at - a[0].at).slice(0, limit).map(([r, s]) => hit(r, s));
        return tagged(hits, 'keyword', note);
      };
      if (mode === 'keyword') return byKeyword();
      if (!embed) return byKeyword(mode === 'semantic' ? FALLBACK_NOTE : undefined);
      try {
        let v = vecs();
        const missing = pool.filter((r) => !v.has(r.id)).slice(0, LAZY_EMBED_CAP);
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
      walk(path.resolve(folder));
      const sources = new Set(fresh.map((r) => r.source));
      drop(items().filter((r) => sources.has(r.source)).map((r) => r.id)); // re-indexing replaces
      if (fresh.length) { add(fresh); await embedInto(fresh); }
      return { indexed, skipped };
    },
  };
}
