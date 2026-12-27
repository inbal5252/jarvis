// The phone gate: while a phone turn runs (and for anything it started) nothing is approved automatically. "Skip Allow prompts", an always-allowed connection and a mission's
// switched-off classes are all closed in that case, and a yes/no question inside the turn becomes a code texted to the paired phone (phone.mjs approve), never a prompt on the Mac
// and never answered by a text that says yes. The phone turn is tracked with AsyncLocalStorage, so work that belongs to it is told apart from work that does not.
import { AsyncLocalStorage } from 'node:async_hooks';

export function createPhoneGate({ approve }) {
  const store = new AsyncLocalStorage();
  let running = 0;
  const gate = {
    /** Run one phone turn: fn() inside the phone's context. */
    async run(ctx, fn) {
      running++;
      try { return await store.run(ctx, fn); } finally { running--; ctx.closed = true; }
    },
    /** The phone turn this very piece of work belongs to (and only while that turn is still open), else null. Unrelated asks are never taken for the phone's. */
    ctx: () => { const c = store.getStore(); return c && !c.closed ? c : null; },
    /** A phone turn is running (or this work is inside one): automatic yeses are off. Work a phone turn started later carries its own explicit origin (agents, missions), never the context. */
    suspicious: () => !!gate.ctx() || running > 0,
    /** Diagnostics: is any phone context (even a closed one) still attached to this work? Detached timers must say no. */
    attached: () => !!store.getStore(),
    origin: () => (gate.suspicious() ? 'phone' : null),
    skip: (fn) => () => !gate.suspicious() && !!fn(),
    trust: (fn) => (...a) => !gate.suspicious() && !!fn(...a),
    /** An action that needs the code when a phone turn asks for it: true to go ahead. Inside the phone's own turn it is a code challenge (approve(opts, ctx)); strict work that is
     *  merely concurrent with a phone turn (it has no way to be texted) is refused. Outside any phone turn it is always true. */
    confirm: (opts, strict = false) => { const pc = gate.ctx(); if (pc) return !!approve(opts, pc); return strict ? !gate.suspicious() : true; },
    /** Run fn as work that must not be auto-approved (a turn fed from something a phone text wrote) without making it the phone's: asks still go to the Mac. */
    hold: async (fn) => { running++; try { return await fn(); } finally { running--; } },
    /** Run fn outside the phone context: a timer armed from a phone turn must not carry its context for ever. */
    detach: (fn) => store.exit(fn),
    /** A tool that sets up something standing (a scheduled job) needs the code when a phone text asks for it: describe(args) is what he is shown. */
    guard: (tool, describe) => ({
      ...tool,
      execute: async (args, ctx) => {
        const pc = gate.ctx();
        if (pc?.decide) { if (!(await pc.decide({ question: String(describe(args ?? {})) }, ctx?.signal))) throw new Error('He did not press Allow on his phone, so nothing was done.'); } else if (pc && !approve({ question: String(describe(args ?? {})) }, pc)) throw new Error('This came from a text, so it needs your code from the phone. I texted it; nothing was done.');
        return tool.execute(args, ctx);
      },
    }),
    /** Wrap the real ask: inside a phone turn a yes/no becomes a code, a typed-answer question gets nothing. */
    ask: (base) => (opts, signal) => {
      const pc = gate.ctx();
      if (!pc) return base(opts, signal);
      if (!opts?.choices) return Promise.resolve(null);
      // The phone app: the question is on its screen, and the work waits for his press. (A text message has no button: there it is a code.)
      if (pc.decide) return Promise.resolve(pc.decide({ question: String(opts.placeholder ?? opts.prompt ?? ''), command: opts.command, reason: opts.reason }, signal)).then((v) => (v ? 'yes' : false));
      return Promise.resolve(approve({ question: String(opts.placeholder ?? opts.prompt ?? ''), command: opts.command, reason: opts.reason }, pc) ? 'yes' : false);
    },
  };
  return gate;
}
