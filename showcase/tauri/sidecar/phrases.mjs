// Small helpers the phrase routes share: the words without "Jarvis" and "please", and a JSON answer read out of a model's text.
const LEAD = /^(?:(?:hey|ok|okay)[, ]+)?(?:jarvis\s*[,.:!]?\s*)?(?:please\s*[,.:!]?\s*)?(?:(?:can|could|would|will) you\s+)?(?:please\s+)?/i;
/** His words, one line, without the greeting, "can you", "please" and the end punctuation. Case is kept. */
export const tidy = (text) => String(text ?? '').replace(/\s+/g, ' ').trim().replace(LEAD, '').replace(/[,\s]+please\s*[.!?]*$/i, '').replace(/[\s.!?]+$/, '').trim();
/** The first JSON object or list in a model's answer, or null. */
export function jsonIn(text) {
  const s = String(text ?? '').replace(/```(?:json)?/gi, ''), i = s.search(/[[{]/); if (i < 0) return null;
  for (let j = s.length; j > i; j--) { const k = Math.max(s.lastIndexOf('}', j - 1), s.lastIndexOf(']', j - 1)); if (k < i) return null; try { return JSON.parse(s.slice(i, k + 1)); } catch { j = k + 1; } }
  return null;
}
export const clip = (s, n = 80) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
