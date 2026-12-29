// Transcribe mode (F1): while it is on, what he says is typed into the text box he is in, never sent to the model as a command.
// It is turned on by the panel's Transcribe button or by saying "start transcribing" / "dictation mode", and off by saying
// "stop transcribing" (or the button, or after MAX_MS). No tool and no prompt text: the voice path checks this before a turn starts.
// Each piece of dictation is typed with a space after it, so pieces join into one text. It goes wherever the cursor is, in any app: nothing here
// decides whether that is a text box.
// Never into a window that holds passwords or secrets, and never a card or ID number.
import { hasSensitiveNumber } from './sensitive.mjs';

const VERB_ON = '(?:start|turn on|enter|begin|switch to|go into)';
const VERB_OFF = '(?:stop|end|exit|finish|turn off|quit|leave|cancel)';
const MODE = '(?:transcrib(?:e|ing)|transcription|dictation|dictating)(?:\\s+mode)?';
// 30 Dec: "No, I told you to turn on transcribe mode" and "Can you turn on transcribe mode" were not taken, and Live only talked about it.
const LEAD = '^\\s*(?:(?:no|ok(?:ay)?|yes|so)[,.]?\\s+)?(?:(?:hey\\s+)?jarvis[,.]?\\s+)?(?:(?:i (?:told|asked) you to|i said|can you|could you|would you|i want you to|i need you to)\\s+)?(?:please\\s+)?';
const END = '\\s*(?:please)?\\s*[.!?]?\\s*$';
export const START_RE = new RegExp(`${LEAD}(?:${VERB_ON}\\s+${MODE}|${MODE}\\s+on)${END}`, 'i');
export const STOP_RE = new RegExp(`${LEAD}(?:${VERB_OFF}\\s+(?:${MODE}|typing)|${MODE}\\s+off)${END}`, 'i');
export const MAX_MS = 30 * 60_000;

/**
 * How a piece is typed: type(text) (the helper's key events, which throws with its reason), else a paste (clipboard, cmd+v, clipboard put back).
 * → true, or { say } with the real reason. What could not be typed is left on the clipboard so he can press Command V himself.
 */
export function createDictationTyper({ type, clipboard, isText = () => true, pasteKey, log = () => {}, settleMs = 350 } = {}) {
  return async (text) => {
    const t = String(text ?? '').replace(/\s*\n\s*/g, ' '); let why = '';
    try { await type(t); return true; } catch (e) { why = String(e?.message ?? e).slice(0, 160); }
    if (/password-field/.test(why)) return { say: "I don't type into password fields." };
    const saved = isText(await clipboard.info().catch(() => '')) ? await clipboard.read().catch(() => null) : null;
    const copied = await clipboard.write(t).catch(() => false), failed = copied ? await pasteKey() : 'the clipboard could not be written';
    if (!failed) { await new Promise((r) => setTimeout(r, settleMs)); if (saved !== null) await clipboard.write(saved).catch(() => {}); return true; }
    log('transcribe_failed', { typed: why, pasted: failed });
    return { say: `macOS isn't letting me type. ${copied ? 'Your words are copied: press Command V. ' : ''}To fix it, open System Settings, Privacy & Security, Accessibility, and switch Jarvis off and on again.` };
  };
}

export function createTranscribe({ paste, isPrivate = async () => false, note = () => {}, log = () => {}, onChange = () => {}, maxMs = MAX_MS, now = () => Date.now() } = {}) {
  let at = 0, timer = null, typed = 0, line = Promise.resolve();
  const on = () => at > 0 && now() - at < maxMs;
  function set(want, why = 'button') {
    want = !!want;
    if (want === at > 0) return false; // the flag, not on(): that is already false when the time is up, and the switch-off would be skipped
    clearTimeout(timer); timer = null;
    at = want ? now() : 0;
    if (want) { typed = 0; timer = setTimeout(() => set(false, 'time'), maxMs); timer.unref?.(); }
    try { log('transcribe', { on: want, why, ...(want ? {} : { typed }) }); } catch { /* best effort */ }
    note(want ? 'Transcribe mode is on: what you say is typed where your cursor is. Say "stop transcribing" to finish.'
      : why === 'time' ? 'Transcribe mode turned itself off after 30 minutes.' : 'Transcribe mode is off.');
    onChange(want);
    return true;
  }
  /** A piece of dictation. true when it was used here (typed, refused, or the stop phrase); false when the mode is off. */
  // One piece at a time: two pastes at once would mix up the clipboard and the order of his words.
  function handle(text) {
    if (!on()) return Promise.resolve(false);
    const p = line.then(() => type(text));
    line = p.catch(() => {});
    return p;
  }
  async function type(text) {
    if (!on()) return true; // he said stop while this one waited
    const t = String(text ?? '').trim();
    if (!t) return true;
    if (STOP_RE.test(t)) { set(false, 'voice'); return true; }
    if (START_RE.test(t)) return true; // said again while on: nothing to type
    return put(t);
  }
  /** One take said with the dictation keys: typed like a piece of transcribe mode, with the same checks, whether or not the mode is on. */
  function once(text) {
    const p = line.then(async () => { const t = String(text ?? '').trim(); if (!t) return true; return put(t); });
    line = p.catch(() => {});
    return p;
  }
  // The checks every piece goes through, then the typing.
  async function put(t) {
    if (hasSensitiveNumber(t)) { note('That looked like a card or ID number, so I did not type it.'); return true; }
    if (await isPrivate().catch(() => true)) { note("I won't type there: that window holds passwords or secrets, or I couldn't check it."); return true; }
    const ok = await paste(`${t} `).catch(() => false);
    if (ok === true) typed += t.length; else note(ok?.say ?? "macOS didn't let me type that. Say it again.");
    return true;
  }
  return { on, set, handle, once };
}
