// Unavailable models: when a platform says "you've hit your limit", or its sign-in or key stopped working, or it can't
// be reached, or the model is gone from the account, the app notes it, moves to the next model they set up (the one
// for the job, then the default, then up to two backups, in order, skipping any on an unavailable platform), and goes
// back when it's free again. Pure pieces here; the turn itself is handled in sidekick.mjs (the failed request is
// retried on the next model, with a handoff note).

const MIN = 60_000, HOUR = 60 * MIN;
// How long a platform is left alone when the error doesn't say when it resets.
export const COOLDOWN = { limit: 5 * MIN, credit: 60 * MIN, busy: 2 * MIN, auth: 10 * MIN, missing: 30 * MIN, down: 2 * MIN };

const CREDIT = /insufficient[_ ]quota|credit balance|billing|payment required|\b402\b|out of credits?/i;
// Gemini's rate limits mention billing too (#144): those are limits, not an empty account.
const GEMINI_LIMIT = /^(?![^]*insufficient_quota)[^]*check your plan and billing details/i; // OpenAI's empty account says it too, with insufficient_quota
const LIMIT = /usage.?limit|rate.?limit|\b429\b|too many requests|limit (?:has been |was )?(?:reached|exceeded|hit)|hit your (?:usage )?limit|you(?:'ve| have) (?:reached|hit)|exceeded (?:your|the) (?:current )?(?:quota|limit)|quota|resource.?exhausted|tokens? per (?:minute|day)|requests? per (?:minute|day)/i;
const BUSY = /overloaded|\b529\b|\b503\b|service unavailable|at capacity|capacity/i;
// Not a limit, but the platform can't be used right now.
const AUTH = /\b40[13]\b|unauthori[sz]ed|forbidden|invalid[_ ](?:x-)?api[_ -]?key|authentication|not signed in|signed out|token (?:has )?expired|expired token|permission denied/i;
const MISSING = /\b404\b|model[_ ]not[_ ]found|does not exist|no such model|unknown model|unsupported model|not (?:available|supported) (?:on|for|with) (?:your|this)|no longer (?:available|supported)/i;
const DOWN = /ECONNREFUSED|ENOTFOUND|ETIMEDOUT|ECONNRESET|EAI_AGAIN|fetch failed|network error|socket hang up|\b50[024]\b|bad gateway|gateway time-?out|internal server error/i;

// Each error in the chain as text, with the fields that carry the news (status, code…).
function textOf(err) {
  if (err == null) return '';
  if (typeof err !== 'object') return String(err);
  const parts = [];
  for (let e = err, n = 0; e != null && n < 4; e = e.cause, n++) {
    if (typeof e !== 'object') { parts.push(String(e)); break; }
    parts.push(`${e.message ?? ''} ${['status', 'statusCode', 'code', 'reason', 'type'].map((k) => (e[k] != null && typeof e[k] !== 'object' ? `${k}=${e[k]}` : '')).join(' ')}`);
  }
  return parts.join(' <- ');
}

const UNIT = (u) => (/^h/i.test(u) ? HOUR : /^m(?!s|illi)/i.test(u) ? MIN : /^(ms|milli)/i.test(u) ? 1 : 1000);

/** When the platform says it resets (epoch ms), or null: a retry-after header, "try again in 20 minutes", "resets 3pm". */
export function resetAt(err, text, now = Date.now()) {
  const h = err?.headers ?? err?.response?.headers;
  const ra = (typeof h?.get === 'function' ? h.get('retry-after') : h?.['retry-after']) ?? err?.retryAfter;
  if (ra != null && ra !== '') {
    const n = Number(ra);
    if (Number.isFinite(n)) return now + n * 1000;
    const d = Date.parse(String(ra));
    if (Number.isFinite(d)) return d;
  }
  let m = /try again in (\d+(?:\.\d+)?)\s*(ms|milliseconds?|s|secs?|seconds?|m|mins?|minutes?|h|hrs?|hours?)\b/i.exec(text);
  if (m) return now + Number(m[1]) * UNIT(m[2]);
  m = /(?:please )?retry in (\d+(?:\.\d+)?)\s*(ms|s|m|h)\b/i.exec(text); // Gemini: "Please retry in 37.5s."
  if (m) return now + Number(m[1]) * UNIT(m[2]);
  m = /retry[- ]after[:=\s]+(\d+)/i.exec(text);
  if (m) return now + Number(m[1]) * 1000;
  m = /resets?\s+in\s+(\d+(?:\.\d+)?)\s*(h|hrs?|hours?|m|mins?|minutes?)\b/i.exec(text);
  if (m) return now + Number(m[1]) * UNIT(m[2]);
  m = /resets?\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i.exec(text);
  if (m) {
    let hr = Number(m[1]); const min = Number(m[2] ?? 0), ap = m[3]?.toLowerCase();
    if (hr <= 24 && min < 60 && (ap || m[2] || hr > 12)) {
      if (ap === 'pm' && hr < 12) hr += 12;
      if (ap === 'am' && hr === 12) hr = 0;
      const d = new Date(now); d.setHours(hr % 24, min, 0, 0);
      if (d.getTime() <= now) d.setDate(d.getDate() + 1);
      return d.getTime();
    }
  }
  return null;
}

/** Keys and tokens out of a body that is about to be logged or kept, and the length capped (1,500 chars by default). */
export function redactQuota(text, max = 1500) {
  return String(text ?? '')
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[key]').replace(/\bsk-[A-Za-z0-9_-]{12,}/g, '[key]').replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [token]')
    .replace(/(x-goog-api-key["':=\s]+)[^\s"',]+/gi, '$1[key]').replace(/\bkey=[^&\s"']+/gi, 'key=[key]')
    .slice(0, max);
}

/**
 * What a Gemini 429 says: { model, quotaId, quotaValue, retryDelayMs, perMinute, perDay, free } or null when the text is no quota error.
 * Reads the body as surfaced (JSON details: quotaId, quotaDimensions.model, quotaValue, retryDelay "38s") and the short "Please retry in 2.5s" form.
 */
export function quotaFrom(text) {
  const t = String(text ?? '');
  // Gemini only (its bodies name gemini, generativelanguage or RESOURCE_EXHAUSTED): another provider's "model" field must not turn into a per-model mark.
  if (!t || !/RESOURCE_EXHAUSTED|\b429\b|quota/i.test(t) || !/gemini|generativelanguage|RESOURCE_EXHAUSTED/i.test(t)) return null;
  const model = /"model"\s*:\s*"([^"]+)"/.exec(t)?.[1] ?? /\b(gemini-[a-z0-9][a-z0-9.-]*[a-z0-9])/i.exec(t)?.[1] ?? null;
  // A body can list several violations (a per-minute one first, a per-day one after): the daily one decides.
  const ids = [...t.matchAll(/quotaId["\s:=]+"?([A-Za-z0-9_-]+)/g)].map((m) => m[1]);
  const quotaId = ids.find((i) => /PerDay/i.test(i)) ?? ids[0] ?? null;
  const qv = /quotaValue["\s:=]+"?(\d+)/.exec(t)?.[1];
  const rd = /"?retryDelay"?\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(t) ?? /retry in (\d+(?:\.\d+)?)\s*s\b/i.exec(t);
  const rdMs = /retry in (\d+(?:\.\d+)?)\s*ms\b/i.exec(t);
  const retryDelayMs = rd ? Math.round(Number(rd[1]) * 1000) : rdMs ? Math.round(Number(rdMs[1])) : null;
  if (!quotaId && retryDelayMs == null && !model && !/RESOURCE_EXHAUSTED/.test(t)) return null;
  const perDay = /PerDay/i.test(quotaId ?? '');
  const perMinute = !perDay && (ids.some((i) => /PerMinute/i.test(i)) || (!ids.length && retryDelayMs != null));
  return { model, quotaId, quotaValue: qv ? Number(qv) : null, retryDelayMs, perMinute, perDay, free: /free[ _-]?tier/i.test(t) };
}

// Seconds until the next midnight in Pacific time: when Gemini's daily allowance resets.
function pacificMidnight(now) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour12: false, hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(new Date(now));
  const g = (k) => Number(parts.find((p) => p.type === k)?.value ?? 0);
  const hour = g('hour') % 24; // some engines say 24 for midnight
  return now + (24 * 3600 - (hour * 3600 + g('minute') * 60 + g('second'))) * 1000;
}

