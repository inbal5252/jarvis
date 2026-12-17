// Where a piece of standing work came from. sidekick sets the provider (the phone gate's origin); jobs and reminders ask it when they are WRITTEN (inside the turn that asks),
// so the record carries 'phone' for ever and a later firing, in a context that has forgotten the turn, still fails closed.
let provider = () => null;
export const setOriginOf = (fn) => { provider = typeof fn === 'function' ? fn : () => null; };
export const currentOrigin = () => { try { return provider() === 'phone' ? 'phone' : null; } catch { return 'phone'; } };
