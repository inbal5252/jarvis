// Which model plans a mission: the strongest one (by costTier, as brain.mjs ranks them) that can run as text right now.
// Pure: sidekick.mjs passes what it knows. A Gemini Live voice model can't plan, so when the chat model is a Live one and
// nothing else is configured, the best text model among the signed-in providers is used instead.
const COST_RANK = { low: 0, medium: 1, high: 2 };

/**
 * candidates: [{ provider, model }] already usable (hybrid models, the chat model); fallbacks: backup models, same shape;
 * providers: the signed-in providers; defaultModelOf(provider) → model id | null (may throw); canPlan(provider, model);
 * tierOf(model) → 'low' | 'medium' | 'high'; live: the chat model is a Live voice model; panel: where the Model page is.
 * Returns { provider, model } or throws an Error saying why not.
 */
export function pickPlanner({ candidates = [], fallbacks = [], providers = [], defaultModelOf = () => null, canPlan = () => true, tierOf = () => undefined, live = false, panel = 'the app', purpose = 'plan a mission', liveHint = "Live voice models can't plan; sign in to a text model on the Model page." }) {
  const pool = [...candidates];
  if (!pool.length) {
    for (const f of fallbacks) if (f?.provider && f?.model && canPlan(f.provider, f.model)) pool.push({ provider: f.provider, model: f.model });
    for (const p of providers) {
      let id = null;
      try { id = defaultModelOf(p); } catch { /* no default for this provider */ }
      if (id && canPlan(p, id)) pool.push({ provider: p, model: id });
    }
  }
  let best = null;
  for (const c of pool) { const r = COST_RANK[tierOf(c.model)] ?? -1; if (!best || r > best.r) best = { provider: c.provider, model: c.model, r }; }
  if (!best) throw new Error(`No AI model is ready to ${purpose}. Check the Model page in ${panel}.${live ? ` ${liveHint}` : ''}`);
  return { provider: best.provider, model: best.model };
}

/**
 * The model for background calls (compaction, memory, lessons, skill learning): the chat model, unless that is a Live voice
 * model (it only supports bidiGenerateContent, so a one-shot call fails): then the same non-Live choice the planner uses.
 * `isLive(id)` says which ids are Live; the rest are pickPlanner's arguments.
 */
export function pickSide({ provider, model, isLive = () => false, canPlan = () => true, ...rest }) {
  if (!isLive(model)) return { provider, model };
  return pickPlanner({ purpose: 'summarise and remember the conversation', liveHint: "Live voice models can't do this; sign in to a text model on the Model page.", ...rest, canPlan: (p, id) => !isLive(id) && canPlan(p, id), live: true });
}

/**
 * Asks each planner in turn until one answers. routes: best first; call(route) → text; free(route): not known to be at its limit
 * (the ones that are come last, not never); failed(route, error) hears of each miss. A stop ends it at once.
 */
export async function planWith(routes, call, { signal, free = () => true, failed = () => {} } = {}) {
  let last = null;
  for (const r of [...routes.filter((x) => free(x)), ...routes.filter((x) => !free(x))]) {
    if (signal?.aborted) break;
    try { const t = String((await call(r)) ?? ''); if (t.trim()) return t; last = new Error('The planner answered nothing.'); } catch (e) { last = e; }
    if (!signal?.aborted) try { failed(r, last); } catch { /* a note never stops the planning */ }
  }
  throw last ?? new Error('No AI model could plan this.');
}
