// Never wait on a model that is at its limit. The library retries a full model up to ten times (about three minutes) without a word, and that is what
// "I am still working on it" was: the free day limit of Gemini was used up. Here the first "try again later" ends that call, and the next model takes over.
export const busyError = (model, reason) => Object.assign(new Error(`429 RESOURCE_EXHAUSTED: ${model} is at its limit (${reason})`), { hop: true });

/** The same events, but the first retry because the model is full or down ends them with an error a limit is read from; so does no sign of life at all
 *  within firstMs (0: wait as long as it takes). patient: one hiccup of the server is not the end of it. A silent
 *  retry is the library mending the request itself. may(): is there another model to go to? stop() must end the call itself. */
export async function* noWaiting(events, { model, may = () => true, stop = () => {}, firstMs = 0, patient = false, now = Date.now }) {
  const it = events[Symbol.asyncIterator](), end = (why) => { stop(); throw busyError(model, why); }, until = now() + firstMs; let begun = !firstMs;
  try {
    for (;;) {
      let t; const next = it.next(), r = begun ? await next : await Promise.race([next, new Promise((res) => { t = setTimeout(res, Math.max(0, until - now()), 'silent'); })]); clearTimeout(t);
      let e = r;
      if (r === 'silent') { begun = true; next.catch(() => {}); if (may()) end('no answer'); e = await next; } // nobody else to ask: wait for this one after all
      if (e.done) return; e = e.value;
      if (e?.type === 'retry') { const hiccup = patient && !/rate_limit/.test(String(e.reason)) && (e.attempt ?? 1) < 2; if (!e.silent && !hiccup && /rate_limit|overloaded|provider|server|api_error/.test(String(e.reason)) && may(e)) end(e.reason); }
      else if (/^(?:text_delta|thinking_delta|toolcall_delta|tool_call_start|server_tool_call|turn_end|agent_done|error)$/.test(e?.type)) begun = true;
      yield e;
    }
  } finally { void Promise.resolve(it.return?.()).catch(() => {}); }
}

/** Asks the first; the next one joins when it fails or has said nothing for `gap` ms. → the first real answer, or null after `limit` ms. asks: [async () => text] */
export function firstAnswer(asks, { gap = 1200, limit = 9000, good = (t) => !!String(t ?? '').trim() } = {}) {
  return new Promise((res) => {
    let i = 0, open = 0, over = false, timer = null; const end = (v) => { if (over) return; over = true; clearTimeout(timer); clearTimeout(cap); res(v); }, cap = setTimeout(end, limit, null);
    const next = () => {
      clearTimeout(timer); if (over) return; if (i >= asks.length) { if (!open) end(null); return; }
      const ask = asks[i++]; open++;
      Promise.resolve().then(ask).then((t) => { open--; if (good(t)) end(t); else next(); }, () => { open--; next(); });
      if (i < asks.length) timer = setTimeout(next, gap);
    };
    next();
  });
}