/**
 * Does this error mean the model can't be used for now? { kind, until } or null for any other error. kind: 'limit' and
 * 'credit' (their quota: `until` is when it resets), 'busy' (overloaded), 'auth' (sign-in or key not working),
 * 'missing' (that model isn't on the account), 'down' (can't be reached). until: epoch ms, kept between 30 s and a day.
 */
export function limitFrom(err, now = Date.now()) {
  const text = textOf(err);
  if (!text) return null;
  const kind = GEMINI_LIMIT.test(text) ? 'limit' : CREDIT.test(text) ? 'credit' : LIMIT.test(text) ? 'limit' : BUSY.test(text) ? 'busy' : AUTH.test(text) ? 'auth' : MISSING.test(text) ? 'missing' : DOWN.test(text) ? 'down' : null;
  if (!kind) return null;
  // A Gemini quota error knows its model and how long to wait: per minute (a retry delay), or per day (resets at midnight Pacific).
  const q = kind === 'limit' ? quotaFrom(text) : null;
  const at = (q?.perDay ? pacificMidnight(now) : q?.retryDelayMs != null ? now + q.retryDelayMs : null) ?? resetAt(err, text, now) ?? now + COOLDOWN[kind];
  return { kind, until: Math.min(now + 24 * HOUR, Math.max(now + 30_000, at)), ...(q ? { model: q.model, perMinute: q.perMinute, retryMs: q.perDay ? null : q.retryDelayMs, free: q.free } : {}) };
}

