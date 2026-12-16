// Item 10: a failed tool call gets a CLASS in the log (so a day's errors can be counted by kind instead of read one by one), and a
// helper error about windows or focus says what failed and what to do about it. Pure text in, text out.

// Order matters: the first match wins. Patterns are read from the real messages in tools.mjs, safety.mjs, mcp.mjs and the hands helper.
const CLASSES = [
  ['permission', /blocked for safety|\bsaid no\b|won't be run|isn't allowed|not allowed|accessibility is off|switched off|allow file edits|permission|privacy|off limits|nobody is here to say yes|i never type|i won't type|refus/i],
  ['timeout', /timed out|timeout|took longer|no answer in|didn't answer in|stopped answering|got stuck/i],
  ['stale', /not looked at|haven't looked|from before the user|may have changed since|stale|no longer matches|window changed while|moved or closed since|take a new screenshot|look again first/i],
  ['bad_args', /invalid arguments|must be|needs at \(|is required|expected|isn't a valid|not a valid|too long|control characters|unknown (do|action)|can only write on pdf|use one of|isn't one\b|isn't a file/i],
  ['not_found', /there's nothing at|no such file|doesn't exist|does not exist|can't find|cannot find|no app called|no visible text|no text field called|no matching window|not found|isn't open|no windows? (open|found)|there's no (subagent|agent)|can't read the folder/i],
  ['network', /econn|enotfound|network|offline|unreachable|dns|socket|http \d{3}|rate limit|overloaded/i],
  ['app_error', /window|focus|helper|app\b|accessibility|control|field|click|step \d/i],
];
/** permission | timeout | stale | bad_args | not_found | network | app_error | other. */
export function errorClass(text) {
  const t = String(text ?? '');
  for (const [name, re] of CLASSES) if (re.test(t)) return name;
  return 'other';
}

/** What the hands helper said, made useful for a window or focus failure: says what failed and what to do. Other errors come back as they were. */
export function explainHandsError(message, { app = '' } = {}) {
  const m = String(message ?? '').replace(/\s+/g, ' ').trim();
  const of = app ? ` of ${app}` : '';
  if (!m) return `The helper failed and gave no reason, so I do not know whether anything happened${app ? ` in ${app}` : ''}. Look at the screen (take_screenshot) before saying anything worked, then try once more or tell the user.`;
  if (/no matching window|no window|window .*(not found|gone|closed|missing)|couldn't find .*window|can't find .*window/i.test(m)) {
    return `${m} I could not find a window${of} to work in: it may be closed, minimized, or on another desktop. Open it with the open tool (or ask the user to bring it to the front), then try again.`;
  }
  if (/focus/i.test(m) && !/accessibility/i.test(m)) {
    return `${m} I could not bring that window${of} to the front, so nothing was typed or clicked there. Check what is in front with list_windows, open or click the app to focus it, then try again.`;
  }
  return m;
}

// Item 10: a `stopped` log line always says why (a bare `stopped {}` told nothing).
const STOP_WHY = {
  listening: 'the owner started talking over a running reply',
  stop: "the owner pressed Stop or used the menu's Stop",
  esc: 'the owner pressed Esc',
  'new request': 'a new request interrupted the running one',
  stalled: 'nothing happened for too long, so the turn was cut off',
  not_ready: 'no model was ready to answer',
};
export const stopWhy = (by) => STOP_WHY[String(by ?? '')] ?? (by ? `stopped by ${String(by).slice(0, 60)}` : 'no reason was recorded');
