// How a proactive suggestion reaches Inbal and what a click does. Three channels, none of them a model:
//  1. a chip in the capsule (host.js kind 'suggest': click only, no keyboard focus, never over a reply or a question): works in Live too;
//  2. a native notification from the Jarvis app (the shell shows it; a click comes back as proactive_accept);
//  3. the sentence read aloud, only when it is quiet and Live is off (Live is never interrupted by speech).
// A suggestion starts its task at most once, only while it is fresh (six hours) and not dismissed. Nothing here calls a model or logs the text.
/** The gates for the suggestion desk. In Live it says nothing (a chip and a notification only), so an open mic and the auto-listen between turns do not hold it;
 *  Jarvis speaking, a turn, a real question and a take being processed still do. */
export function proactiveGates(g, { live = false, processing = false } = {}) {
  return live ? { ...g, voice: !!processing, autoListen: false } : g;
}
const TTL_MS = 6 * 3_600_000, KEEP = 8;

export function createSuggestions({ showChip, notify = () => {}, speak = () => {}, run, onDismiss = () => {}, now = Date.now, ttlMs = TTL_MS } = {}) {
  const items = new Map(); // id -> { text, task, at, state: 'open' | 'done' | 'dismissed' }
  const choicesFor = (item) => (item?.task ? ['Do it', 'Not now'] : ['OK', 'Not now']);
  const fresh = (i) => i && i.state === 'open' && now() - i.at <= ttlMs;

  function accept(id) {
    const i = items.get(id);
    if (!fresh(i) || !i.task) { if (i && fresh(i) && !i.task) i.state = 'done'; return false; }
    i.state = 'done';
    try { run(i.task); } catch { /* the chat reports its own failures */ }
    return true;
  }
  function dismiss(id) {
    const i = items.get(id);
    if (!i || i.state !== 'open') return false;
    i.state = 'dismissed';
    try { onDismiss(id); } catch { /* never breaks */ }
    return true;
  }
  /** item: { id, text, task }. opts.live: Live is on (no speech). opts.quiet (default true): nothing else is being said. */
  function deliver(item, { live = false, quiet = true } = {}) {
    if (!item?.id || !item.text) return false;
    items.set(item.id, { text: item.text, task: item.task ?? null, at: now(), state: 'open' });
    while (items.size > KEEP) items.delete(items.keys().next().value);
    try { notify({ type: 'notify_native', id: item.id, title: 'Jarvis', body: String(item.text).slice(0, 240) }); } catch { /* the chip still shows */ }
    try { showChip({ id: item.id, text: item.text, choices: choicesFor(item) }); } catch { /* the notification still goes */ }
    if (!live && quiet) { try { speak(item.text); } catch { /* the text is already on screen */ } }
    return true;
  }
  return { deliver, accept, dismiss, choicesFor, open: () => [...items.entries()].filter(([, i]) => fresh(i)).map(([id]) => id) };
}

/** A message from the overlay's chip (suggestion_answer {id, action: 'accept' | 'dismiss'}) or the shell's notification click (proactive_accept / proactive_dismiss {id}).
 *  Only a known, fresh, open id does anything, and only its stored task runs. closeChip(id) takes the chip off the screen. → true when something happened. */
export function handleSuggestionMessage(m, S, closeChip = () => {}) {
  const id = typeof m?.id === 'string' ? m.id.slice(0, 200) : '';
  if (!id) return false;
  let act = null;
  if (m.type === 'suggestion_answer') act = m.action === 'accept' ? 'accept' : m.action === 'dismiss' ? 'dismiss' : null;
  else if (m.type === 'proactive_accept') act = 'accept';
  else if (m.type === 'proactive_dismiss') act = 'dismiss';
  if (!act) return false;
  const ok = act === 'accept' ? S.accept(id) : S.dismiss(id);
  if (ok) { try { closeChip(id); } catch { /* never breaks */ } }
  return ok;
}
