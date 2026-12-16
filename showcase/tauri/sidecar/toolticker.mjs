// While a tool call is open (a slow download, a long command), the agent worker sends a tick every ~20 s, so the manager
// (agents.mjs check(): "nothing happened for 3 minutes" = stuck) does not fail an agent that is busy inside one call.
export const TOOL_TICK_MS = 20_000;
export function createToolTicker({ tick, everyMs = TOOL_TICK_MS, setTimer = (fn, ms) => { const h = setInterval(fn, ms); h.unref?.(); return h; }, clearTimer = (h) => clearInterval(h) } = {}) {
  const open = new Set();
  let timer = null;
  const stopTimer = () => { if (timer != null) { clearTimer(timer); timer = null; } };
  return {
    start(id) { open.add(String(id)); if (timer == null) timer = setTimer(() => { if (open.size) { try { tick(); } catch { /* a tick never breaks a tool call */ } } }, everyMs); },
    end(id) { open.delete(String(id)); if (!open.size) stopTimer(); },
    stop() { open.clear(); stopTimer(); },
    get open() { return open.size; },
  };
}
