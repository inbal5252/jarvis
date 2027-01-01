// Structured, read-only previews. Every write in a batch is shown; reads never become approvals.
// Each field says where its words came from (tool: which call in a batch, -1 for a plain call; key: the argument), so the
// draft card on the Mac (roamies/draftcard.js) can let him fix a word before he presses Send. applyReviewEdits puts only
// his changes to the fields marked edit back into those arguments; anything else in an answer is ignored.
const KIND = (name) => /^GOOGLECALENDAR_.*(?:CREATE_EVENT|EVENTS_INSERT|QUICK_ADD)/i.test(name) ? 'calendar' : /^(?:GMAIL|OUTLOOK)_.*(?:SEND|REPLY|FORWARD)/i.test(name) ? 'email' : null;
export const MAX_FIELD = 16000;
const EDITABLE = new Set(['To', 'Cc', 'Bcc', 'Subject', 'Message', 'Title', 'Description']);

function fieldsOf(type, args, tool) {
  const fields = []; let tooLong = false;
  const add = (label, keys) => {
    const k = keys.find((x) => args[x] != null); if (!k) return;
    const raw = args[k], list = Array.isArray(raw) && raw.every((x) => typeof x === 'string');
    const value = typeof raw === 'string' ? raw : list ? raw.join(', ') : JSON.stringify(raw);
    if (value.length > MAX_FIELD) tooLong = true;
    fields.push({ label, text: String(value).slice(0, MAX_FIELD), key: k, tool, ...(EDITABLE.has(label) && (typeof raw === 'string' || list) ? { edit: true, list } : {}) });
  };
  if (type === 'calendar') { add('Title', ['summary', 'title', 'name']); add('Starts', ['start_datetime', 'start', 'start_time']); add('Ends', ['end_datetime', 'end', 'end_time']); add('Time zone', ['timezone', 'time_zone']); add('Guests', ['attendees']); add('Description', ['description']); }
  else { add('To', ['recipient_email', 'to', 'recipients', 'to_email']); add('Cc', ['cc']); add('Bcc', ['bcc']); add('Subject', ['subject']); add('Message', ['body', 'message_body', 'body_html', 'body_text', 'text', 'message']); add('Original message', ['message_id', 'thread_id']); }
  return { fields, tooLong };
}

export function approvalReview(question, full = '') {
  let data; try { data = JSON.parse(full); } catch {}
  const tools = Array.isArray(data?.tools) ? data.tools : [];
  const writes = tools.map((t, i) => ({ t, i, kind: KIND(String(t?.tool_slug ?? '')) })).filter((w) => w.kind);
  if (writes.length > 1) {
    const parts = writes.map((w) => ({ kind: w.kind, ...fieldsOf(w.kind, w.t.arguments ?? {}, w.i) }));
    return { kind: 'multiple', title: 'Review ' + parts.length + ' actions', button: 'Approve ' + parts.length + ' actions', fields: parts.flatMap((p, n) => p.fields.map((f) => ({ ...f, label: (n + 1) + '. ' + f.label }))), parts: parts.map((p) => ({ kind: p.kind, fields: p.fields })), tooLong: parts.some((p) => p.tooLong) };
  }
  const type = writes.length ? writes[0].kind : /calendar.*(?:create|insert|add).*event/i.test(question) ? 'calendar' : /\b(?:gmail|outlook)\b.*\b(?:send|reply|forward)[_\w]*/i.test(question) ? 'email' : null;
  if (!type) return null;
  const tool = writes.length ? writes[0].i : -1;
  const { fields, tooLong } = fieldsOf(type, (writes[0]?.t.arguments ?? data) ?? {}, tool);
  return { kind: type, title: type === 'calendar' ? 'Review calendar event' : 'Review email', fields, tooLong, ...(/GMAIL/i.test(writes[0]?.t.tool_slug ?? question) ? { app: 'Gmail' } : /OUTLOOK/i.test(writes[0]?.t.tool_slug ?? question) ? { app: 'Outlook' } : {}) };
}

/** A text message he is asked about (messages.mjs): the same card, with the app's name. edit: whether the words can still change. */
export function messageReview({ app, to, address = '', text, edit = true }) {
  return { kind: 'message', app, title: `Review ${app} message`, fields: [{ label: 'To', text: address && address !== to ? `${to} (${address})` : String(to) }, { label: 'Message', text: String(text), key: 'text', tool: -1, ...(edit ? { edit: true } : {}) }], tooLong: String(text).length > MAX_FIELD };
}

/**
 * His changes from the draft card: [{ i, text }] by field number. Only fields marked edit change, each into the argument it came
 * from (a list stays a list). target is the call's arguments ({ tools: [...] } or plain); changed in place. Returns how many changed.
 */
export function applyReviewEdits(target, review, edits) {
  if (!target || !review || !Array.isArray(edits)) return 0;
  let n = 0;
  for (const e of edits.slice(0, 20)) {
    const f = review.fields?.[Number(e?.i)];
    if (!f?.edit || typeof e.text !== 'string' || e.text.length > MAX_FIELD) continue;
    const text = e.text.replace(/\r\n/g, '\n');
    if (text === f.text) continue;
    if (f.label.replace(/^\d+\. /, '') === 'Message' || f.label.replace(/^\d+\. /, '') === 'Description' ? false : !text.trim()) continue; // a To or Subject is never emptied
    const args = f.tool === -1 ? target : target.tools?.[f.tool]?.arguments;
    if (!args || !(f.key in args)) continue;
    args[f.key] = f.list ? text.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean) : text;
    n++;
  }
  return n;
}

/** An answer is his text ('yes', a typed word or null), or from the draft card { text, edits }. */
export const answerText = (a) => (a && typeof a === 'object' ? a.text ?? null : a);
export const answerEdits = (a) => (a && typeof a === 'object' && Array.isArray(a.edits) ? a.edits : null);
