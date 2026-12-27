// "Make a picture of ..." and "change the picture: ...": a phrase route (sidekick.mjs), so it costs no room in the prompt. The picture is made by
// Google's image models with his Gemini key, or by NVIDIA's FLUX when he has added NVIDIA, saved in ~/Roamies/Pictures and opened. The words of the
// request go to that one service ("draw ..." is not this: he draws on the screen for that, free); nothing else does. Google has no free allowance for pictures, so a refusal says that plainly instead of "error".
import fs from 'node:fs/promises';
import path from 'node:path';

const WANT = '(?:image|picture|photo|illustration|wallpaper|poster|logo|icon|sticker|drawing|painting|artwork)';
const START = "^(?:(?:hey |ok )?jarvis[, ]+)?(?:please )?(?:(?:can|could|will) you )?(?:please )?";
const MAKE = new RegExp(`${START}(?:make|create|generate|design|paint|imagine)(?: me| us)? (?:an? |another |the )?((?:[\\w-]+ ){0,4}?)(${WANT})(?: that shows| showing| of| with| where| for|:|,)? +(.{3,})$`, 'is');
const CHANGE = new RegExp(`${START}(?:change|edit|redo|fix|update)(?: the| that| my| this)?(?: last)? ${WANT}(?: so(?: that)?| and| to|:|,)? +(.{3,})$`, 'is');
// "make a picture bigger", "make the photo ...": about something that is already there
const NOT_NEW = /^(?:bigger|smaller|brighter|darker|full ?screen|the|this|that|my)\b/i;
/** { kind: 'make' | 'change', prompt, shape } | null, for a whole utterance. */
export function parsePicture(said) {
  const t = String(said ?? '').trim().replace(/[.!?]+$/, '');
  if (/\b(?:on|in|with) (?:canva|figma|photoshop|procreate|my screen|the screen)\b/i.test(t)) return null; // work in an app, not a new file
  const c = CHANGE.exec(t); if (c) return { kind: 'change', prompt: c[1].trim() };
  const m = MAKE.exec(t); if (!m || NOT_NEW.test(m[3])) return null;
  if (/\bthe $/i.test(t.slice(0, t.length - m[3].length)) && !m[1]) return null;
  const what = m[2].toLowerCase(), kind = `${m[1]}${m[2]}`.trim();
  return { kind: 'make', prompt: `${/^(?:image|picture|photo)$/i.test(kind) ? (what === 'photo' ? 'A realistic photo of' : 'An image of') : `A ${kind} of`} ${m[3].trim()}`, shape: what === 'wallpaper' ? '16:9' : what === 'poster' ? '2:3' : /\b(?:shorts?|vertical|portrait|story|phone)\b/i.test(t) ? '9:16' : /\b(?:thumbnail|wide|landscape|banner)\b/i.test(t) ? '16:9' : '1:1' };
}

