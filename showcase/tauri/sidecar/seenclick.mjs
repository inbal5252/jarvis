// When Chrome will not run page JavaScript (View > Developer > Allow JavaScript from Apple Events is off; Chrome keeps that switch per profile),
// a click is done the way a person would: the words are found in Chrome's front window (accessibility, else read off the window) and their
// centre is clicked with the real mouse. The callers do the safety checks and click once.
export const TOOLBAR = 80; // the tab strip and address bar: a tab titled like the button is never the target

export const JS_HINT = 'It is faster if you turn on, in Chrome, View > Developer > Allow JavaScript from Apple Events.';
let hinted = false;
/** The hint, once while the app runs; '' after that. */
export const jsHint = () => { if (hinted) return ''; hinted = true; return ` ${JS_HINT}`; };

/** hands(signal, command, …args): the native helper (tools.mjs handsSig). */
export function createSeen(hands) {
  return {
    /** → [{ text, x, y, window }] in screen points, whole-word matches only, exact text first. below: points skipped under the toolbar too. */
    async find(words, { signal, below = 0, scroll = true } = {}) {
      const win = (await hands(signal, 'locate', 'app:Google Chrome'))?.window; if (!win?.id) return [];
      const spec = `window:${win.id}`, top = (win.bounds?.[1] ?? 0) + TOOLBAR + below;
      const look = async (...args) => { try { return (await hands(signal, ...args))?.matches ?? []; } catch (e) { if (signal?.aborted) throw e; return []; } };
      const usable = (m) => m?.match !== 'partial' && Array.isArray(m.bounds) && m.bounds.length === 4 && m.bounds.every(Number.isFinite) && m.bounds[2] > 0 && m.bounds[1] + m.bounds[3] / 2 >= top;
      let hits = (await look('find-text', spec, words, ...(scroll ? ['scroll'] : []))).filter(usable);
      if (!hits.length) hits = (await look('ocr-find', spec, words, 'all')).filter(usable);
      const want = String(words).trim().toLowerCase(), exact = (m) => (String(m.text ?? '').trim().toLowerCase() === want ? 0 : 1);
      return hits.sort((a, b) => exact(a) - exact(b)).map((m) => ({ text: String(m.text ?? '').trim(), x: Math.round(m.bounds[0] + m.bounds[2] / 2), y: Math.round(m.bounds[1] + m.bounds[3] / 2), window: win.id }));
    },
    async click(spot, signal) {
      const at = { x: spot.x, y: spot.y, global: true };
      const r = await hands(signal, 'act', JSON.stringify({ window: spot.window, steps: [{ do: 'hover', ...at }, { do: 'click_at', ...at }] }));
      if (r?.ok === false) throw new Error(String(r.error ?? 'the click did not happen'));
    },
  };
}

/** The videos of a YouTube results page in order, adverts and Shorts left out → [{ id, title }]. */
export function videosIn(html) {
  const at = String(html).indexOf('ytInitialData'); if (at < 0) return [];
  const from = html.indexOf('{', at), to = html.indexOf(';</script>', from); if (from < 0 || to < 0) return [];
  let data; try { data = JSON.parse(html.slice(from, to)); } catch { return []; }
  const out = [], walk = (o) => {
    if (!o || typeof o !== 'object') return;
    for (const [k, v] of Object.entries(o)) {
      if (/^(adSlotRenderer|promotedVideoRenderer|searchPyvRenderer|reelShelfRenderer)$/.test(k)) continue;
      if (k !== 'videoRenderer') { walk(v); continue; }
      const id = String(v?.videoId ?? ''), title = (v?.title?.runs ?? []).map((r) => r.text).join('').trim();
      if (/^[\w-]{6,20}$/.test(id) && title) out.push({ id, title });
    }
  };
  walk(data); return out;
}
export async function youtubeVideos(url, { signal, fetchImpl = fetch } = {}) {
  const r = await fetchImpl(url, { headers: { 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36' }, signal: AbortSignal.any([signal, AbortSignal.timeout(6000)].filter(Boolean)) });
  return r.ok ? videosIn(await r.text()) : [];
}
