// "Undo that": the last thing Jarvis did is put back, when it can be. Every change he makes is noted here with how to reverse it, or with the
// plain fact that it can't be. The last 15 things of the last 30 minutes, in memory.
// Files and lists he can get back for a day, also after a restart: `keep` is what is needed for that, kept in Data/undo.json and put back by `restore`.
import { tidy, clip } from './phrases.mjs';

const ASK = /^(?:undo(?: (?:that|it|this|the last (?:thing|one|step|change)(?: you did)?|what you (?:just )?did|your last (?:step|change|action)))?|take that back|put (?:it|that|them|everything) back(?: (?:how|the way|where) (?:it|they) (?:was|were))?|reverse that|change (?:it|that) back)$/i;
const MANY = /^undo (?:the )?last (\d{1,2}|two|three|four|five) (?:things|steps|changes)$/i, LIST = /^what (?:can|could) (?:you|i) undo$|^(?:show|list)(?: me)? what (?:you|i) can undo$/i, NUM = { two: 2, three: 3, four: 4, five: 5 };
export const isUndo = (said) => { const t = tidy(said); return ASK.test(t) || MANY.test(t) || LIST.test(t); };
export const KEEP_MS = 24 * 36e5, KEEP_MAX = 200_000;
export function createUndo({ now = Date.now, max = 15, ttlMs = 30 * 60_000, store = null, restore = null } = {}) {
  let list = [], read = !store;
  const save = () => { try { void Promise.resolve(store?.save({ list: list.filter((x) => x.keep).map(({ what, keep, at }) => ({ what, keep, at })) })).catch(() => {}); } catch { /* memory still has it */ } };
  // What was kept before a restart comes first: it is older than anything done since.
  const wake = () => { if (read) return; read = true; try { list = [...(store.load()?.list ?? []).filter((x) => x?.keep && now() - x.at < KEEP_MS).map((x) => ({ ...x, back: () => restore(x.keep) })), ...list]; } catch { /* nothing kept */ } };
  const fresh = () => { wake(); return (list = list.filter((x) => now() - x.at < (x.keep ? KEEP_MS : ttlMs)).slice(-max)); };
  const put = (x) => { fresh(); list.push({ ...x, at: now() }); fresh(); if (x.keep) save(); };
  return {
    /** what: "moved Chrome" (said after "Undone:"); back(): puts it back and returns a line to say, or throws. */
    push: (what, back, keep = null) => put({ what: clip(what, 120), back, ...(keep && restore && JSON.stringify(keep).length < KEEP_MAX ? { keep } : {}) }),
    /** Something that can't be taken back: "undo that" then says so, instead of undoing what came before it. */
    note: (what) => put({ what: clip(what, 120), back: null }),
    last: () => fresh().at(-1) ?? null,
    /** → the line to say, or null when there is nothing on the list. */
    async run(said = '') {
      const t = tidy(said), n = MANY.exec(t)?.[1];
      if (LIST.test(t)) { const l = fresh().filter((x) => x.back).slice(-5).reverse(); return l.length ? `I can take back, newest first: ${l.map((x) => x.what).join('; ')}.` : 'Nothing I did just now can be taken back.'; }
      if (n) { const out = []; for (let i = 0; i < Math.min(Number(NUM[n.toLowerCase()] ?? n), max) && fresh().at(-1); i++) { const before = list.length; out.push(await this.run()); if (list.length === before) break; } return out.join(' ') || null; }
      const x = fresh().at(-1); if (!x) return null;
      if (!x.back) return `The last thing I did was this: ${x.what}. That one can't be undone.`;
      list = list.filter((y) => y !== x); if (x.keep) save();
      try { return (await x.back()) || `Undone: ${x.what}.`; } catch (e) { return `I couldn't undo that (${x.what}): ${clip(e?.message ?? e, 140)}`; }
    },
  };
}
