// Flashcards that come back just before he forgets them. Made from a page, a file, a topic or his lesson notes; asked out loud with the quiz of study.mjs, on the Mac or the iPhone.
// Right: the card comes back later and later (1, 3, 7, 16 … days). Wrong: tomorrow. Fixed arithmetic, no model decides when.
import { clip, tidy } from './phrases.mjs';

const DAY = 864e5, LEAD = /^(?:(?:hey|ok|okay) )?(?:jarvis,? )?(?:(?:please|can you|could you) )*/i; export const MAX_CARDS = 1500, ROUND = 10;
export function parseCards(said) {
  const t = tidy(said).replace(/[’]/g, "'").replace(LEAD, '').replace(/[.!?]+$/, ''); let m;
  if ((m = /^(?:make|create|write|give)(?: me)?(?: (\d{1,2}))? flash ?cards(?: (?:about|on|from|for|of|out of) (.{2,120}))?$/i.exec(t)) || (m = /^turn (this(?: page| file| article| pdf)?) into flash ?cards$/i.exec(t)?.map((x, i, a) => (i === 2 ? a[1] : i === 1 ? undefined : x)) ) || (m = /^turn (this(?: page| file| article| pdf)?) into flash ?cards$/i.exec(t) && [t, undefined, 'this'])) return { do: 'make', n: m[1] ? Math.min(30, +m[1]) : 12, from: m[2] ?? 'this' };
  if (/^(?:review|practi[cs]e|go over|quiz me on|test me on|study)(?: me)?(?: with)? (?:my |the )?(?:flash ?)?cards$|^(?:let's |time to )?(?:review|study) (?:my )?flash ?cards$/i.test(t)) return { do: 'review' }; if ((m = /^(?:review|practi[cs]e|quiz me on|test me on|study) (?:my |the )?(.{2,50}?) (?:flash ?)?cards$/i.exec(t))) return { do: 'review', deck: m[1] };
  if (/^(?:how many|which|what|show|list)(?: me)?(?: my)? (?:flash ?cards?|decks)(?: (?:are|do i have))?(?: (?:due|for) today| due| do i have)?$/i.test(t)) return { do: 'list' }; if ((m = /^(?:delete|remove|forget) (?:the |my )?(.{2,50}?) (?:flash ?cards|deck)$/i.exec(t))) return { do: 'drop', deck: m[1] };
  if ((m = /^(?:add|make) a (?:flash ?)?card:? (.{3,200}?) (?:answer|=|means) (.{1,200})$/i.exec(t))) return { do: 'add', q: m[1], a: m[2] }; return null;
}
/** After an answer: how many days until the card is asked again. */
export function next(c, ok, now) { const e = Math.min(2.8, Math.max(1.3, (c.ease ?? 2.3) + (ok === 'yes' ? 0.08 : ok === 'partly' ? -0.12 : -0.25))); if (ok === 'no') return { ...c, ease: e, days: 1, right: 0, due: now + DAY * 0.8 }; const n = (c.right ?? 0) + 1, d = ok === 'partly' ? Math.max(1, Math.round((c.days ?? 0) * 1.1)) : n === 1 ? 1 : n === 2 ? 3 : n === 3 ? 7 : Math.round((c.days ?? 7) * e); return { ...c, ease: e, right: n, days: Math.min(365, d), due: now + d * DAY - DAY * 0.2 }; }
const same = (a, b) => { const f = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); return f(a) === f(b); };
/** d: { load, save, write(text, n) -> { title, questions } | null, material(from) -> { ok, text, say }, quiz(quiz, done) -> the first question, tell, changed } */
export function createFlashcards(d) {
  const now = d.now ?? Date.now, get = () => ({ decks: [], ...(d.load() ?? {}) }), put = async (v) => { await d.save(v); d.changed?.(); }, due = (k) => k.cards.filter((c) => c.due <= now()), all = () => get().decks, total = () => all().reduce((s, k) => s + due(k).length, 0), find = (q) => { const w = q.toLowerCase(); return all().find((k) => k.title.toLowerCase() === w) ?? all().find((k) => k.title.toLowerCase().includes(w) || w.includes(k.title.toLowerCase())); };
  async function add(title, qs) { const s = get(), old = s.decks.find((k) => same(k.title, title)), k = old ?? { id: Math.random().toString(36).slice(2, 8), title: clip(title, 50), at: now(), cards: [] }; let n = 0; for (const q of qs) { if (k.cards.some((c) => same(c.q, q.q)) || s.decks.reduce((x, y) => x + y.cards.length, 0) + n >= MAX_CARDS) continue; k.cards.push({ id: Math.random().toString(36).slice(2, 9), q: q.q, a: q.a, why: q.why ?? '', hint: q.hint ?? '', due: now(), days: 0, right: 0 }); n++; } await put({ ...s, decks: old ? s.decks : [k, ...s.decks] }); return { k, n }; }
  async function make(text, title, n = 12) { const q = await d.write(String(text).slice(0, 14_000), n); if (!q) return 'I could not write good cards from that just now. Try again in a minute.'; const { k, n: m } = await add(title ?? q.title, q.questions); return m ? `${m} cards on ${k.title}. Say “review my flashcards” now, and I ask them again on the right days.` : 'You have those cards already.'; }
  function review(deck) {
    const pool = (deck ? [deck] : all()).flatMap((k) => due(k).map((c) => ({ ...c, k: k.id }))).sort((a, b) => (a.days - b.days) || a.due - b.due).slice(0, ROUND); if (!pool.length) { const soon = Math.min(...(deck ? [deck] : all()).flatMap((k) => k.cards.map((c) => c.due))); return Number.isFinite(soon) ? `Nothing to review now. The next cards come ${soon - now() < DAY ? 'tomorrow' : `in ${Math.ceil((soon - now()) / DAY)} days`}.` : 'You have no flashcards yet. Say “make flashcards about” and a topic, or open a page and say “turn this into flashcards”.'; }
    return d.quiz({ title: deck?.title ?? 'your flashcards', questions: pool }, async (marks) => { const s = get(); for (const [id, ok] of marks) for (const k of s.decks) { const i = k.cards.findIndex((c) => c.id === id); if (i >= 0) k.cards[i] = next(k.cards[i], ok, now()); } await put(s); });
  }
  return {
    due: total, make, /** For the briefing and the quiet check. */ line: () => { const n = total(); return n ? `${n} flashcard${n === 1 ? '' : 's'} to review today` : ''; },
    said(text) {
      const c = parseCards(text); if (!c) return null; if (c.do === 'review') { const k = c.deck ? find(c.deck) : null; if (c.deck && !k) return null; return Promise.resolve(review(k)).then((l) => l ?? ''); }
      return (async () => {
        if (c.do === 'make') { const m = await d.material(c.from); return m.ok ? make(m.text, m.title ?? null, c.n) : m.say; } if (c.do === 'add') { await add('My own', [{ q: c.q, a: c.a }]); return 'Added.'; } if (c.do === 'list') { const l = all(); return l.length ? `${total()} to review now. ${l.slice(0, 6).map((k) => `${k.title}: ${k.cards.length} cards`).join('; ')}.` : 'No flashcards yet. Say “make flashcards about” and a topic.'; }
        const k = find(c.deck); if (!k) return 'I have no flashcards with that name.'; const s = get(); await put({ ...s, decks: s.decks.filter((x) => x.id !== k.id) }); return `Deleted ${k.title}, ${k.cards.length} cards.`;
      })();
    },
    card() { const l = all(), n = total(); return { title: 'Flashcards', zone: 'main', tuck: !n, hint: n ? `${n} today` : l.length ? 'Nothing due' : '', big: n ? `${n} to review` : null, lines: l.slice(0, 5).map((k) => ({ text: k.title, sub: `${k.cards.length} card${k.cards.length === 1 ? '' : 's'}, ${due(k).length} due`, ...(due(k).length ? { acts: [{ label: 'Review', do: `cards:review:${k.id}` }] } : {}) })), note: l.length ? '' : 'They come back just before you forget them.', starts: [{ text: 'Make flashcards about…', fill: 'Make flashcards about ' }], buttons: n ? [{ label: 'Review', do: 'cards:review' }] : [] }; },
    button: (w) => { const id = w.split(':')[1]; return review(id ? all().find((k) => k.id === id) : null); },
  };
}
