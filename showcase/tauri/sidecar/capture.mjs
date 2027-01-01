// Quick capture: "note this: ...", "remember that ...", "note: ..." save a note through knowledge.mjs (a timestamp, and the front app and
// project as context); "what did I note about X", "list my notes", "delete that note" read and remove them. A whole-utterance phrase route
// (like "stop the mission"): no model call, so it works the same in Live, in the chat and by voice. The spoken words are the only thing
// stored: never screen content, never a window title. Passwords, codes, keys and card numbers are refused (safety.mjs checkFact), anything
// else secret-shaped is redacted. User text is never logged (the caller's log gets lengths only). Deleting more than one note takes one yes.
import { SAFE, checkFact } from './safety.mjs';
import { redactSensitive } from './sensitive.mjs';

/** Lower-cased words only, so "Buy  oat milk!" and "buy oat milk" are the same text. */
export const normNote = (t) => String(t ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** A saved item (a note, or a fact a Live model just wrote) with the same normalised words within the last 60 s, or null. */
export async function recentMatch(knowledge, text, now = Date.now(), withinMs = 60_000) {
  try {
    const n = normNote(text);
    if (!n) return null;
    return (await knowledge.list({ limit: 20 })).find((r) => normNote(r.text) === n && now - r.at >= 0 && now - r.at < withinMs) ?? null;
  } catch { return null; }
}
export const recentDuplicate = async (knowledge, text, now, withinMs) => !!(await recentMatch(knowledge, text, now, withinMs));
export const MAX_NOTE = 1500, PENDING_MS = 60_000, FRONT_MS = 900, SPOKEN = 3;
const SOURCE = 'note';

const LEAD = /^(?:(?:hey|ok|okay) )?(?:jarvis\s*[,.:!]?\s*)?(?:please\s*[,.:!]?\s*)?/i;
const tidy = (text) => String(text ?? '').replace(/\s+/g, ' ').trim().replace(/^[\s,.:!]+/, '').replace(LEAD, '').replace(LEAD, '').replace(/[,\s]+please[.!]?$/i, '').trim();
const plain = (text) => tidy(text).toLowerCase().replace(/['’]/g, '').replace(/[.!]+$/, '').trim();

// Only an explicit command at the START of the utterance, with a colon (or "quick note,"): a sentence that merely begins with "note that ..." or
// "remember that ..." is a request or a fact for the model's own memory tools, not a note.
const SAVE = [
  /^(?:quick note|jot(?: this| that)? down|(?:make|take|add) a note|note(?: this| that)?(?: down)?)\s*:\s*(.+)$/is, // "note this: x", "note: x", "quick note: x", "jot down: x"
  /^quick note\s*,\s*(.+)$/is,
];
const FIND = [
  /^what (?:did|have) i (?:note|noted|write down|wrote down|jot down|jotted down)(?: down)?(?: about| on| regarding)\s+(.+?)\??$/i,
  /^what notes do i have (?:about|on)\s+(.+?)\??$/i,
  /^(?:find|search|look up|search for)(?: through)? (?:my )?notes? (?:about|on|for)\s+(.+?)\??$/i,
  /^do i have (?:a |any )?notes? (?:about|on)\s+(.+?)\??$/i,
];
const LIST = /^(?:list|show|read|read out|show me|read me|what are|what is|tell me)(?: me)?(?: all)?(?: of)?(?: my)? notes$|^what notes do i have$/;
const DELETE = /^(?:delete|remove|forget|scratch|drop|erase) (?:that|this|the last|my last|the latest|the previous) note$/;
const DELETE_ALL = /^(?:delete|remove|forget|clear|erase) (?:all )?(?:of )?(?:my )?(?:notes|all notes)$/;
const YES = /^(?:yes|yeah|yep|yes please|do it|go ahead|confirm|yes delete them|yes delete all of them)$/;
const NO = /^(?:no|nope|cancel|never mind|nevermind|dont|do not)$/;

/** The whole utterance as a note command: { kind: 'save', text } | { kind: 'find', query } | { kind: 'list' } | { kind: 'delete' } | { kind: 'deleteAll' } | null. */
export function parseNoteCommand(text) {
  const t = tidy(text);
  if (!t || t.length > MAX_NOTE + 40) return null;
  for (const re of SAVE) {
    const m = re.exec(t);
    if (!m) continue;
    const body = m[1].trim();
    if (!body || body.endsWith('?') || body.length > MAX_NOTE || !/[\p{L}\p{N}]/u.test(body)) return null;
    return { kind: 'save', text: body };
  }
  for (const re of FIND) { const m = re.exec(t); if (m && m[1].trim()) return { kind: 'find', query: m[1].trim() }; }
  const p = plain(text);
  if (LIST.test(p)) return { kind: 'list' };
  if (DELETE_ALL.test(p)) return { kind: 'deleteAll' };
  if (DELETE.test(p)) return { kind: 'delete' };
  return null;
}

const when = (at) => new Date(at).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const clip = (s, n = 160) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const appName = (s) => String(s ?? '').replace(/[^\p{L}\p{N} ._+-]/gu, '').trim().slice(0, 40);
const noteWord = (n) => `${n} note${n === 1 ? '' : 's'}`;

/**
 * knowledge: createKnowledge() ({ remember, search, list, forget }); front: async () => the front app's name (never a title);
 * project: () => the workspace id. handle(text) → { handled: false } or { handled: true, say, record? } (record: what may go into a chat history
 * in place of the words, when those held a secret). matches(text) says, without side effects,
 * whether handle would take it (so a router can decide before an async step).
 */
export function createCapture({ knowledge, userName = 'Inbal', front = async () => null, project = () => '', now = Date.now, log = () => {}, saved = () => {}, frontMs = FRONT_MS } = {}) {
  let last = null;          // the one note "that note" means: just saved, or the single one just found
  let pending = null;       // { until, ids } a delete of several notes waiting for its yes
  const live = () => { if (pending && now() > pending.until) pending = null; return pending; };

  const where = async () => {
    let timer;
    try { return appName(await Promise.race([Promise.resolve().then(front), new Promise((r) => { timer = setTimeout(() => r(null), frontMs); })])); } catch { return ''; } finally { clearTimeout(timer); }
  };
  const fail = (what) => ({ handled: true, say: `I could not ${what} just now, ${userName}.` });

  async function save(text) {
    const v = checkFact(text);
    if (v.level !== SAFE) { log('capture', { refused: true, chars: text.length }); return { handled: true, say: `I did not save that, ${userName}: it looks like a secret (a password, code, key or card number). A password manager is the right place for it.`, record: '(a note that was not saved)' }; }
    const body = redactSensitive(text), cut = body !== text;
    const app = await where(), proj = (() => { try { const p = String(project() ?? ''); return p && p !== 'everyday' ? appName(p) : ''; } catch { return ''; } })();
    const tags = [SOURCE, app && `app:${app}`, proj && `project:${proj}`].filter(Boolean);
    const dup = await recentMatch(knowledge, body, now());
    if (dup) { last = dup.id; return { handled: true, say: 'Noted.' }; } // already written a moment ago (the route twice, or a Live model's own save)
    let id;
    try { id = await knowledge.remember({ text: body, source: SOURCE, tags }); } catch { log('capture', { failed: true }); return fail('save that note'); }
    if (id && typeof id === 'object' && id.ok === false) return { handled: true, say: String(id.reason || 'I could not save that note.') };
    last = id;
    log('capture', { saved: true, chars: body.length, app: !!app });
    saved(body);
    return { handled: true, say: cut ? 'Noted, with a secret left out.' : 'Noted.', ...(cut ? { record: `note: ${body}` } : {}) };
  }
  async function find(query) {
    let hits;
    try { hits = await knowledge.search(query, { source: SOURCE, mode: 'auto' }); } catch { return fail('search your notes'); }
    last = hits.length === 1 ? hits[0].id : null;
    if (!hits.length) return { handled: true, say: `You have nothing noted about ${clip(query, 60)}.` };
    const shown = hits.slice(0, SPOKEN).map((h) => `"${clip(h.text)}"${h.at ? ` (${when(h.at)})` : ''}`);
    return { handled: true, say: `You noted ${shown.join('; ')}${hits.length > SPOKEN ? `; and ${hits.length - SPOKEN} more` : ''}.` };
  }
  async function list() {
    let rows;
    try { rows = await knowledge.list({ source: SOURCE }); } catch { return fail('read your notes'); }
    last = null;
    if (!rows.length) return { handled: true, say: 'You have no notes yet.' };
    const shown = rows.slice(0, SPOKEN).map((r) => `"${clip(r.text, 100)}" (${when(r.at)})`);
    return { handled: true, say: `You have ${noteWord(rows.length)}. Latest: ${shown.join('; ')}${rows.length > SPOKEN ? `; ${rows.length - SPOKEN} more.` : '.'}` };
  }
  async function del() {
    if (!last) return { handled: true, say: 'Which note, sir? Ask me to list your notes, or find one by a word in it.' };
    const id = last; last = null;
    let ok = false;
    try { ok = await knowledge.forget(id); } catch { return fail('delete that note'); }
    return { handled: true, say: ok ? 'Deleted that note.' : 'I could not find that note, it may already be gone.' };
  }
  async function delAll() {
    let rows;
    try { rows = await knowledge.list({ source: SOURCE }); } catch { return fail('read your notes'); }
    if (!rows.length) return { handled: true, say: 'You have no notes to delete.' };
    last = null;
    if (rows.length > 1) { pending = { until: now() + PENDING_MS, ids: rows.map((r) => r.id) }; return { handled: true, say: `That would delete all ${noteWord(rows.length)}. Say yes to confirm.` }; }
    return remove(rows.map((r) => r.id));
  }
  async function remove(ids) {
    let n = 0;
    try { for (const id of ids) if (await knowledge.forget(id)) n++; } catch { return fail('delete your notes'); }
    return { handled: true, say: n === ids.length ? `Deleted ${noteWord(n)}.` : `Deleted ${noteWord(n)}; ${ids.length - n} could not be removed.` };
  }

  return {
    matches(text) {
      if (parseNoteCommand(text)) return true;
      const p = live() ? plain(text) : '';
      return !!p && (YES.test(p) || NO.test(p));
    },
    async handle(text) {
      const wait = live(), p = plain(text);
      if (wait && YES.test(p)) { pending = null; return remove(wait.ids); }
      if (wait && NO.test(p)) { pending = null; return { handled: true, say: 'Very well, I will keep your notes.' }; }
      pending = null; // anything else drops a delete that was waiting for its yes
      const cmd = parseNoteCommand(text);
      if (!cmd) return { handled: false };
      if (!knowledge) return { handled: true, say: `Notes are not available just now, ${userName}; I could not do that.` };
      try {
        if (cmd.kind === 'save') return await save(cmd.text);
        if (cmd.kind === 'find') return await find(cmd.query);
        if (cmd.kind === 'list') return await list();
        if (cmd.kind === 'delete') return await del();
        return await delAll();
      } catch { return fail('do that with your notes'); }
    },
  };
}
