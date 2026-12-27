// Apple Reminders and Apple Notes writer: "add milk to Apple Reminders", "add to the Reminders app: call Dana",
// "new note in Apple Notes: gate code ideas". Answered here with no model call and no tool (the prompt budget), only when he
// names the Apple app, so "remind me to…" (Jarvis's own reminders) and "note this:" (quick capture) are untouched.
// The text goes to AppleScript as an argument, never inside the script, so nothing he says can change what runs.
import { execFile as realExecFile } from 'node:child_process';
import { hasSensitiveNumber } from './sensitive.mjs';

const APP_R = '(?:(?:my\\s+|the\\s+)?apple\\s+reminders|(?:my\\s+|the\\s+)?reminders\\s+app)';
const APP_N = '(?:(?:my\\s+|the\\s+)?apple\\s+notes|(?:my\\s+|the\\s+)?notes\\s+app)';
const LEAD = '^\\s*(?:(?:hey\\s+)?jarvis[,.]?\\s+)?(?:please\\s+)?(?:can you\\s+|could you\\s+)?';
const TAIL = '\\s*(?:please)?\\s*[.!?]?\\s*$';
const PATTERNS = [
  ['reminders', new RegExp(`${LEAD}(?:add|put)\\s+(.+?)\\s+(?:to|on|in|into)\\s+${APP_R}${TAIL}`, 'i')],
  ['reminders', new RegExp(`${LEAD}(?:add|put|make|create)\\s+(?:a\\s+)?(?:new\\s+)?(?:reminder\\s+)?(?:to|on|in|into)\\s+${APP_R}\\s*[:,-]?\\s+(.+?)${TAIL}`, 'i')],
  ['reminders', new RegExp(`${LEAD}(?:(?:make|create|add)\\s+)?(?:a\\s+)?(?:new\\s+)?reminder\\s+in\\s+${APP_R}\\s*[:,-]?\\s+(.+?)${TAIL}`, 'i')],
  ['notes', new RegExp(`${LEAD}(?:add|put|save|write)\\s+(.+?)\\s+(?:to|in|into)\\s+${APP_N}${TAIL}`, 'i')],
  ['notes', new RegExp(`${LEAD}(?:add|put|save|write|make|create)\\s+(?:a\\s+)?(?:new\\s+)?(?:note\\s+)?(?:to|in|into)\\s+${APP_N}\\s*[:,-]?\\s+(.+?)${TAIL}`, 'i')],
  ['notes', new RegExp(`${LEAD}(?:(?:make|create|add|write)\\s+)?(?:a\\s+)?(?:new\\s+)?note\\s+in\\s+${APP_N}\\s*[:,-]?\\s+(.+?)${TAIL}`, 'i')],
];

/** { app: 'reminders'|'notes', text } or null. */
export function parseAppleWrite(said) {
  const s = String(said ?? '');
  for (const [app, re] of PATTERNS) { const m = re.exec(s); if (m && m[1]?.trim()) return { app, text: m[1].trim().replace(/^["“']|["”']$/g, '').slice(0, 2000) }; }
  return null;
}

const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const SCRIPT = {
  reminders: ['on run argv', 'tell application "Reminders" to make new reminder with properties {name:item 1 of argv}', 'end run'],
  notes: ['on run argv', 'tell application "Notes" to make new note with properties {body:item 1 of argv}', 'end run'],
};

export function createAppleWrite({ execFile = realExecFile, platform = process.platform } = {}) {
  return async function write({ app, text }) {
    if (platform !== 'darwin') return { ok: false, say: 'Apple Reminders and Notes are only on a Mac.' };
    if (hasSensitiveNumber(text)) return { ok: false, say: 'That looked like a card or ID number, so I did not save it.' };
    const arg = app === 'notes' ? `<div><b>${esc(text.split('\n')[0].slice(0, 80))}</b></div><div>${esc(text)}</div>` : text;
    const args = SCRIPT[app].flatMap((l) => ['-e', l]).concat(['--', arg]);
    const err = await new Promise((res) => execFile('osascript', args, { timeout: 15000 }, (e, _o, se) => res(e ? String(se || e.message || e) : null)));
    const name = app === 'notes' ? 'Apple Notes' : 'Apple Reminders';
    if (!err) return { ok: true, say: app === 'notes' ? `Saved it as a new note in Apple Notes.` : `Added “${text.slice(0, 60)}” to Apple Reminders.` };
    if (/-1743|not allowed|not authori[sz]ed/i.test(err)) return { ok: false, say: `macOS hasn't let me use ${name} yet. Allow Jarvis under System Settings, Privacy & Security, Automation, then ask again.` };
    return { ok: false, say: `I couldn't add that to ${name}: ${err.replace(/\s+/g, ' ').slice(0, 120)}` };
  };
}
