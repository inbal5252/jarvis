// How a reminder that fires reaches Inbal: a native notification (not spoken), recorded on the list as 'not yet read'. It is read aloud only
// when he asks (the list_commitments tool / "read my reminders"), when he clicks the notification, or when 'Read reminders aloud' is on.
// When notifications are off or unavailable (denied, failed) a chip is shown instead. Everything outside is injected; no reminder text is logged here.
const MAX_SEPARATE = 3; // more than this at once: one notification that reads them all
const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

/** deps: notices (createNotices), chip({ id, text, ref }), speak(text), notifyOn(), aloudOn(), store { get(id), markRead(id), unread(), record(text) }, changed() (refresh the list) */
export function createReminderDelivery({ notices, chip = () => {}, speak = () => {}, notifyOn = () => true, aloudOn = () => false, store, changed = () => {} } = {}) {
  const safe = (f) => { try { return f(); } catch { /* a delivery never breaks the timer */ } };
  const mark = async (ref) => { try { await store.markRead(ref); } catch { /* it stays unread: shown again, never lost */ } };

  function viaChip(ref, text) { safe(() => chip({ id: `rem:${ref}`, text, ref })); return 'chip'; }
  function send(ref, text, body = text, title = 'Reminder') {
    if (notifyOn() && notices.post({ kind: 'reminder', ref, title, body, onFail: () => viaChip(ref, text) })) return 'notification';
    return viaChip(ref, text);
  }
  /** Reminders of the store that just fired (they are on the list already, unread): [{ id, text }]. */
  async function fired(list, { speak: say = true } = {}) { // say:false: the caller speaks it itself (the model's nudge when 'aloud' is on)
    const items = list.filter((c) => c?.id && c.text);
    if (!items.length) return [];
    let via;
    if (items.length > MAX_SEPARATE) via = [send('*', `${items.length} reminders`, `${items.length} reminders: ${clip(items[0].text, 80)} and more`)];
    else via = items.map((c) => send(c.id, c.text, c.text));
    if (aloudOn()) { for (const c of items) await mark(c.id); if (say) safe(() => speak(items.map((c) => c.text).join('. '))); }
    safe(changed);
    return via;
  }
  /** A reminder that has no commitment behind it (scheduled, deadline): it is recorded first. → { ref, via } */
  async function notice(text) {
    const rec = await store.record(text);
    const [via] = await fired([rec]);
    return { ref: rec.id, via };
  }
  /** Delivering something already recorded (held through a focus block). */
  const again = (ref) => { const c = store.get(ref); return c?.unread ? fired([c]) : Promise.resolve([]); };
  /** He asked for them, or clicked: ref a commitment id, or '*' for every unread one. → the texts read, marked read. */
  async function open(ref) {
    const list = ref === '*' ? store.unread() : [store.get(ref)].filter((c) => c?.unread);
    const texts = [];
    for (const c of list) { texts.push(c.text); await mark(c.id); }
    if (texts.length) { safe(() => speak(texts.join('. '))); safe(changed); }
    return texts;
  }
  /** A fallback chip was answered: it counts as read. */
  async function chipAnswered(id) {
    if (typeof id !== 'string' || !id.startsWith('rem:')) return false;
    await mark(id.slice(4)); safe(changed); return true;
  }
  // The tool path ("what are my reminders"): the unread ones are handed to the model WITHOUT marking them; they are marked read only when the
  // turn's reply was actually given (commitPresented), never when it failed, was interrupted, or the caller is an agent / unattended (attended:false).
  let shown = [];
  function present({ attended = true } = {}) {
    const list = store.unread();
    shown = attended ? list.map((c) => c.id) : [];
    return list;
  }
  async function commitPresented() { const ids = shown; shown = []; for (const id of ids) await mark(id); if (ids.length) safe(changed); return ids.length; }
  const dropPresented = () => { shown = []; };
  return { fired, notice, again, open, chipAnswered, present, commitPresented, dropPresented };
}
