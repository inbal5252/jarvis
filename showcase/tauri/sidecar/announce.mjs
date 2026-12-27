// Jarvis in his AirPods: the iPhone reads notifications out (Settings, Notifications, Announce Notifications). This decides which of Jarvis's notifications
// are read, writes them as something short to hear, keeps quiet hours, and watches for a message from the people he marked important.
// A web app's notification can't be marked Time Sensitive (the web has no such setting), so: what should not be read is sent without sound, and for a
// Time Sensitive one he can let the free app Bark repeat it (ringer.mjs; those words then pass through Bark's server).
import { toE164 } from './messages.mjs';

export const KINDS = { leave: 'Time to leave', reply: 'Messages from important people', job: 'A job is done', call: 'Result of a call I made', reminder: 'Reminders' };
export function kindOf({ title = '', body = '' }) {
  if (/^time to (?:go|leave)/i.test(title) || /^time to leave/i.test(body)) return 'leave';
  if (/^reminder/i.test(title)) return 'reminder';
  if (/^call result/i.test(title)) return 'call';
  if (/^message from /i.test(title)) return 'reply';
  if (/^(?:ready|done|not finished|an agent stopped)$/i.test(title) || /\bjobs? (?:is|are) done\b/i.test(body)) return 'job';
  return 'other';
}
/** Short, and nothing that sounds bad read aloud. */
export const spoken = (t, n = 180) => { const s = String(t ?? '').replace(/https?:\/\/\S+/g, 'a link').replace(/\[\[[^\]]*\]\]|[*_#`>]/g, ' ').replace(/\s*Press to open Waze\./i, '').replace(/\s+/g, ' ').trim(); return s.length <= n ? s : `${s.slice(0, n).replace(/\s+\S*$/, '')}…`; };
const mins = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };
export function inQuiet(q, at) { if (!q?.from || !q?.to) return false; const d = new Date(at), x = d.getHours() * 60 + d.getMinutes(), a = mins(q.from), b = mins(q.to); return a === b ? false : a < b ? x >= a && x < b : x >= a || x < b; }
export function parseQuiet(text) {
  const m = /^\s*(\d{1,2})(?::(\d{2}))?\s*(?:to|-|–|until|עד)\s*(\d{1,2})(?::(\d{2}))?\s*$/i.exec(String(text ?? '')); if (!m || m[1] > 23 || m[3] > 23 || (m[2] ?? 0) > 59 || (m[4] ?? 0) > 59) return null;
  const f = (h, mm) => `${String(h).padStart(2, '0')}:${mm ?? '00'}`; return { from: f(m[1], m[2]), to: f(m[3], m[4]) };
}

/**
 * createAnnounce({ config, save(), bark: async (title, body) -> bool | null, barkReady() -> bool, contacts, readChat, tell({ title, body }), region(), changed(), log, now })
 *   config.announce: { on, off: [kinds he switched off], quiet: { from, to }, bark, people: [names] }
 */
export function createAnnounce({ config, save = () => {}, bark = null, barkReady = () => false, contacts = null, readChat = null, tell = () => {}, region = () => 'IL', changed = () => {}, log = () => {}, now = Date.now }) {
  const cfg = () => config.announce ?? {}, put = (p) => { config.announce = { ...cfg(), ...p }; save(); changed(); };
  const sent = new Map(), seen = new Map();
  /** A notification on its way to his phone → the same one, shaped. Off, or a ringing call: untouched. */
  function shape(msg) {
    const c = cfg(); if (!c.on || msg.ring) return msg;
    const kind = kindOf(msg), hush = inQuiet(c.quiet, now()) || (c.off ?? []).includes(kind);
    if (hush) return { ...msg, quiet: true };
    if (kind === 'other') return msg;
    const out = { ...msg, body: spoken(msg.body) };
    if (c.bark && bark && barkReady()) { const k = `${out.title}|${out.body}`, t = now(); for (const [x, at] of sent) if (t - at > 15_000) sent.delete(x); if (!sent.has(k)) { sent.set(k, t); void Promise.resolve(bark(out.title, out.body)).catch(() => {}); } return { ...out, quiet: true }; } // once, however many phones; Bark is the one with the sound
    return out;
  }
  /** push: webpush.mjs's object. */
  const wrap = (push) => ({ publicKey: () => push.publicKey(), send: (sub, msg) => push.send(sub, shape(msg)) });
  /** Once a minute: something new from an important person? Only one-to-one iMessage and SMS chats on this Mac. */
  async function tick() {
    const c = cfg(); if (!c.on || (c.off ?? []).includes('reply') || !contacts || !readChat) return 0;
    let told = 0;
    for (const name of (c.people ?? []).slice(0, 5)) {
      const r = await contacts.find(name).catch(() => null), m = r?.ok ? r.matches?.[0] : null; if (!m) continue;
      let latest = null;
      for (const p of (m.phones ?? []).slice(0, 3)) {
        const address = toE164(p.value, region()); if (!address) continue;
        const got = await readChat({ address, limit: 5 }).catch(() => null); if (!got?.ok) { if (got && got.canRead === false) log('announce', { event: 'no_access' }); continue; }
        for (const x of got.messages ?? []) if (!x.fromMe && x.text && (!latest || x.at > latest.at)) latest = x;
      }
      const before = seen.get(name); if (!latest) { if (before == null) seen.set(name, 0); continue; }
      seen.set(name, Math.max(latest.at, before ?? 0));
      if (before != null && latest.at > before && now() - latest.at < 10 * 60_000) { told++; tell({ title: `Message from ${name}`, body: spoken(latest.text) }); }
    }
    return told;
  }
  /** One button or box of the card. → a line for him, or null. */
  function act(what, text = '') {
    const [k, v] = String(what).split(/:(.*)/s);
    if (k === 'on') { put({ on: !cfg().on }); return cfg().on ? 'On. Now set up your iPhone: see AirPods on the Connect page.' : 'Off. Notifications come as before.'; }
    if (k === 'kind' && KINDS[v]) { const off = new Set(cfg().off ?? []); if (off.has(v)) off.delete(v); else off.add(v); put({ off: [...off] }); return null; }
    if (k === 'bark') { put({ bark: !cfg().bark }); return cfg().bark ? (barkReady() ? 'Those notifications now pass through Bark’s server, words included.' : 'Set up the Ringtone (Bark) under Calls first.') : null; }
    if (k === 'quiet') { const q = parseQuiet(text); if (!q) return 'Write it like this: 22:00 to 8:00.'; put({ quiet: q }); return null; }
    if (k === 'quietoff') { put({ quiet: null }); return null; }
    if (k === 'person') { const n = String(text).replace(/\s+/g, ' ').trim().slice(0, 60); if (!n) return null; if ((cfg().people ?? []).length >= 5) return 'Five people at most.'; put({ people: [...new Set([...(cfg().people ?? []), n])] }); return `I tell you when ${n} writes. It needs Full Disk Access on your Mac.`; }
    if (k === 'personoff') { put({ people: (cfg().people ?? []).filter((n) => n !== v) }); return null; }
    return null;
  }
  function cards() {
    const c = cfg(), q = c.quiet;
    return [{ title: 'Read to my AirPods', zone: 'side', tuck: true, hint: c.on ? 'On' : 'Off', switches: [{ label: 'Choose what is read out', do: 'an:on', on: !!c.on }, ...(c.on ? [...Object.entries(KINDS).map(([k, label]) => ({ label, do: `an:kind:${k}`, on: !(c.off ?? []).includes(k) })), { label: 'Also through Bark, as Time Sensitive', do: 'an:bark', on: !!c.bark }] : [])],
      note: c.on ? `What is switched off, and everything in quiet hours${q ? ` (${q.from} to ${q.to})` : ''}, arrives without sound.` : 'When off, notifications come as before.' },
    ...(c.on ? [{ title: 'Important people', zone: 'side', tuck: true, hint: String((c.people ?? []).length), lines: (c.people ?? []).map((n) => ({ text: n, off: `an:personoff:${n}` })), add: { hint: 'A name in your Contacts', do: 'an:person', button: 'Add' } },
      { title: 'Announce quiet hours', zone: 'side', tuck: true, hint: q ? `${q.from} to ${q.to}` : 'None', add: { hint: '22:00 to 8:00', do: 'an:quiet', button: 'Set' }, buttons: q ? [{ label: 'Remove', do: 'an:quietoff' }] : [] }] : [])];
  }
  /** The Connect page: the iPhone steps. */
  const guide = () => ({ title: 'AirPods', zone: 'side', tuck: true, hint: 'Hands-free and read out', lines: [
    { text: '1. Make the phrase', sub: 'Shortcuts app, plus, add the action Run Shortcut, choose Hey Jarvis, name the new one Jarvis. (Make Hey Jarvis first, below.)' },
    { text: '2. AirPods hold', sub: 'Settings, your AirPods, Press and Hold AirPods, choose Siri.' },
    { text: '3. Talk', sub: 'Hold the AirPod or say “Hey Siri”, then “Jarvis”. The iPhone must be unlocked for the app to open.' },
    { text: '4. Read out', sub: 'Settings, Notifications, Announce Notifications, turn it on, then tap Jarvis and allow all its notifications.' },
    { text: '5. Time Sensitive', sub: 'If Jarvis is not in that list: set up Bark (Calls, Ringtone), turn on “Also through Bark”, and allow Bark in Announce Notifications and Time Sensitive.' },
  ], note: 'Siri reads a notification only while you wear the AirPods and the iPhone is locked.' });
  return { shape, wrap, tick, act, cards, guide };
}
