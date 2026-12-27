// He is told before Jarvis starts to use the Mac by himself. A job in the background switched apps and opened pages, and he thought his Mac had gone mad.
// Once per job: one spoken sentence and a notification, and a moment to say no. After that the light at the top (working.mjs) shows each step.
import { clip } from './phrases.mjs';

const MOVES = new Set(['focus_app', 'open', 'act_in_app', 'type_in_window', 'quit_app', 'close_apps', 'window_control', 'pointer_drag', 'write_in_docs', 'run_shortcut', 'draw']);
/** Does this tool change what is on his screen? A file that is only shown to the model does not. */
export const moves = (name) => MOVES.has(name);
const LABEL = { focus_app: (a) => `Going to ${a.app ?? 'an app'}`, open: (a) => `Opening ${/^https?:/.test(String(a.target ?? '')) ? String(a.target).replace(/^https?:\/\/(?:www\.)?/, '').split(/[/?#]/)[0] : String(a.target ?? 'something').split('/').pop()}`, quit_app: (a) => `Closing ${a.app ?? 'an app'}`, close_apps: () => 'Closing apps', type_in_window: () => 'Typing', write_in_docs: () => 'Writing in your document' };
export const moveLabel = (name, args) => { const l = LABEL[name]?.(args ?? {}); return l ? clip(l, 60) : null; };

/** createHeads({ tell(line) spoken and shown, note(text) a short bubble, away() -> bool, sleep, waitMs }) → a fresh one per job: before(name, args, words, signal) */
export function createHeads({ tell, note = () => {}, away = () => false, waitMs = 5000, sleep = (ms, signal) => new Promise((r) => { const t = setTimeout(r, ms); signal?.addEventListener('abort', () => { clearTimeout(t); r(); }, { once: true }); }), log = () => {} }) {
  return () => {
    let told = false, last = '';
    return async (name, args, words, signal) => {
      if (!moves(name)) return;
      // Away from home there is nobody at the Mac to warn: the line used to reach his phone after the job was done, and read as if Jarvis still needed the Mac.
      if (!told && away()) { told = true; log('heads_up', { tool: name, away: true, said: false }); }
      if (!told) { told = true; log('heads_up', { tool: name, away: away() }); tell(`I am going to use your Mac now for “${clip(String(words).replace(/\s+/g, ' ').replace(/[.!?\s]+$/, ''), 70)}”. Say “stop the job” if you don’t want that.`); if (!away()) await sleep(waitMs, signal); if (signal?.aborted) throw new Error('He stopped the job.'); }
      const l = moveLabel(name, args); if (l && l !== last) { last = l; note(`${l}…`); }
    };
  };
}
