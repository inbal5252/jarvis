// "Leave now": for today's events with a place, how long the way is from where he is, and one alert when it is time to go.
// Travel time: Google Maps with traffic through his Composio connection when it is connected, else OpenStreetMap's free services without traffic.
// Addresses and coordinates are never logged: only the event's id and minutes.
import { metres } from './whereabouts.mjs';
import { jsonOf } from './composio.mjs';

export const MARGIN_MIN = 10;
const CACHE_MS = 10 * 60_000, LOOK_AHEAD = 6 * 36e5, HERE_FRESH = 2 * 36e5, THERE_M = 300, GOOGLE_PAUSE = 36e5;
const ONLINE = /https?:\/\/|\b(?:zoom|google meet|meet\.google|microsoft teams|ms teams|teams meeting|webex|skype|facetime|online|virtual|remote|phone call|whatsapp|discord)\b|זום|אונליין/i;
const hm = (t) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const MODE_WORD = { drive: 'driving', walk: 'walking', bus: 'by bus' };

/** An event worth travelling to: it has a place, and the place is not a link or a video call. */
export const goable = (e) => !!e && !e.allDay && !!String(e.location ?? '').trim() && !ONLINE.test(e.location);

/** A Waze link that fits a notification's 200 characters. */
export function wazeUrl(address) {
  let a = String(address).replace(/\s+/g, ' ').trim();
  const make = () => `https://waze.com/ul?q=${encodeURIComponent(a)}&navigate=yes`;
  while (a.length > 1 && make().length > 200) a = [...a].slice(0, -1).join('');
  return make();
}

export function parseLeave(said) {
  const t = String(said ?? '').trim().replace(/^(?:(?:hey|ok|okay) )?(?:jarvis[,.!:]? +)?/i, '').replace(/[.!?\s]+$/, '');
  let m = /^(?:when|what time) (?:should|do) i (?:have to |need to )?(?:leave|head out|set off)(?: for (?:the |my )?(.{2,60}?))?(?: (today|tomorrow))?$/i.exec(t);
  if (m) return { kind: 'when', what: m[1] ?? null, day: m[2]?.toLowerCase() ?? null };
  if (/^i(?:['’]?m| am|['’]?ll be| will be) (?:taking the bus|going by bus|on the bus)(?: today| there)?$/i.test(t)) return { kind: 'mode', mode: 'bus' };
  if (/^i(?:['’]?m| am|['’]?ll be| will be) (?:walking|going on foot)(?: today| there)?$/i.test(t)) return { kind: 'mode', mode: 'walk' };
  if (/^i(?:['’]?m| am|['’]?ll be| will be) (?:driving|taking the car|going by car)(?: today| there)?$/i.test(t)) return { kind: 'mode', mode: 'drive' };
  return null;
}

