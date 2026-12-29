// Passive monotonic timings. No request text, arguments, URLs or result contents.
export function createPathTiming({ log = () => {}, now = () => performance.now() } = {}) {
  return async function timed(path, fn) {
    const start = now(); let ok = false;
    try { const result = await fn(); ok = true; return result; }
    finally { try { log('path_timing', { path, ms: Math.max(0, Math.round(now() - start)), ok }); } catch { /* diagnostics cannot break a task */ } }
  };
}
// Only simultaneous reads share work. Never reuse a completed observation.
export function singleFlight(read) {
  let pending = null;
  const run = (...args) => {
    if (pending) return pending;
    const mine = Promise.resolve().then(() => read(...args)); pending = mine;
    const clear = () => { if (pending === mine) pending = null; };
    mine.then(clear, clear);
    return mine;
  };
  run.invalidate=()=>{pending=null;};
  return run;
}
