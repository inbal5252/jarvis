// One interaction state derived from the scattered signals (mic, turn, tools, agents, speech), so the UI can show a
// single "what is Roamies doing" indicator. Priority: listening > speaking > executing > thinking > idle.
import { currentTask } from './taskhistory.mjs';

export const STATES = ['idle', 'listening', 'thinking', 'speaking', 'executing'];
const STUCK_MS = 10 * 60_000;

/** emit({state, label?, taskId?, agent?}) is called only when the derived state or label changes; it can never break a setter. */
export function createInteractionState(emit, { now = Date.now, setTimer = setTimeout } = {}) {
  let mic = false, thinking = false, speaking = false, agent = null, focusText = '', readText = '', timerText = '', last = now(), armed = false, shown = { state: 'idle', label: undefined };
  const tools = new Map(); // id -> label

  const compute = () => {
    let state = 'idle', label;
    if (mic) state = 'listening';
    else if (speaking) state = 'speaking';
    else if (tools.size || agent) {
      state = 'executing';
      const labels = [...tools.values()].filter(Boolean);
      label = labels.length ? labels[labels.length - 1] : agent || undefined;
    } else if (thinking) state = 'thinking';
    const out = { state };
    if (label) out.label = label;
    let taskId; try { taskId = currentTask(); } catch { /* none */ }
    if (taskId) out.taskId = taskId;
    if (agent) out.agent = agent;
    if (focusText || readText || timerText) out.focus = readText || timerText || focusText; // a focus block is running: the pill says so, with the time left
    return out;
  };
  const get = () => compute();

  const arm = () => {
    if (armed) return;
    armed = true;
    try {
      const t = setTimer(() => { armed = false; check(); }, STUCK_MS);
      t?.unref?.();
    } catch { armed = false; }
  };
  const check = () => {
    const s = compute().state;
    if (s !== 'executing' && s !== 'thinking') return;
    if (now() - last >= STUCK_MS) { thinking = false; tools.clear(); agent = null; refresh(false); }
    else arm();
  };
  const refresh = (touch = true) => {
    if (touch) last = now();
    const cur = compute();
    if (cur.state === 'executing' || cur.state === 'thinking') arm();
    if (shown && shown.state === cur.state && shown.label === cur.label && shown.focus === cur.focus) return;
    shown = cur;
    try { emit?.(cur); } catch { /* a broken listener must not break a turn */ }
  };

  return {
    listening(on) { mic = !!on; refresh(); },
    thinking(on) { thinking = !!on; refresh(); },
    toolStart(id, label) { tools.set(String(id), label || ''); refresh(); },
    toolEnd(id) { tools.delete(String(id)); refresh(); },
    speaking(on) { speaking = !!on; refresh(); },
    agentWorking(name) { agent = name || null; refresh(); },
    /** The focus block's label for the pill ("Focus · 30 min left"); '' when none runs. */
    focus(text) { focusText = String(text ?? '').slice(0, 40); refresh(false); },
    /** Read-to-me's label for the pill ("Reading 3 of 12"); it shows in the focus field ahead of a focus block's label. '' clears it. */
    reading(text) { readText = String(text ?? '').slice(0, 40); refresh(false); },
    /** The nearest kitchen timer ("Pasta 8:59"), every second while one runs; '' clears it. */
    timer(text) { timerText = String(text ?? '').slice(0, 40); refresh(false); },
    // Stop ends the current turn (thinking, tools, speech); background agents keep running, so `agent` stays until it reports done.
    stop() { thinking = false; speaking = false; tools.clear(); refresh(); },
    get,
  };
}
