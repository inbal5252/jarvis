// How a proactive suggestion reaches Inbal and what a click does. Three channels, none of them a model:
//  1. a chip on the pill (an ask card with "Do it" / "Not now"): always works, also in Live and with notifications blocked;
//  2. a native notification from the Jarvis app (the shell shows it; a click comes back as proactive_accept);
//  3. the sentence read aloud, only when it is quiet and Live is off (Live is never interrupted by speech).
// A suggestion starts its task at most once, only while it is fresh (six hours) and not dismissed. Nothing here calls a model or logs the text.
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
    let chip = null;
    try { chip = showChip({ id: item.id, text: item.text, choices: choicesFor(item) }); } catch { /* the notification still goes */ }
    Promise.resolve(chip)
      .then((answer) => { if (answer === 'Do it') accept(item.id); else if (answer === 'Not now') dismiss(item.id); else if (answer === 'OK') { const i = items.get(item.id); if (i) i.state = 'done'; } }, () => {});
    if (!live && quiet) { try { speak(item.text); } catch { /* the text is already on screen */ } }
    return true;
  }
  return { deliver, accept, dismiss, choicesFor, open: () => [...items.entries()].filter(([, i]) => fresh(i)).map(([id]) => id) };
}