/** Why, in a few words, for telling the user (and the model taking over). */
export const becauseOf = (kind) => ({
  limit: 'it has reached its usage limit', credit: "its account is out of credit", busy: "it's overloaded",
  auth: "its sign-in or key isn't working", missing: "that model isn't available on the account", down: "it can't be reached",
}[kind] ?? 'it is unavailable');
/** Is it the user's quota (their limit, or out of credit) as opposed to a platform fault? */
export const isQuota = (kind) => kind === 'limit' || kind === 'credit';

/** The platforms (key: the provider) and single models (key: 'provider:model') that can't be used now, until when. */
export function createLimits({ now = () => Date.now() } = {}) {
  const until = new Map(), kinds = new Map();
  const live = () => { const t = now(); for (const [k, v] of until) if (v <= t) { until.delete(k); kinds.delete(k); } };
  return {
    mark(key, ms, kind = 'limit') { if (ms >= (until.get(key) ?? 0)) { until.set(key, ms); kinds.set(key, kind); } },
    isLimited(key) { live(); return until.has(key); },
    until(key) { live(); return until.get(key) ?? null; },
    kind(key) { live(); return kinds.get(key) ?? null; },
    clear(key) { until.delete(key); kinds.delete(key); },
    list() { live(); return [...until].map(([key, ms]) => ({ key, until: ms, kind: kinds.get(key) })); },
    /** { until, kind } for a pick ({ provider, spec }) that's unavailable (its model first, else its platform), or null. */
    infoFor(p) { live(); const key = until.has(p.spec) ? p.spec : until.has(p.provider) ? p.provider : null; return key ? { key, until: until.get(key), kind: kinds.get(key) } : null; },
  };
}

/**
 * Gemini limits are per model AND per key. With a second key, `gemini:<model>` is the main key's lane and `gemini2:<model>` the
 * second key's. A model counts as limited only when every lane is, so a 429 on the main key leaves it usable on the second.
 * backupOn(model): is a second key saved, and does this model use it (Live models don't). laneOf(model): 'main' or 'backup', the key the latest call on that model used (where a mark lands).
 */
export function withBackupLane(base, { backupOn = () => false, laneOf = () => 'main' } = {}) {
  const lane2 = (k) => (typeof k === 'string' && k.startsWith('gemini:') ? `gemini2:${k.slice(7)}` : null);
  const split = (k) => { const b = lane2(k); return b && backupOn(k.slice(7)) ? b : null; };
  const self = {
    ...base,
    mark(key, ms, kind = 'limit') { const b = split(key); base.mark(b && laneOf(key.slice(7)) === 'backup' ? b : key, ms, kind); },
    isLimited(key) { const b = split(key); return b ? base.isLimited(key) && base.isLimited(b) : base.isLimited(key); },
    until(key) { const b = split(key); if (!b) return base.until(key); return self.isLimited(key) ? Math.min(base.until(key), base.until(b)) : null; },
    kind(key) { const b = split(key); return base.kind(key) ?? (b ? base.kind(b) : null); },
    clear(key) { base.clear(key); const b = lane2(key); if (b) base.clear(b); },
    infoFor(p) { const key = self.isLimited(p.spec) ? p.spec : self.isLimited(p.provider) ? p.provider : null; return key ? { key, until: self.until(key), kind: self.kind(key) } : null; },
    /** Is this model limited on one key's lane ('main' | 'backup')? */
    laneLimited(model, lane) { return base.isLimited(lane === 'backup' ? `gemini2:${model}` : `gemini:${model}`); },
  };
  return self;
}

/** The first of `order` (picks with a provider) whose platform is free; `skipped` are the limited ones before it. */
export function firstFree(order, limits) {
  const seen = new Set(), skipped = [];
  for (const p of order) {
    if (!p || seen.has(p.spec)) continue;
    seen.add(p.spec);
    if (limits.isLimited(p.provider) || limits.isLimited(p.spec)) { skipped.push(p); continue; }
    return { pick: p, skipped };
  }
  return { pick: null, skipped };
}

/** "4:10 pm", or "tomorrow 9:00 am" past midnight: for telling the user when it resets. */
export function untilWords(ms, now = Date.now()) {
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms), n = new Date(now);
  const h = d.getHours() % 12 || 12, t = `${h}:${String(d.getMinutes()).padStart(2, '0')} ${d.getHours() < 12 ? 'am' : 'pm'}`;
  const sameDay = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
  return sameDay ? t : `tomorrow ${t}`;
}
