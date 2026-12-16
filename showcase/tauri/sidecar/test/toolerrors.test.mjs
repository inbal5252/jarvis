// Item 10: error classes and helpful window/focus errors. Run: npm test
import assert from 'node:assert/strict';
import { errorClass, explainHandsError } from '../toolerrors.mjs';

// Real messages from the logs and the tools, one class each.
const cases = [
  ["I can't read the folder /Users/Inbal/Notes.", 'not_found'],
  ['beat 1 mark 1 (frame): needs at (text, id, or x and y).', 'bad_args'],
  ["beat 1 mark 1 (ring): The screenshot: That's from before the user's latest message, and the screen may have changed since (another page, tab or app). Look again first.", 'stale'],
  ['There\'s no app called "+15555550142" on this Mac (not installed, or it has another name).', 'not_found'],
  ['You have not looked at his screen this turn, so this was not run. Call take_screenshot first.', 'stale'],
  ["Step 2: the cursor isn't in a text field, so typing would go nowhere. Use {do:'fill', field, text}.", 'app_error'],
  ['Step 1: no text field called "type one answer..." here. Check its label with read_window.', 'not_found'],
  ['Step 1: no visible text "+ New appointment" in Google Chrome. Check the exact words.', 'not_found'],
  ["There's nothing at ~/Downloads/x.pdf: no such file or folder. Check the path.", 'not_found'],
  ["Blocked for safety: /Users/Inbal/Library/Containers/com.apple.Preview/Data is another app's private data.", 'permission'],
  ["I can only write on PDF files right now, and x isn't one. I haven't changed anything.", 'bad_args'],
  ['Inbal said no, so I typed nothing.', 'permission'],
  ['Used all its 80 turns', 'other'],
  ['Gemini Live stopped answering. Try again.', 'timeout'],
  ['Invalid arguments for this tool.', 'bad_args'],
  ['', 'other'], [undefined, 'other'],
];
for (const [text, want] of cases) assert.equal(errorClass(text), want, String(text));

// Window and focus errors say what failed and what to do.
{
  const a = explainHandsError('No matching window', { app: 'Preview' });
  assert.match(a, /^No matching window/); assert.match(a, /could not find a window of Preview/); assert.match(a, /open tool/);
  const b = explainHandsError('Could not focus the window', { app: 'Notes' });
  assert.match(b, /could not bring that window of Notes to the front/); assert.match(b, /nothing was typed or clicked/); assert.match(b, /list_windows/);
  assert.match(explainHandsError(''), /gave no reason/); assert.match(explainHandsError(undefined, { app: 'Mail' }), /in Mail/);
  assert.equal(explainHandsError('Step 1: no visible text "x"'), 'Step 1: no visible text "x"', 'other errors are untouched');
  assert.equal(explainHandsError('Accessibility is off for focus'), 'Accessibility is off for focus', 'accessibility is handled elsewhere');
}

{
  const { stopWhy } = await import('../toolerrors.mjs');
  for (const by of ['listening', 'stop', 'esc', 'new request', 'stalled']) assert.ok(stopWhy(by).length > 10, by);
  assert.match(stopWhy('weird'), /weird/); assert.match(stopWhy(undefined), /no reason/);
}
{
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../sidekick.mjs', import.meta.url), 'utf8');
  assert.match(src, /logLine\(e\.isError \? 'tool_error' : 'tool_done', \{ turn, id: e\.toolCallId, \.\.\.\(e\.isError \? \{ tool: toolNames\.get\(e\.toolCallId\), class: errorClass\(e\.result\) \}/, 'tool_error lines carry the tool and a class');
  assert.equal([...src.matchAll(/logLine\('stopped', \{[^}]*\}\)/g)].filter((m) => !/reason/.test(m[0])).length, 0, 'every stopped line has a reason');
  const tools = readFileSync(new URL('../tools.mjs', import.meta.url), 'utf8');
  assert.match(tools, /explainHandsError\(res\.error/);
}
console.log('tool errors tests: passed');
