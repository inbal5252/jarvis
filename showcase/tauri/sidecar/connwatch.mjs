// After Live could not be reached: watch for the network coming back and say so once ("I'm back online"), so he is not
// left guessing whether to try again. Gives up after maxMs. Everything injected, so tests run it with fakes.
export function createConnWatch({ probe, onBack, intervalMs = 4000, maxMs = 120_000, now = Date.now, setTimer = (f, ms) => setTimeout(f, ms), clearTimer = clearTimeout }) {
  let timer = null, since = 0, busy = false;
  const stop = () => { if (timer != null) clearTimer(timer); timer = null; };
  const step = async () => {
    timer = null;
    if (busy) return;
    busy = true;
    let up = false;
    try { up = (await Promise.resolve(probe())) !== false; } catch { up = false; } finally { busy = false; }
    if (up) { try { onBack(); } catch { /* telling is best effort */ } return; }
    if (now() - since >= maxMs) return;
    timer = setTimer(step, intervalMs);
    timer?.unref?.();
  };
  return {
    /** Idempotent: a watch already running keeps going. */
    start() { if (timer != null || busy) return; since = now(); timer = setTimer(step, intervalMs); timer?.unref?.(); },
    stop,
    get watching() { return timer != null || busy; },
  };
}