export const MODELS = ['gemini-3.1-flash-image', 'gemini-2.5-flash-image'], PER_DAY = 30;
const NV = 'https://ai.api.nvidia.com/v1/genai/';
const NV_MODELS = [ // tried in this order; each one's own request, from NVIDIA's reference pages
  // 25 December: klein refused the seed field (422, "Extra inputs are not permitted") and schnell was switched off on 6 December (410).
  ['black-forest-labs/flux.2-klein-4b', { width: 1024, height: 1024, steps: 4 }],
  ['black-forest-labs/flux.1-dev', { mode: 'base', cfg_scale: 5, width: 1024, height: 1024, seed: 0, steps: 30 }],
];
const slug = (s) => s.replace(/^(?:An?|The) (?:image|realistic photo|\w+) of /i, '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 48) || 'picture';

/** createPictures({ dir, keys() -> [gemini keys], nvidia() -> key | null, open(file), fetchImpl, now, log }) */
export function createPictures({ dir, keys, nvidia = async () => null, open = async () => {}, fetchImpl = fetch, now = Date.now, log = () => {}, timeout = 90_000 }) {
  let last = null, busy = false, freeAt = 0; const made = [];
  // No answer (offline, or slower than the time limit) is null, never a throw: the caller says "could not reach", not "could not save".
  const post = (url, headers, body) => fetchImpl(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeout) }).catch(() => null);
  async function google(prompt, shape, image) {
    let why = 'none';
    for (const key of (await keys()).filter(Boolean)) {
      for (const model of MODELS) {
        const parts = [...(image ? [{ inlineData: { mimeType: image.type, data: image.data } }] : []), { text: prompt }];
        const r = await post(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { 'x-goog-api-key': key }, { contents: [{ role: 'user', parts }], generationConfig: { responseModalities: ['IMAGE'], ...(shape ? { imageConfig: { aspectRatio: shape } } : {}) } }).catch(() => null);
        if (!r) { why = 'offline'; continue; }
        if (r.status === 429 || r.status === 403) { why = 'billing'; break; } // this key has no picture allowance: the next key, not the next model
        if (!r.ok) { why = why === 'billing' ? why : 'error'; continue; }
        const j = await r.json().catch(() => null), got = (j?.candidates?.[0]?.content?.parts ?? []).find((p) => p.inlineData?.data);
        if (got) return { data: got.inlineData.data, type: got.inlineData.mimeType ?? 'image/png', by: 'Google' };
        why = 'refused';
      }
      if (why === 'refused') break;
    }
    return { why };
  }
  async function flux(prompt) {
    const key = await nvidia().catch(() => null); if (!key) return { why: 'none' };
    let why = 'nvidia', refused = false;
    for (const [model, body] of NV_MODELS) {
      const r = await post(`${NV}${model}`, { authorization: `Bearer ${key}`, accept: 'application/json' }, { prompt, ...body });
      if (!r) { why = 'offline'; continue; }
      if (!r.ok) { log('picture_nvidia', { model, status: r.status, said: String(await r.text?.().catch(() => '') ?? '').replaceAll(key, '…').replace(/\s+/g, ' ').slice(0, 160) }); why = 'nvidia'; continue; }
      const a = (await r.json().catch(() => null))?.artifacts?.[0];
      if (a?.base64 && a.finishReason !== 'CONTENT_FILTERED' && a.finishReason !== 'ERROR') return { data: a.base64, type: 'image/jpeg', by: 'NVIDIA' };
      if (a?.finishReason === 'CONTENT_FILTERED') refused = true;
    }
    return { why: refused ? 'refused' : why };
  }
  async function pollinations(prompt, shape) {
    const [w, h] = shape === '16:9' ? [768, 432] : shape === '9:16' ? [432, 768] : shape === '2:3' ? [512, 768] : [768, 768];
    const r = await fetchImpl(`https://image.pollinations.ai/prompt/${encodeURIComponent(String(prompt).slice(0, 900))}?width=${w}&height=${h}&nologo=true`, { signal: AbortSignal.timeout(timeout) }).catch(() => null);
    if (!r) return { why: 'offline' };
    const type = String(r.headers?.get?.('content-type') ?? ''); if (!r.ok || !/^image\//.test(type)) { log('picture_free', { status: r.status, type: type.slice(0, 40) }); return { why: r.status === 429 ? 'busy' : 'error' }; }
    const b = Buffer.from(await r.arrayBuffer()); if (b.length < 2000) return { why: 'error' };
    return { data: b.toString('base64'), type: type.split(';')[0], by: 'Pollinations' };
  }
  const SAY = {
    nvidia: 'NVIDIA would not make a picture with your key just now, and Google does not give free pictures. The reason is in my log, so ask for a fix with that.',
    none: 'I need a Gemini key or an NVIDIA key to make pictures. Both go on the Model page.',
    billing: 'Google does not give free pictures: your Gemini keys were refused for that. Turn on billing for one of them in Google AI Studio, or add NVIDIA on the Model page and I will use that.',
    refused: 'The picture service would not make that one. Try describing it another way.', busy: 'The free picture service allows one picture every 45 seconds. Ask me again in a minute.', offline: 'I could not reach the picture service. Check the connection and try again.', error: 'The picture service did not work just now. Try again in a minute.',
  };
  const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
  return {
    /** One picture for something else Jarvis makes (assetshop.mjs): nothing is saved or opened. The same day's limit, the same order. → { data, type, by } or { why } */
    async raw(prompt, shape = null, { wait = pause } = {}) {
      const t = now(); while (made.length && t - made[0] > 864e5) made.shift(); if (made.length >= PER_DAY) return { why: 'day' };
      let r = await flux(prompt); if (!r.data) { const left = freeAt + 46_000 - now(); if (left > 0) await wait(left); freeAt = now(); const p = await pollinations(prompt, shape); if (p.data) r = p; else { const g = await google(prompt, shape, null); r = g.data ? g : { why: p.why === 'busy' ? 'busy' : g.why }; } }
      if (r.data) made.push(now()); log('picture', { ok: !!r.data, raw: true, ...(r.data ? { by: r.by } : { why: r.why }) }); return r;
    },
    /** → { ok, say, file } */
    async run({ kind, prompt, shape }) {
      if (busy) return { ok: false, say: 'I am still making the last picture.' };
      const t = now(); while (made.length && t - made[0] > 864e5) made.shift();
      if (made.length >= PER_DAY) return { ok: false, say: `That is ${PER_DAY} pictures in a day, which is my limit. Try again tomorrow.` };
      let image = null;
      if (kind === 'change') { if (!last) return { ok: false, say: 'There is no picture of mine to change yet. Say "make a picture of", and what you want.' }; const b = await fs.readFile(last.file).catch(() => null); if (!b) return { ok: false, say: 'I cannot find the last picture any more.' }; image = { data: b.toString('base64'), type: last.type }; }
      busy = true;
      try {
        // NVIDIA first: it is free with the key he has. Google charges for pictures, so it is only asked when NVIDIA is not there or fails, or to change one.
        // 25 December: NVIDIA's picture model has refused every prompt since 19 December (its own forum), so a refusal there is not the last word:
        // the free Pollinations picture (no key) comes next, and Google last, as it charges.
        let r = image ? { why: 'none' } : await flux(prompt);
        let free = null; if (!r.data && !image) { const p = await pollinations(prompt, shape); if (p.data) r = p; else free = p.why; }
        if (!r.data) { const g = await google(prompt, shape, image); if (g.data || g.why === 'refused' || r.why === 'none' || r.why === 'refused') r = g; }
        if (!r.data && free === 'busy' && ['billing', 'none', 'refused'].includes(r.why)) r = { why: 'busy' };
        if (!r.data) { log('picture', { ok: false, why: r.why }); return { ok: false, say: SAY[r.why] ?? SAY.error }; }
        const ext = r.type.includes('jpeg') ? 'jpg' : r.type.includes('webp') ? 'webp' : 'png', d = new Date(t), stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, base = kind === 'change' ? last.base : slug(prompt);
        await fs.mkdir(dir, { recursive: true });
        let file; for (let i = 1; ; i++) { file = path.join(dir, `${stamp} ${base}${i > 1 ? ` ${i}` : ''}.${ext}`); try { await fs.writeFile(file, Buffer.from(r.data, 'base64'), { flag: 'wx' }); break; } catch (e) { if (e?.code !== 'EEXIST' || i > 200) throw e; } }
        last = { file, type: r.type, base }; made.push(t); log('picture', { ok: true, by: r.by });
        await open(file).catch(() => {});
        return { ok: true, file, say: 'Here it is. Say "change the picture" and what to change, if you like. It is in Roamies, Pictures.' };
      } catch { return { ok: false, say: 'I made the picture but could not save it. The disk may be full.' }; } finally { busy = false; }
    },
  };
}