// ---------- travel time ----------
const firstRoute = (v, depth = 0) => {
  if (!v || typeof v !== 'object' || depth > 8) return null;
  const r = Array.isArray(v.routes) ? v.routes[0] : null; if (r && r.duration != null) return r;
  for (const x of Object.values(v)) { const f = firstRoute(x, depth + 1); if (f) return f; }
  return null;
};
/** route({ from: {lat,lon}, to: 'address', mode }) → { minutes, traffic, metres? (straight line or road, to tell if he is there) } or null */
export function createRouter({ mcp, fetchImpl = fetch, now = Date.now }) {
  let googleDownUntil = 0; const cache = new Map(), places = new Map();
  async function google(from, to, mode) {
    if (!mcp || now() < googleDownUntil) return null;
    try {
      if (!mcp.status().some((s) => s.enabled && s.name === 'composio')) return null;
      const tool = await mcp.tool('composio', 'COMPOSIO_MULTI_EXECUTE_TOOL'); // one fixed read-only action, written here and never chosen by a model
      const out = await tool.execute({ tools: [{ tool_slug: 'GOOGLE_MAPS_GET_ROUTE', arguments: { origin_address: `${from.lat},${from.lon}`, destination_address: to, travel_mode: mode === 'walk' ? 'WALK' : 'DRIVE', ...(mode === 'walk' ? {} : { routing_preference: 'TRAFFIC_AWARE' }), field_mask: 'routes.duration,routes.distanceMeters' } }], sync_response_to_workbench: false }, {});
      const r = firstRoute(jsonOf(out)), s = parseFloat(r?.duration);
      if (!Number.isFinite(s)) throw new Error('no route');
      return { seconds: s, metres: Number(r.distanceMeters ?? NaN), traffic: mode !== 'walk' };
    } catch { googleDownUntil = now() + GOOGLE_PAUSE; return null; }
  }
  const getJson = async (url) => { const r = await fetchImpl(url, { headers: { 'user-agent': 'Jarvis-personal-assistant' }, signal: AbortSignal.timeout(8000) }); if (!r.ok) throw new Error(`answered ${r.status}`); return r.json(); };
  async function geocode(address, near) {
    if (places.has(address)) return places.get(address);
    const box = near ? `&viewbox=${near.lon - 1},${near.lat + 1},${near.lon + 1},${near.lat - 1}` : '';
    const [hit] = await getJson(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1${box}&q=${encodeURIComponent(address)}`);
    const spot = hit ? { lat: Number(hit.lat), lon: Number(hit.lon) } : null;
    places.set(address, spot); if (places.size > 100) places.delete(places.keys().next().value);
    return spot;
  }
  async function free(from, to, mode) {
    const spot = await geocode(to, from); if (!spot) return null;
    const straight = metres(from, spot);
    if (straight <= THERE_M) return { seconds: 0, metres: straight, traffic: false };
    const base = mode === 'walk' ? 'https://routing.openstreetmap.de/routed-foot/route/v1/foot' : 'https://router.project-osrm.org/route/v1/driving';
    const j = await getJson(`${base}/${from.lon},${from.lat};${spot.lon},${spot.lat}?overview=false`), s = j?.routes?.[0]?.duration;
    return Number.isFinite(s) ? { seconds: mode === 'walk' ? s : s * 1.2 + 300, metres: straight, traffic: false } : null;
  }
  return async function route({ from, to, mode = 'drive' }) {
    const key = `${from.lat.toFixed(3)},${from.lon.toFixed(3)}|${mode}|${to}`, kept = cache.get(key);
    if (kept && now() - kept.at < CACHE_MS) return kept.r;
    const got = (await google(from, to, mode)) ?? (await free(from, to, mode).catch(() => null));
    if (!got) return null;
    const r = { minutes: Math.ceil((got.seconds * (mode === 'bus' ? 1.6 : 1)) / 60), traffic: got.traffic, metres: got.metres };
    cache.set(key, { at: now(), r }); if (cache.size > 100) cache.delete(cache.keys().next().value);
    return r;
  };
}

// ---------- alerts and questions ----------
/** events(from, to) → { state, events }; where() → { here: {lat,lon,at}|null, home: {lat,lon}|null }; notify({ title, body, url }); ring({ why, line }); state { get(), set(v) } */
export function createLeaveNow({ events, where, route, notify, ring = () => false, away = () => false, state = { v: {}, get() { return this.v; }, set(v) { this.v = v; } }, log = () => {}, now = Date.now }) {
  const dayOf = (t) => new Date(t).toDateString();
  const s = () => { const v = state.get() ?? {}; return v.day === dayOf(now()) ? v : { day: dayOf(now()), done: [], mode: 'drive' }; };
  const origin = () => { const w = where() ?? {}; if (w.here && now() - w.here.at < HERE_FRESH) return { spot: w.here, home: false }; return w.home ? { spot: w.home, home: true } : null; };
  const midnight = (plus = 0) => { const d = new Date(now()); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + plus); return d.getTime(); };
  const how = (r, mode) => `about ${r.minutes} min ${MODE_WORD[mode]}${mode === 'bus' ? ' (a rough guess)' : ''}${mode === 'walk' || r.traffic ? '' : ', without live traffic'}`;
  let busy = false;

  async function tick() {
    if (busy) return; busy = true;
    try {
      const t = now(), got = await events(midnight(), midnight(1)); if (got?.state !== 'ok') return;
      const list = got.events.filter((e) => !e.allDay).sort((a, b) => a.start - b.start), first = list[0];
      for (const e of list.filter((x) => goable(x) && x.start > t && x.start - t < LOOK_AHEAD)) {
        const key = `${e.id}@${e.start}`, v = s(); if (v.done.includes(key)) continue;
        const o = origin(); if (!o) return;
        const r = await route({ from: o.spot, to: e.location, mode: v.mode }); if (!r) continue;
        if (Number.isFinite(r.metres) && r.metres <= THERE_M) continue; // already there, or the event is at home (looked at again if he goes)
        if (now() < e.start - (r.minutes + MARGIN_MIN) * 60_000) continue;
        state.set({ ...s(), done: [...s().done, key].slice(-60) }); // marked first: never two alerts for one event
        const line = `Leave now for ${e.title} — about ${r.minutes} min`;
        notify({ title: line, body: `Starts at ${hm(e.start)}, ${how(r, v.mode)}. Press to open Waze.`, url: wazeUrl(e.location) });
        const important = e.note || e.id === first?.id;
        const rang = away() && important ? !!(await ring({ why: `Time to leave for ${String(e.title).slice(0, 50)}`, line: `${line}. It starts at ${hm(e.start)}.` })) : false;
        log('leave_now', { event: e.id, minutes: r.minutes, rang });
      }
    } finally { busy = false; }
  }

  /** → the line he hears, or null when it is not about leaving. */
  async function answer(c) {
    if (c.kind === 'mode') { state.set({ ...s(), mode: c.mode }); return `OK, ${MODE_WORD[c.mode]} for the rest of today.`; }
    const from = c.day === 'tomorrow' ? midnight(1) : now(), got = await events(c.day === 'tomorrow' ? from : midnight(), midnight(c.day === 'today' ? 1 : c.day === 'tomorrow' ? 2 : 7));
    if (got?.state !== 'ok') return 'I can’t read your calendar just now.';
    const q = String(c.what ?? '').toLowerCase().split(/\s+/).filter((w) => w.length > 1);
    const list = got.events.filter((e) => !e.allDay && e.start > now()).sort((a, b) => a.start - b.start);
    const e = q.length ? list.find((x) => q.every((w) => String(x.title).toLowerCase().includes(w))) : list.find(goable);
    if (!e) return q.length ? `I don’t see ${c.what} coming up on your calendar. What time do you need to be at ${c.what}?` : // 1 Jan: ask, instead of no answer
       'I see nothing coming up with a place to travel to.';
    if (!goable(e)) return `${e.title} at ${hm(e.start)} has ${e.location ? 'an online place' : 'no address'} on the calendar, so I can’t work out when to leave. Add the address to the event.`;
    const o = origin(); if (!o) return 'I don’t know where you are or where home is. In Jarvis Companion on your iPhone, turn on location sharing and press “This is home”.';
    const mode = s().mode, r = await route({ from: o.spot, to: e.location, mode });
    if (!r) return 'I could not work out the way there just now.';
    if (Number.isFinite(r.metres) && r.metres <= THERE_M) return o.home ? `${e.title} is at home.` : `You are already there.`;
    const go = e.start - (r.minutes + MARGIN_MIN) * 60_000, when = dayOf(e.start) === dayOf(now()) ? '' : ` on ${new Date(e.start).toLocaleDateString('en-GB', { weekday: 'long' })}`;
    return `${go <= now() ? 'Leave now' : `Leave at ${hm(go)}`}${when} for ${e.title} at ${hm(e.start)}: ${how(r, mode)}, from ${o.home ? 'home' : 'where you are'}, with ${MARGIN_MIN} minutes to spare.`;
  }
  return { tick, answer };
}
