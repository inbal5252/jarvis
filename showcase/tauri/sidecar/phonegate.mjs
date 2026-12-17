// The phone gate: while a phone turn runs (and for anything it started) nothing is approved automatically. "Skip Allow prompts", an always-allowed connection and a mission's
// switched-off classes are all closed in that case, and a yes/no question inside the turn becomes a code texted to the paired phone (phone.mjs approve), never a prompt on the Mac
// and never answered by a text that says yes. The phone turn is tracked with AsyncLocalStorage, so work that belongs to it is told apart from work that does not.
import { AsyncLocalStorage } from 'node:async_hooks';

export function createPhoneGate({ approve }) {
  const store = new AsyncLocalStorage();
  let running = 0, current = null;
  const gate = {
    /** Run one phone turn: fn() inside the phone's context. */
    async run(ctx, fn) {
      running++; current = ctx;
      try { return await store.run(ctx, fn); } finally { if (--running === 0) current = null; }
    },
    ctx: () => store.getStore() ?? current,
    /** A phone turn is running, or this work was started by one: automatic yeses are off. Errs towards asking at the Mac. */
    suspicious: () => !!store.getStore() || running > 0,
    origin: () => (gate.suspicious() ? 'phone' : null),
    skip: (fn) => () => !gate.suspicious() && !!fn(),
    trust: (fn) => (...a) => !gate.suspicious() && !!fn(...a),
    /** Wrap the real ask: inside a phone turn a yes/no becomes a code, a typed-answer question gets nothing. */
    ask: (base) => (opts, signal) => {
      const pc = gate.ctx();
      if (!pc) return base(opts, signal);
      if (!opts?.choices) return Promise.resolve(null);
      return Promise.resolve(approve({ question: String(opts.placeholder ?? opts.prompt ?? ''), command: opts.command, reason: opts.reason }, pc) ? 'yes' : false);
    },
  };
  return gate;
}
