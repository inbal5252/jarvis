// A real ringtone on his iPhone. A web app can only show a notification with Apple's short sound, so the ringing is done by Bark, a free iPhone app
// that repeats a sound for 30 seconds. He puts Bark's address in once. The notification has Jarvis's name and picture (Bark's own icon is only the small
// badge that iOS puts on it), and pressing it opens his own call page, which answers by itself. Only "Incoming call from Jarvis" and the private address of
// this Mac go through Bark, never why he calls: Bark's server and Apple see that much. The address opens for his own devices only (Tailscale).
export const BARK = 'https://api.day.app/push', SECRET = 'bark-key';
export const OWN_TONE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/; // a sound he added in Bark himself, by its name there
const CALL_ID = 'jarvis-call'; // the second ring takes the place of the first, and it goes away once the call is over
export const TONES = ['multiwayinvitation', 'minuet', 'calypso', 'bloom', 'telegraph'];

/** The key out of what he pasted: Bark's example address, or the key alone. Only Bark's own server is ever used. */
export function readBark(text) {
  const t = String(text ?? '').trim(), m = /^(?:https:\/\/)?api\.day\.app\/([A-Za-z0-9]{12,64})(?:[/?#].*)?$/i.exec(t) ?? /^([A-Za-z0-9]{12,64})$/.exec(t); return m ? m[1] : null;
}
/** secrets: { get(name), set(name, value) }; config.ringTone: one of TONES */
/** inApp(): what opens the app on his Home Screen, when that is known to work (hey.mjs); a plain link opens Safari. */
export function createRinger({ secrets, config = {}, save = () => {}, fetchImpl = fetch, log = () => {}, address = () => null, inApp = () => null }) {
  const tone = () => (OWN_TONE.test(config.ringTone ?? '') ? config.ringTone : TONES[0]);
  let on = null;
  const key = async () => { const k = await Promise.resolve(secrets.get(SECRET)).catch(() => null); on = !!k; return k || null; };
  async function send(k, title, body, more = {}) {
    const at = String(address() ?? '').replace(/\/$/, '');
    try {
      const r = await fetchImpl(BARK, { method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json; charset=utf-8' }, signal: AbortSignal.timeout(8000), body: JSON.stringify(more.delete ? { device_key: k, id: CALL_ID, delete: '1' } : { device_key: k, title, body, sound: tone(), call: '1', ...(config.ringLoud === true ? { level: 'critical', volume: '5' } : { level: more.under ? 'active' : 'timeSensitive' }), group: 'Jarvis', isArchive: '0', ...(at ? { icon: `${at}/icon-180.png` } : {}), ...(at && more.answer ? { url: inApp() ?? `${at}/?answer`, id: CALL_ID } : {}) }) });
      const j = await r.json().catch(() => ({})), ok = r.ok && (j.code == null || j.code === 200); log('ringer', { ok, status: r.status }); return ok;
    } catch (e) { log('ringer', { ok: false, error: String(e?.name ?? 'error').slice(0, 40) }); return false; }
  }
  void key();
  return {
    view: () => ({ on: on === true, tone: tone(), tones: TONES, own: TONES.includes(tone()) ? null : tone(), loud: config.ringLoud === true }),
    // under: Jarvis's own notification comes right after, on top. A Time Sensitive one stays pinned at the top of the Lock Screen, above it, and pressing
    // Bark's goes through Bark and Shortcuts (about ten seconds), so then Bark's is an ordinary one and Jarvis's own, which opens the app at once, is on top.
    async ring({ under = false } = {}) { const k = await key(); return k ? send(k, 'Incoming call from Jarvis', 'Tap to answer', { answer: true, under }) : false; },
    /** One ordinary Time Sensitive notification with words, for Siri to read in his AirPods (announce.mjs). */
    async say(title, body) {
      const k = await key(); if (!k) return false;
      try { const r = await fetchImpl(BARK, { method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json; charset=utf-8' }, signal: AbortSignal.timeout(8000), body: JSON.stringify({ device_key: k, title, body, level: 'timeSensitive', group: 'Jarvis', isArchive: '0' }) }); log('ringer', { ok: r.ok, status: r.status, say: true }); return r.ok; } catch { return false; }
    },
    /** The call was answered or refused somewhere else: the ringing stops. */
    async hush() { const k = await key(); return k ? send(k, '', '', { delete: true }) : false; },
    async set(text) {
      const k = readBark(text); if (!k) return { ok: false, say: 'That is not Bark’s address. In Bark, copy the first line on its main screen: it starts with https://api.day.app/' };
      if (!(await send(k, 'Jarvis', 'This is how I ring.'))) return { ok: false, say: 'Bark did not accept it. Copy the address from Bark again, and check that Bark may send notifications.' };
      await secrets.set(SECRET, k); on = true; return { ok: true, say: 'It should be ringing now.' };
    },
    async tone(name) { name = String(name ?? '').trim().replace(/\.(?:caf|wav|m4a|m4r|mp3|aiff?)$/i, ''); if (!OWN_TONE.test(name)) return { ok: false, say: 'Write the sound’s name exactly as Bark shows it: letters, numbers, - and _ only.' }; config.ringTone = name; save(); const k = await key(); if (k) await send(k, 'Jarvis', 'This is how I ring.'); return { ok: true, say: 'It should be ringing now.' }; },
    /** Rings although the iPhone is on silent or in a Focus (Apple's critical alert, which Bark has to be allowed to use). */
    async loud(yes) { config.ringLoud = yes === true; save(); const k = await key(); if (k) await send(k, 'Jarvis', 'This is how I ring.'); return { ok: true, say: yes ? 'It should ring now, also on silent. If not, allow Critical Alerts for Bark in the iPhone’s Settings, Notifications.' : 'Off. On silent I stay quiet.' }; },
    async off() { await secrets.set(SECRET, ''); on = false; return { ok: true, say: 'Off. Calls use the normal notification sound.' }; },
  };
}
