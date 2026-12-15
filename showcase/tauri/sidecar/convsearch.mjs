// Search of past conversations, by keyword or by meaning. It reads the saved sessions (normal chats and Gemini Live
// turns are the same files, see livehistory.mjs) through the injected readSessions(); it keeps no copy of them.
// Only what was said is searched (user and assistant text), not tool output. Embeddings of the same text are reused.
import { FALLBACK_NOTE, cosine, keywordScore, tagged, visible, wordsOf } from './knowledge.mjs';

const MAX_DOCS = 400, SNIPPET = 180;
const textOf = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.filter((p) => p?.type === 'text').map((p) => p.text ?? '').join(' ') : '');
const clean = (t) => t.replace(/^\s*\[[^\]\n]{4,80}\]\s*/, '').replace(/\s+/g, ' ').trim();

function snippetOf(text, words) {
  const low = text.toLowerCase();
  const at = Math.max(0, Math.min(...words.map((w) => low.indexOf(w)).filter((i) => i >= 0), text.length));
  const start = Math.max(0, at - 40), s = text.slice(start, start + SNIPPET);
  return `${start ? '…' : ''}${s}${start + SNIPPET < text.length ? '…' : ''}`;
}

export function createConvSearch({ readSessions, embed = null }) {
  const vecs = new Map(); // text → embedding

  async function docs(workspaceId) {
    const ws = workspaceId && workspaceId !== 'everyday' ? workspaceId : null;
    const out = [];
    for (const s of (await readSessions()) ?? []) {
      if (!visible(s.ws, ws)) continue;
      for (const m of s.messages ?? []) {
        if (m.role !== 'user' && m.role !== 'assistant') continue;
        const text = clean(textOf(m.content));
        if (text) out.push({ session: s.id, when: m.at ?? s.lastActiveAt ?? s.startedAt ?? 0, text });
      }
    }
    return out.sort((a, b) => b.when - a.when).slice(0, MAX_DOCS);
  }

  return {
    /** → [{ session, when, snippet }] best first, tagged with `.mode` ('keyword' | 'semantic') and `.note` when it fell back. */
    async search(query, { mode = 'auto', limit = 8, workspaceId } = {}) {
      const all = await docs(workspaceId);
      const q = wordsOf(query);
      const pick = (scored, m, note) => {
        const seen = new Set(), hits = [];
        for (const [d, sc] of scored.sort((a, b) => b[1] - a[1] || b[0].when - a[0].when)) {
          if (sc <= 0 || seen.has(d.session)) continue; // one hit per conversation
          seen.add(d.session);
          hits.push({ session: d.session, when: d.when, snippet: snippetOf(d.text, q) });
          if (hits.length >= limit) break;
        }
        return tagged(hits, m, note);
      };
      const byKeyword = (note) => pick(all.map((d) => [d, keywordScore(q, d.text)]), 'keyword', note);
      if (mode === 'keyword') return byKeyword();
      if (!embed) return byKeyword(mode === 'semantic' ? FALLBACK_NOTE : undefined);
      if (mode === 'auto') { const quick = byKeyword(); if (quick.length) return quick; }
      try {
        const need = [...new Set(all.map((d) => d.text).filter((t) => !vecs.has(t)))];
        if (need.length) { const v = await embed(need); need.forEach((t, i) => vecs.set(t, v[i])); }
        const [qv] = await embed([String(query)]);
        return pick(all.map((d) => [d, cosine(qv, vecs.get(d.text)) > 0.05 ? cosine(qv, vecs.get(d.text)) : 0]), 'semantic');
      } catch {
        return byKeyword(FALLBACK_NOTE);
      }
    },
  };
}
