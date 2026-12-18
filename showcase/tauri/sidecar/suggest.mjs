// How a proactive suggestion reaches Inbal and what a click does. Three channels, none of them a model:
//  1. a chip in the capsule (host.js kind 'suggest': click only, no keyboard focus, never over a reply or a question): works in Live too;
//  2. a native notification from the Jarvis app (the shell shows it; a click comes back as notify_click, which sidekick maps to proactive_accept);
//  3. the sentence read aloud, only when it is quiet and Live is off (Live is never interrupted by speech).
// A suggestion starts its task at most once, only while it is fresh (six hours) and not dismissed. Nothing here calls a model or logs the text.
/** The gates for the suggestion desk. In Live it says nothing (a chip and a notification only), so an open mic and the auto-listen between turns do not hold it;
 *  Jarvis speaking, a turn, a real question and a take being processed still do. */
export function proactiveGates(g, { live = false, processing = false } = {}) {
  return live ? { ...g, voice: !!processing, autoListen: false } : g;
}
const TTL_MS = 6 * 3_600_000, KEEP = 8;
// A chip the overlay has not confirmed: wait for the ack, then retry with a growing, bounded pause; give up (expire) after half an hour.
const ACK_MS = 15_000, RETRY_MS = [30_000, 60_000, 120_000, 300_000], GIVE_UP_MS = 30 * 60_000;

export function createSuggestions({ showChip, notify = () => {}, speak = () => {}, run, onDismiss = () => {}, spend = () => {}, expire = () => {}, now = Date.now, ttlMs = TTL_MS } = {}) {
  const items = new Map(); // id -> { text, task, at, state: 'open' | 'done' | 'dismissed' }
  // spend(id): the suggestion counts (daily cap, 'spoken') only once it was SHOWN: the overlay's ack, or read aloud. expire(id): given up after GIVE_UP_MS unseen.
  const offers = new Map(); // id -> { first, sentAt, tries, nextAt, state: 'sent' | 'wait' | 'expired' }
  const decline = (o) => { o.tries++; o.state = 'wait'; o.nextAt = now() + RETRY_MS[Math.min(o.tries, RETRY_MS.length) - 1]; };
  const choicesFor = (item) => (item?.task ? ['Do it', 'Not now'] : ['OK', 'Not now']);
  const fresh = (i) => i && i.state === 'open' && now() - i.at <= ttlMs;

  function accept(id) {
    if (offers.has(id)) ack(id, true); // answered from the notification before the chip's ack: it was seen
    const i = items.get(id);
    if (!fresh(i) || !i.task) { if (i && fresh(i) && !i.task) i.state = 'done'; return false; }
    i.state = 'done';
    try { run(i.task); } catch { /* the chat reports its own failures */ }
    return true;
  }
  function dismiss(id) {
    if (offers.has(id)) ack(id, true);
    const i = items.get(id);
    if (!i || i.state !== 'open') return false;
    i.state = 'dismissed';
    try { onDismiss(id); } catch { /* never breaks */ }
    return true;
  }
  /** item: { id, text, task, kind?, ref? } (kind/ref ride on the notification so a click can be mapped). opts.live: Live is on (no speech). opts.quiet (default true): nothing else is being said.
   *  opts.aloud (default true): false never reads it out (reminders: only when asked). opts.native (default true): false leaves the notification out (switched off, or the shell cannot show one). */
  function deliver(item, { live = false, quiet = true, aloud: mayRead = true, native = true } = {}) {
    if (!item?.id || !item.text) return false;
    const again = offers.get(item.id);
    if (again?.state === 'expired') return false;
    items.set(item.id, { text: item.text, task: item.task ?? null, at: items.get(item.id)?.at ?? now(), state: 'open' });
    while (items.size > KEEP) items.delete(items.keys().next().value);
    if (!again && native) { try { notify({ type: 'notify_native', id: item.id, title: 'Jarvis', body: String(item.text).slice(0, 240), ...(item.kind ? { kind: item.kind } : {}), ...(item.ref ? { ref: item.ref } : {}) }); } catch { /* the chip still shows */ } }
    const aloud = !again && !live && quiet && mayRead;
    if (aloud) { try { speak(item.text); } catch { /* the text is already on screen */ } }
    if (aloud) { offers.delete(item.id); try { spend(item.id); } catch { /* never breaks */ } } // read aloud: delivered
    else offers.set(item.id, { first: again?.first ?? now(), sentAt: now(), tries: again?.tries ?? 0, nextAt: Infinity, state: 'sent' });
    try { showChip({ id: item.id, text: item.text, choices: choicesFor(item) }); } catch { /* the notification still goes */ }
    return true;
  }
  /** Should the desk leave this one alone for now: awaiting the overlay's answer, waiting out a backoff, or expired? */
  function hold(id) {
    const o = offers.get(id);
    if (!o) return false;
    if (o.state === 'expired') return true;
    if (now() - o.first > GIVE_UP_MS) { o.state = 'expired'; try { expire(id); } catch { /* never breaks */ } return true; }
    if (o.state === 'sent' && now() - o.sentAt > ACK_MS) decline(o); // no answer: treated as declined
    return o.state === 'sent' || now() < o.nextAt;
  }
  /** The overlay's answer to a chip: shown (spend it) or declined (keep it queued, retry later). → true when it changed anything. */
  function ack(id, shown) {
    const o = offers.get(id);
    if (!o || o.state === 'expired') return false;
    if (shown) { offers.delete(id); try { spend(id); } catch { /* never breaks */ } return true; }
    decline(o); return true;
  }
  return { deliver, hold, ack, accept, dismiss, choicesFor, open: () => [...items.entries()].filter(([, i]) => fresh(i)).map(([id]) => id) };
}

/** A message from the overlay's chip (suggestion_answer {id, action: 'accept' | 'dismiss'}) or the shell's notification click (proactive_accept / proactive_dismiss {id}).
 *  Only a known, fresh, open id does anything, and only its stored task runs. closeChip(id) takes the chip off the screen. → true when something happened. */
export function handleSuggestionMessage(m, S, closeChip = () => {}) {
  const id = typeof m?.id === 'string' ? m.id.slice(0, 200) : '';
  if (!id) return false;
  if (m.type === 'suggestion_shown' || m.type === 'suggestion_declined') return S.ack(id, m.type === 'suggestion_shown');
  let act = null;
  if (m.type === 'suggestion_answer') act = m.action === 'accept' ? 'accept' : m.action === 'dismiss' ? 'dismiss' : null;
  else if (m.type === 'proactive_accept') act = 'accept';
  else if (m.type === 'proactive_dismiss') act = 'dismiss';
  if (!act) return false;
  const ok = act === 'accept' ? S.accept(id) : S.dismiss(id);
  try { closeChip(id); } catch { /* never breaks */ } // the chip is answered either way (an OK chip has nothing to run): its id is not kept
  return ok;
}
