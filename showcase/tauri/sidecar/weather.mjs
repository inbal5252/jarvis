// Today's weather for the timed morning briefing, from Open-Meteo (free, no key). The fetch is injectable for tests.
// A failure of any kind returns null: the briefing then says nothing about weather.
const URL_BASE = 'https://api.open-meteo.com/v1/forecast';

// WMO weather codes, in a few words.
const CODES = [
  [[0], 'clear'], [[1], 'mostly clear'], [[2], 'partly cloudy'], [[3], 'overcast'], [[45, 48], 'foggy'],
  [[51, 53, 55, 56, 57], 'drizzly'], [[61, 63, 65, 66, 67, 80, 81, 82], 'rainy'], [[71, 73, 75, 77, 85, 86], 'snowy'], [[95, 96, 99], 'stormy'],
];
export const describeCode = (c) => CODES.find(([l]) => l.includes(c))?.[1] ?? '';

/** "32.08, 34.78" (also with a slash, semicolon or space) → { lat, lon }, or null if it isn't a place on Earth. */
export function parseLocation(s) {
  if (s && typeof s === 'object') s = `${s.lat},${s.lon}`;
  const m = String(s ?? '').trim().match(/^(-?\d{1,3}(?:\.\d+)?)\s*[,;/\s]\s*(-?\d{1,3}(?:\.\d+)?)$/);
  if (!m) return null;
  const lat = Number(m[1]), lon = Number(m[2]);
  return lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180 ? { lat, lon } : null;
}

// Away from home (whereabouts.mjs), the weather and air are for where he is.
let him = null;
export const followHim = (fn) => { him = fn; };
// With no town set in Settings, his home area (from his iPhone, rounded to about 10 km) is used instead of nothing.
let base = null;
export const followHome = (fn) => { base = fn; };
const spotFor = (loc) => parseLocation(him?.() ?? loc) ?? parseLocation(base?.() ?? null);

/** The air right now at that spot (Open-Meteo, free, no key): { aqi, word } on the US scale, or null. */
export async function airNow(loc, { fetchImpl = globalThis.fetch, timeoutMs = 6000 } = {}) {
  const p = spotFor(loc);
  if (!p || typeof fetchImpl !== 'function') return null;
  try {
    const r = await fetchImpl(`https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${p.lat}&longitude=${p.lon}&current=us_aqi&timezone=auto`, { signal: AbortSignal.timeout(timeoutMs) });
    const v = r?.ok ? Math.round((await r.json())?.current?.us_aqi) : NaN;
    return Number.isFinite(v) ? { aqi: v, word: v <= 50 ? 'good' : v <= 100 ? 'moderate' : v <= 150 ? 'poor for sensitive people' : v <= 200 ? 'unhealthy' : 'very unhealthy' } : null;
  } catch { return null; }
}

/** → { text, high, low, now, rainChance, what } for today at that spot, or null (unset, offline, odd answer). */
export async function todaysWeather(loc, { fetchImpl = globalThis.fetch, timeoutMs = 6000, day = 0 } = {}) {
  const p = spotFor(loc);
  if (!p || typeof fetchImpl !== 'function') return null;
  const url = `${URL_BASE}?latitude=${p.lat}&longitude=${p.lon}&current=temperature_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=${day + 1}&timezone=auto`;
  const ac = new AbortController(), timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const r = await fetchImpl(url, { signal: ac.signal });
    if (!r?.ok) return null;
    const j = await r.json();
    const d = j?.daily, num = (v) => (Number.isFinite(v) ? Math.round(v) : null);
    const high = num(d?.temperature_2m_max?.[day]), low = num(d?.temperature_2m_min?.[day]), now = day ? null : num(j?.current?.temperature_2m);
    const rain = num(d?.precipitation_probability_max?.[day]);
    const what = describeCode(d?.weather_code?.[day] ?? (day ? undefined : j?.current?.weather_code));
    if (high == null && low == null && now == null) return null;
    const bits = [what && `${what}`, high != null && `high ${high}°C`, low != null && `low ${low}°C`, now != null && `${now}°C right now`, rain != null && `${rain}% chance of rain`].filter(Boolean);
    return { text: bits.join(', '), high, low, now, rainChance: rain, what };
  } catch { return null; } finally { clearTimeout(timer); }
}
