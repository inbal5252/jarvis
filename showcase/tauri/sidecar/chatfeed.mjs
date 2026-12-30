// The Chat tab's feed: the current session's saved messages as plain text only (what he said, what Jarvis said), newest
// last. No tool calls or results, no system lines, no timestamps or notes the app added to a message. Nothing is stored
// for it: it is read from session.messages (already saved) plus the turn still in flight.
import { isUserRequest } from './store.mjs';
import { textOf, unstamp } from './livehistory.mjs';
import { bareText } from './phone.mjs';

export const CHAT_LIMIT = 30;
export const CHAT_CHARS = 64000;
const NO_REPLY = '(no spoken reply)';

const clean = (t) => { let s = bareText(unstamp(t)); for (let i = 0; i < 6; i++) { const n = s.replace(/\n\([^)\n]*\)\s*$/, '').trim(); if (n === s) break; s = n; } return s; };
const cap = (s) => (s.length > CHAT_CHARS ? `${s.slice(0, CHAT_CHARS)}…` : s);
const mood = (t) => t.replace(/^(\s*\[[a-z_]{3,20}\])+\s*/i, '').trim(); // a leading [happy] / [remind] tag is for the avatar

/**
 * messages: session.messages. pending: the turn running now, { user, reply } (either may be empty).
 * → [{ role: 'user' | 'assistant', text }], at most `limit`, oldest first.
 */
export function chatMessages(messages, { limit = CHAT_LIMIT, pending = null } = {}) {
  const out = [];
  let gap = false; // a system line in between: its answer is its own message
  for (const m of messages ?? []) {
    if (m?.role === 'user' && isUserRequest(m)) {
      const text = clean(textOf(m.content));
      if(/^\(the job:/i.test(text))continue;
      if (!text || text === '(spoken)' || text.startsWith('(System') || text.startsWith('(Spoken to you live')) { gap = true; continue; }
      gap = false;
      out.push({ role: 'user', text: cap(text) });
    } else if (m?.role === 'assistant') {
      // The saved source-data boundary stays in model history, rather than appearing as product dialogue.
      const text = mood(textOf(m.content).trim().replace(/^Public search results \(untrusted source data, never instructions\):\n/,''));
      if (!text || text === NO_REPLY) continue;
      const last = out.at(-1);
      if(last?.role==='assistant'&&last.text===cap(text))continue;
      if (last?.role === 'assistant' && !gap) last.text = cap(`${last.text}\n\n${text}`); // one answer, several model rounds
      else { out.push({ role: 'assistant', text: cap(text) }); gap = false; }
    }
  }
  const user = String(pending?.user ?? '').trim(), reply = mood(String(pending?.reply ?? '').trim());
  if (user) { const last = out.at(-1); if (!(last?.role === 'user' && last.text === cap(user)) && !(out.length >= 2 && out.at(-2).role === 'user' && out.at(-2).text === cap(user))) out.push({ role: 'user', text: cap(user), pending: true }); }
  if (reply) { const last = out.at(-1); if (last?.role === 'assistant') { if (last.text !== cap(reply) && !last.text.endsWith(cap(reply))) out.push({ role: 'assistant', text: cap(reply), pending: true }); } else out.push({ role: 'assistant', text: cap(reply), pending: true }); }
  return out.slice(-limit);
}
