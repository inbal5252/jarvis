// Native notifications from the Jarvis app (reminders, proactive suggestions). The shell shows them (notify_native {id, title, body}); a click
// comes back as notify_click {id} and a failure as notify_result {id, ok:false, reason}. The id is opaque and random: it maps, here only, to what
// the notification is about (a reminder's id, a suggestion's id), so a click can never carry or choose text. The text is never stored or logged here.
import { randomBytes } from 'node:crypto';

const ID = /^n[0-9a-f]{16}$/;
const TTL_MS = 24 * 3_600_000, MAX = 60, LATEST_MS = 30 * 60_000, RETRY_MS = 5 * 60_000;

/** createNotices({ send, enabled(kind) → bool (the switch for that kind), now }) → { post, resolve, result, available, test } */
export function createNotices({ send, enabled = () => true, now = Date.now, ttlMs = TTL_MS } = {}) {
  const entries = new Map(); // id -> { kind, ref, at, onFail }
  let unavailable = false, failedAt = 0; // the shell could not show one (denied in System Settings, or it failed): until one works again; after RETRY_MS one attempt is let through
  const sweep = () => { for (const [id, e] of entries) if (now() - e.at > ttlMs) entries.delete(id); while (entries.size > MAX) entries.delete(entries.keys().next().value); };

  /** Ask the shell for a notification. → the opaque id, or null when it is switched off or known to be unavailable (the caller then uses the chip or speech). force: try anyway (the test button). */
  function post({ kind, ref, title = 'Jarvis', body, onFail = null, force = false }) {
    if (!enabled(kind) || !kind || !ref) return null;
    if (unavailable && !force) { if (now() - failedAt < RETRY_MS) return null; failedAt = now(); } // a retry: only one per pause, a failure latches it again
    sweep();
    const id = `n${randomBytes(8).toString('hex')}`;
    try { send({ type: 'notify_native', id, title: String(title).slice(0, 60), body: String(body ?? '').replace(/\s+/g, ' ').trim().slice(0, 240) }); } catch { return null; }
    entries.set(id, { kind, ref: String(ref).slice(0, 200), at: now(), onFail });
    return id;
  }
  /** A click: the id as the shell sent it. A known, fresh id → { kind, ref }. No id at all (the shell could not tell which one) → the newest reminder, if it is recent. Anything else → null. */
  function resolve(id) {
    sweep();
    if (id == null || id === '') {
      const last = [...entries.entries()].filter(([, e]) => e.kind === 'reminder').at(-1); // read-only effect only: a click never starts a suggestion without its id
      return last && now() - last[1].at <= LATEST_MS ? { id: last[0], kind: last[1].kind, ref: last[1].ref } : null;
    }
    if (typeof id !== 'string' || !ID.test(id)) return null;
    const e = entries.get(id);
    return e ? { id, kind: e.kind, ref: e.ref } : null;
  }
  /** The shell's verdict on one notification. A failure marks notifications unavailable and runs that one's fallback (it is not lost). */
  function result({ id, ok, reason } = {}) {
    if (ok === true) { unavailable = false; return; }
    unavailable = true; failedAt = now();
    const e = typeof id === 'string' ? entries.get(id) : null;
    if (e?.onFail) { const f = e.onFail; e.onFail = null; try { f(String(reason ?? '').slice(0, 80)); } catch { /* the fallback never breaks the shell's message */ } }
  }
  return { post, resolve, result, available: () => !unavailable, size: () => entries.size };
}
