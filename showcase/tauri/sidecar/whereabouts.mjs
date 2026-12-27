// Where he is, from the Jarvis Companion iPhone app (JarvisHealth folder). The app posts to this Mac over his own Tailscale address with the health key.
//  - Kept in one file in his Data folder: only the latest place, his home, today's leave/arrive events, and the place reminders still waiting. Nothing is sent on.
//  - Never logged: only the event name.
import fs from 'node:fs';
import path from 'node:path';

export const WHERE_PATH = '/api/whereabouts';
const EVENTS = ['moved', 'left_home', 'arrived_home'];
const DAY = 864e5, FRESH = 12 * 36e5, FIRE_WITHIN = 2 * 36e5, NEAR_M = 250, AWAY_M = 5000;

const WHEN = '(?:when|once|as soon as|after) i(?:[\'’]?m)? ?(leave(?: (?:home|the house))?|left(?: home| the house)?|get (?:back )?home|come (?:back )?home|arrive (?:at )?home|am (?:back )?home|(?:back )?home)';
const AFTER = new RegExp(`^remind me (?:to |that |about )?(.{2,200}?),? ${WHEN}$`, 'i'), BEFORE = new RegExp(`^${WHEN},? remind me (?:to |that |about )?(.{2,200})$`, 'i'), MIDDLE = new RegExp(`^remind me ${WHEN},? (?:to |that |about )(.{2,200})$`, 'i');
const side = (w) => (/^(?:leave|left)/i.test(w) ? 'leave' : 'arrive');
/** His words (already tidied, without "Jarvis") → { kind: 'whereami' | 'howfar' | 'placeRemind' | 'placeForget', … } or null */
export function parseWhere(t) {
  if (/^(?:where am i(?: right)?(?: now)?|what(?:['’]s| is) my (?:current )?location)$/i.test(t)) return { kind: 'whereami' };
  if (/^(?:how far (?:am i|away am i) (?:from )?(?:my )?(?:home|house)|how far is (?:it (?:to )?|my )?(?:home|house)(?: from here)?|how far from home am i)(?: now)?$/i.test(t)) return { kind: 'howfar' };
  if (/^(?:delete|remove|cancel|clear|forget) (?:all )?(?:my |the )?(?:place|location|home) reminders?$/i.test(t)) return { kind: 'placeForget' };
  let m = AFTER.exec(t); if (m) return { kind: 'placeRemind', text: m[1].trim(), on: side(m[2]) };
  m = BEFORE.exec(t) ?? MIDDLE.exec(t); return m ? { kind: 'placeRemind', text: m[2].trim(), on: side(m[1]) } : null;
}

export function metres(a, b) {
  const r = Math.PI / 180, x = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lon - a.lon) * r / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(x)));
}
const spot = (o) => (o && Number.isFinite(o.lat) && Number.isFinite(o.lon) && Math.abs(o.lat) <= 90 && Math.abs(o.lon) <= 180 ? { lat: o.lat, lon: o.lon } : null);

/** dir: his Data folder (null: memory only). set(away, by): presence.mjs. remind(text): delivers a reminder. */
export function createWhereabouts({ dir = null, set = () => {}, remind = () => {}, changed = () => {}, log = () => {}, now = Date.now } = {}) {
  const file = dir ? path.join(dir, 'whereabouts.json') : null;
  let s = {}; try { if (file) s = JSON.parse(fs.readFileSync(file, 'utf8')) ?? {}; } catch { /* none yet */ }
  const save = () => { if (!file) return; fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(`${file}.tmp`, JSON.stringify(s), { mode: 0o600 }); fs.renameSync(`${file}.tmp`, file); };
  const day = (t) => new Date(t).toDateString(), today = () => (s.events ?? []).filter((e) => day(e.at) === day(now()));
  const waiting = () => s.reminders ?? [];
  const ago = (t) => { const m = Math.round((now() - t) / 60000); return m < 15 ? '' : m < 90 ? ` That was ${m} minutes ago.` : ` That was about ${Math.round(m / 60)} hours ago.`; };
  const far = (m) => (m < 950 ? `${Math.max(1, Math.round(m / 100)) * 100} metres` : `${m < 10000 ? (m / 1000).toFixed(1) : Math.round(m / 1000)} kilometres`);
  const NONE = 'I don’t have your location. Open Jarvis Companion on your iPhone and turn on “Share my location with Jarvis”.';
  const w = {
    /** One post from the app → { ok, say } */
    receive(body) {
      const here = spot(body), at = typeof body?.at === 'number' ? body.at : Date.parse(body?.at), event = body?.event, t = now();
      if (!here || !EVENTS.includes(event) || !Number.isFinite(at) || at > t + 10 * 60000) return { ok: false, say: 'That is not from Jarvis Companion.' };
      if (at < t - DAY) return { ok: true, say: 'Too old to use.' };
      const home = spot(body.home); if (home) s.home = home;
      if (!s.latest || at >= s.latest.at) s.latest = { ...here, at, accuracy: Number.isFinite(body.accuracy) ? Math.round(body.accuracy) : null, area: String(body.area ?? '').replace(/[^\p{L}\p{N} ,.'’-]/gu, '').slice(0, 60) };
      s.events = today();
      let fire = [];
      if (event !== 'moved' && at > (s.lastHome?.at ?? 0)) {
        const was = s.lastHome?.event; s.lastHome = { event, at };
        if (day(at) === day(t)) s.events.push({ event, at });
        set(event === 'left_home', 'location');
        if (was !== event && t - at < FIRE_WITHIN) { const on = event === 'left_home' ? 'leave' : 'arrive'; fire = waiting().filter((r) => r.on === on); s.reminders = waiting().filter((r) => r.on !== on); }
      }
      save(); log('whereabouts', { event });
      for (const r of fire) { try { Promise.resolve(remind(r.text)).catch(() => {}); } catch { /* a reminder never breaks the post */ } }
      changed(); return { ok: true, say: 'OK.' };
    },
    /** For the weather when no town is set: his home (else his last spot), to about 10 km, or null. */
    homeSpot() { const h = s.home ?? s.latest; return h && Number.isFinite(h.lat) && Number.isFinite(h.lon) ? { lat: Math.round(h.lat * 10) / 10, lon: Math.round(h.lon * 10) / 10 } : null; },
    /** For the weather: where he is when that is well away from home → { lat, lon } to about 10 km, or null. */
    awaySpot() {
      const l = s.latest; if (!l || !s.home || now() - l.at > FRESH || metres(l, s.home) < AWAY_M) return null;
      return { lat: Math.round(l.lat * 10) / 10, lon: Math.round(l.lon * 10) / 10 };
    },
    /** His own words (parseWhere) → the line he hears */
    say(c) {
      if (c.kind === 'placeForget') { const n = waiting().length; s.reminders = []; save(); return n ? 'Your place reminders are gone.' : 'You had no place reminders.'; }
      if (c.kind === 'placeRemind') {
        s.reminders = [...waiting(), { text: c.text.slice(0, 200), on: c.on, at: now() }].slice(-20); save(); log('whereabouts', { event: 'reminder_added' });
        const setUp = s.home ? '' : ' First press “This is home” in Jarvis Companion on your iPhone, or I can’t tell.';
        return `OK. I remind you to ${c.text} when you ${c.on === 'leave' ? 'leave home' : 'get home'}.${setUp}`;
      }
      const l = s.latest; if (!l) return NONE;
      const m = s.home ? metres(l, s.home) : null;
      if (c.kind === 'howfar') {
        if (m == null) return 'I don’t know where home is yet. Press “This is home” in Jarvis Companion on your iPhone.';
        return m < NEAR_M ? `You are at home.${ago(l.at)}` : `About ${far(m)} from home, in a straight line.${ago(l.at)}`;
      }
      if (m != null && m < NEAR_M) return `You are at home.${ago(l.at)}`;
      if (l.area) return `You are in ${l.area}.${ago(l.at)}`;
      return m != null ? `You are about ${far(m)} from home. I don’t have the name of the area.${ago(l.at)}` : `Your iPhone sent a place but no area name.${ago(l.at)}`;
    },
    events: today,
    /** For leave-now alerts (leavenow.mjs): never logged. */
    spot: () => ({ here: s.latest ?? null, home: s.home ?? null }),
  };
  return w;
}
