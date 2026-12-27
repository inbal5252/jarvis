// How many helpers Jarvis may start on his own in one day (night jobs, goals he works on, scheduled research), so that a plan's allowance is never eaten up
// unseen. What Inbal asks for himself is not counted and never stopped.
import { tidy } from './phrases.mjs';

export const USUAL = 25;
export function parseLimit(said) {
  const t = tidy(said).replace(/[’]/g, "'").replace(/^(?:(?:hey|ok|okay)[, ]+)?(?:jarvis[, ]+)?(?:please )?/i, '').replace(/[.!?]+$/, ''); let m;
  if ((m = /^(?:set (?:a |the |my )?(?:daily )?(?:helper|agent|subagent)s?(?:'s)? (?:daily )?limit (?:to|at|of)|(?:limit|cap) (?:the |my |your )?(?:helpers|agents|subagents) (?:to|at)|(?:start |use )?(?:no more than|at most)) (\d{1,3})(?: (?:helpers|agents|subagents))?(?: (?:a|per) day)?$/i.exec(t)) && /helper|agent/i.test(t)) return { do: 'set', n: +m[1] };
  if (/^(?:remove|turn off|no) (?:the |my )?(?:daily )?(?:helper|agent|subagent) limit$/i.test(t)) return { do: 'off' };
  if (/^(?:what(?:'s| is) (?:the |my )?(?:daily )?(?:helper|agent|subagent) limit|how many (?:helpers|agents|subagents) (?:did you (?:start|use)|have you (?:started|used)|ran)(?: by yourself)? today)$/i.test(t)) return { do: 'say' }; return null;
}
/** config: his settings (helperLimit, helperDay). save() keeps them. */
export function createHelperLimit({ config, save, now = Date.now, changed = () => {} }) {
  const day = () => new Date(now()).toLocaleDateString('en-CA'), limit = () => (Number.isInteger(config.helperLimit) ? config.helperLimit : USUAL), used = () => (config.helperDay?.day === day() ? config.helperDay.n : 0);
  const say = () => (limit() ? `I started ${used()} of ${limit()} helpers by myself today. What you ask for yourself is not counted.` : `I started ${used()} helpers by myself today. There is no limit.`);
  return {
    /** Before a helper starts on Jarvis's own account. → null, or why not */
    take() { if (limit() && used() >= limit()) return `That is the limit for today: ${limit()} helpers I start by myself. Say “limit the helpers to ${limit() + 10}” for more.`; config.helperDay = { day: day(), n: used() + 1 }; save(); changed(); return null; },
    said(t) { const c = parseLimit(t); if (!c) return null; if (c.do === 'say') return Promise.resolve(say()); config.helperLimit = c.do === 'off' ? 0 : Math.min(200, c.n || 1); save(); changed(); return Promise.resolve(config.helperLimit ? `At most ${config.helperLimit} helpers a day that I start by myself.` : 'No limit any more.'); }, line: say,
  };
}
