// A written answer that is really the model's own notes (28 December, on his iPhone: "The calendar events list returned empty items (items: []) across all
// connected accounts. Let's check commitments/reminders due today: In live state: - c0a386a: Cancel plan…"). Such a reply is put into plain words before he
// sees it; when that fails, the note lines are taken out. Only for written answers: a spoken one has already been said.

// Lines that only make sense to the model: raw data, tool and field names, its own ids, its plans for the next step, the parts of its prompt.
const NOTE_LINE = [
  /\b(?:items|results|data|events|tool_slug|successful)\s*:\s*(?:\[\s*\]|\{|\[\{|true|false|null)/i, /[{[]\s*"[a-z_]+"\s*:/i, /`[^`]*[{}[\]=_][^`]*`/,
  /\b[A-Z][A-Z0-9]{2,}_[A-Z0-9_]{3,}\b/, /\b(?:use_connection|connection_tools|load_tools|run_command|search_files|list_jobs|read_window|act_in_app|web_search|send_agent|plan_steps)\b/,
  /\b(?:in|from|per) (?:the )?live state\b/i, /\blive state:/i, /^\s*[-*•]?\s*\(?system,? not\b/i, /\bthe (?:tool|function|api) (?:call )?(?:returned|gave|says|said|failed)\b/i,
  /\b(?:list|call|query|request|response|lookup|search) returned\b/i, /^\s*(?:ok(?:ay)?,?\s*)?(?:now,?\s*)?(?:let'?s|let me|i'?ll|i will|i need to|next,? i'?ll) (?:check|look(?: at| up)?|see|call|query|try|search|use|fetch|read|pull|get)\b.*(?::\s*$|\/)/i,
  /^\s*[-*•]?\s*[0-9a-f]{6,10}:\s/i, /^\s*[-*•]?\s*\(?(?:id|ids)\s*[:=]/i,
];
const lines = (t) => String(t ?? '').split(/\n+/).map((x) => x.trim()).filter(Boolean);
/** The lines of a written reply that are the model's notes, not words for him. */
export const noteLines = (text) => lines(text).filter((l) => NOTE_LINE.some((r) => r.test(l)));
/** Is this reply (partly) the model's notes? One such line is enough. */
export const looksLikeNotes = (text) => noteLines(text).length > 0;
/** The reply with its note lines out and any ids taken off what is left. → '' when nothing for him is left */
export function dropNotes(text) {
  const keep = lines(text).filter((l) => !NOTE_LINE.some((r) => r.test(l)));
  return keep.map((l) => l.replace(/\s*\[(?:reminder|commitment|task|fact|job)\]/gi, '').replace(/\s*\((?:id|ref)\s*[:=]?\s*[0-9a-z-]{4,}\)/gi, '').replace(/^[-*•]\s*/, '- ').trim())
    .filter((l) => l.replace(/[-*•:\s]/g, '').length > 2 && !/:\s*$/.test(l)).join('\n').trim();
}
export const TIDY_SYSTEM = (name) => `You turn an assistant's working notes into its answer to ${name}. You get his question and the notes. Write only the answer, as Jarvis would say it to him: one to three short sentences in plain words, the facts the notes found, nothing invented. Never mention tools, lists that came back empty, ids, codes, field names, JSON, "the live state" or what was checked. Dates and times as a person says them. If the notes found nothing, say so plainly ("Nothing on your calendar today, and nothing due."). No markdown.`;
/**
 * → { text, how: 'kept' | 'tidied' | 'dropped' } for a written reply. ask(system, text) → string (a quick model); a failure falls back to dropping lines.
 */
export async function tidyReply({ question = '', reply = '', ask = null, name = 'him', timeoutMs = 6000 } = {}) {
  const r = String(reply ?? '');
  if (!looksLikeNotes(r)) return { text: r, how: 'kept' };
  if (ask) {
    let timer = null;
    try {
      const out = await Promise.race([ask(TIDY_SYSTEM(name), `His question: ${String(question).slice(0, 400)}\n\nThe notes:\n${r.slice(0, 4000)}`), new Promise((res) => { timer = setTimeout(res, timeoutMs, null); })]);
      const t = String(out ?? '').replace(/<think>[\s\S]*?(?:<\/think>|$)/g, '').replace(/[*_`#]+/g, '').trim();
      if (t && t.length < 700 && !looksLikeNotes(t)) return { text: t, how: 'tidied' };
    } catch { /* the lines are dropped instead */ } finally { clearTimeout(timer); }
  }
  const d = dropNotes(r);
  return { text: d || 'I found nothing to tell you there. Ask me again in other words if you need it.', how: 'dropped' };
}
