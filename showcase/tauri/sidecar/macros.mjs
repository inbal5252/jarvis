// Voice macros (wave 5, T10): "create a macro called good morning: read my briefing, then open Gmail, then start focus for 30 minutes",
// or "when I say movie night, dim nothing, open Netflix and set volume to 40". Saying the name (or "run good morning") sends the saved steps
// to Jarvis as one request, in order. "delete the macro good morning", "what macros do I have". No tool and no prompt text (the budget).
// Steps are his own words, stored as data: running one is the same as him saying them, with the same approvals.
const MAX = 20, MAX_STEPS = 8, MAX_STEP = 300;
/** How a macro's name is kept and compared. */
export const macroName = (s) => norm(s);
const norm = (s) => String(s ?? '').toLowerCase().replace(/[“”"'’.,;:!?]/g, '').replace(/\s+/g, ' ').trim();
const LEAD = '^\\s*(?:(?:hey\\s+)?jarvis[,.]?\\s+)?(?:please\\s+)?';
const KIND = '(?:voice\\s+)?(?:macro|shortcut|routine)';
const CREATE = [
  new RegExp(`${LEAD}(?:create|make|add|save|set up|new)\\s+(?:a\\s+)?(?:new\\s+)?${KIND}\\s+(?:called|named)\\s+["“]?(.{2,40}?)["”]?\\s*(?::|,|\\s-\\s|\\s(?:that|which)\\s)\\s*(.+)$`, 'is'),
  new RegExp(`${LEAD}when(?:ever)?\\s+i\\s+say\\s+["“](.{2,40}?)["”]\\s*[,:]?\\s*(?:you should\\s+|please\\s+|i want you to\\s+)?(.+)$`, 'is'),
  new RegExp(`${LEAD}when(?:ever)?\\s+i\\s+say\\s+(.{2,40}?)\\s*[,:]\\s*(?:you should\\s+|please\\s+|i want you to\\s+)?(.+)$`, 'is'),
];
const DELETE = new RegExp(`${LEAD}(?:delete|remove|forget|drop)\\s+(?:the\\s+|my\\s+)?${KIND}\\s+(?:called\\s+|named\\s+)?["“]?(.{2,40}?)["”]?\\s*[.!]?\\s*$`, 'i');
const LIST = new RegExp(`${LEAD}(?:what|which)\\s+(?:${KIND.replace('(?:macro|shortcut|routine)', '(?:macros|shortcuts|routines)')})\\s+(?:do\\s+i\\s+have|are\\s+there)|${LEAD}(?:list|show)\\s+(?:me\\s+)?(?:my\\s+)?(?:voice\\s+)?(?:macros|shortcuts|routines)`, 'i');
const RUN = /^(?:(?:hey\s+)?jarvis[,.]?\s+)?(?:please\s+)?(?:run|do|start|play)\s+(?:my\s+|the\s+)?(.+?)(?:\s+(?:macro|shortcut|routine))?$/i;
// Names that are already commands or answers stay commands.
const RESERVED = /^(?:yes|no|stop|cancel|ok|okay|thanks|thank you|go|go ahead|pause|resume|help|hello|hi)$/;

// "good morning jarvis" / "my good morning" still mean the macro "good morning"; any other extra word doesn't.
const FILLER = /\b(?:hey|jarvis|please|now|my|the|a|run|macro|routine|shortcut)\b/g;
const close = (macros, said) => { const t = (s) => s.replace(FILLER, ' ').replace(/\s+/g, ' ').trim(), k = t(said); return k ? macros.find((x) => t(x.name) === k) : undefined; };

/** Splits "a, then b; and then c" into steps. */
export function splitSteps(text) {
  return String(text ?? '').split(/\s*(?:;|\bthen\b|,\s*and then\b|,\s*then\b|\band then\b)\s*/i)
    .map((s) => s.replace(/^[\s,]+|[\s,.]+$/g, '').replace(/^and\s+/i, '')).filter(Boolean).slice(0, MAX_STEPS).map((s) => s.slice(0, MAX_STEP));
}

/** { kind: 'create'|'delete'|'list'|'run', name?, steps? } or null. `macros`: the saved list (to recognise a run). */
export function parseMacro(said, macros = []) {
  const s = String(said ?? '').trim();
  if (!s) return null;
  for (const [i, re] of CREATE.entries()) {
    const m = re.exec(s);
    if (m) { const name = norm(m[1]), steps = splitSteps(m[2]); if (steps.length && (i === 0 || (name.length >= 3 && !RESERVED.test(name)))) return { kind: 'create', name, steps }; }
  }
  const d = DELETE.exec(s); if (d) return { kind: 'delete', name: norm(d[1]) };
  if (LIST.test(s)) return { kind: 'list' };
  const n = norm(s), r = RUN.exec(n), want = r ? norm(r[1]) : null;
  const hit = macros.find((x) => x.name === n || x.name === want) ?? close(macros, want ?? n);
  return hit ? { kind: 'run', name: hit.name, steps: hit.steps, ...(hit.watched ? { watched: true } : {}) } : null;
}

/** The request a macro sends: his steps, in order, as his own words. */
export const runText = (m) => (m.watched ? `Do these in order. After each one, look which app and page are really in front. If it is not the one in that step (a sign-in page, an error, a different page), stop there, do nothing more, and tell me which step it was and what you see instead. ${m.steps.map((x, i) => `${i + 1}. ${x}`).join(' ')}`
  : m.steps.length === 1 ? m.steps[0] : `Do these in order, one after another, and tell me when each is done: ${m.steps.map((x, i) => `${i + 1}. ${x}`).join(' ')}`);

/** Applies a create / delete to the saved list. Returns { list, say }. */
export function applyMacro(list, c) {
  const cur = Array.isArray(list) ? list.filter((x) => x && typeof x.name === 'string' && Array.isArray(x.steps)) : [];
  if (c.kind === 'create') {
    if (c.name.length < 3 || RESERVED.test(c.name)) return { list: cur, say: `“${c.name}” is a word I already listen for, so pick another name for that macro.` };
    const rest = cur.filter((x) => x.name !== c.name);
    if (rest.length >= MAX) return { list: cur, say: `You have ${MAX} macros, the most I keep. Delete one first.` };
    const had = rest.length !== cur.length;
    return { list: [...rest, { name: c.name, steps: c.steps, ...(c.watched ? { watched: true } : {}), at: Date.now() }], say: `${had ? 'Updated' : 'Saved'} the macro “${c.name}”: ${c.steps.length} step${c.steps.length === 1 ? '' : 's'}. Say “${c.name}” to run it.` };
  }
  if (c.kind === 'delete') {
    const rest = cur.filter((x) => x.name !== c.name);
    return { list: rest, say: rest.length === cur.length ? `I don't have a macro called “${c.name}”.` : `Deleted the macro “${c.name}”.` };
  }
  if (c.kind === 'list') return { list: cur, say: cur.length ? `Your macros: ${cur.map((x) => `“${x.name}” (${x.steps.length} step${x.steps.length === 1 ? '' : 's'})`).join(', ')}.` : 'You have no macros yet. Say “create a macro called good morning: read my briefing, then open Gmail”.' };
  return { list: cur, say: '' };
}
