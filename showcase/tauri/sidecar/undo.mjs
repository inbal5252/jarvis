// "Undo that": the last thing Jarvis did is put back, when it can be. Every change he makes is noted here with how to reverse it, or with the
// plain fact that it can't be. Memory only, the last 15 things of the last 30 minutes.
import { tidy, clip } from './phrases.mjs';

const ASK = /^(?:undo(?: (?:that|it|this|the last (?:thing|one|step|change)(?: you did)?|what you (?:just )?did|your last (?:step|change|action)))?|take that back|put (?:it|that|them|everything) back(?: (?:how|the way|where) (?:it|they) (?:was|were))?|reverse that|change (?:it|that) back)$/i;
export const isUndo = (said) => ASK.test(tidy(said));
export function createUndo({ now = Date.now, max = 15, ttlMs = 30 * 60_000 } = {}) {
  let list = [];
  const fresh = () => (list = list.filter((x) => now() - x.at < ttlMs).slice(-max));
  const put = (x) => { list.push({ ...x, at: now() }); fresh(); };
  return {
    /** what: "moved Chrome" (said after "Undone:"); back(): puts it back and returns a line to say, or throws. */
    push: (what, back) => put({ what: clip(what, 120), back }),
    /** Something that can't be taken back: "undo that" then says so, instead of undoing what came before it. */
    note: (what) => put({ what: clip(what, 120), back: null }),
    last: () => fresh().at(-1) ?? null,
    /** → the line to say, or null when there is nothing on the list. */
    async run() {
      const x = fresh().at(-1); if (!x) return null;
      if (!x.back) return `The last thing I did was this: ${x.what}. That one can't be undone.`;
      list = list.filter((y) => y !== x);
      try { return (await x.back()) || `Undone: ${x.what}.`; } catch (e) { return `I couldn't undo that (${x.what}): ${clip(e?.message ?? e, 140)}`; }
    },
  };
}
