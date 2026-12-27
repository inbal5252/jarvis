// A server he added that is really a service on the internet (NVIDIA's free API): what its models can do, since its list gives only names, and which
// one suits each subagent. Servers in his own home keep the careful limits in local.mjs.
const HOME = /^(?:localhost|127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|169\.254\.|\[?::1|\[?f[cd]|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)|\.(?:local|lan|home|internal|ts\.net)$/i;
/** True for an https address on the internet. */
export function isHosted(baseUrl) { try { const u = new URL(String(baseUrl)); return u.protocol === 'https:' && u.hostname.includes('.') && !HOME.test(u.hostname); } catch { return false; } }
export const isNvidia = (baseUrl) => { try { return /(?:^|\.)nvidia\.com$/i.test(new URL(String(baseUrl)).hostname); } catch { return false; } };

// Their model cards say up to a million tokens; what the free service really accepts isn't published, so these stay well inside it.
const WINDOW = 131_072, OUTPUT = 16_384;
const BIG = /nemotron-3(?:\.5)?-(?:ultra|super|nano|lightning)|kimi-k[23]|glm-5|minimax-m[23]|qwen4/i, SEES = /nemotron-3\.5-super-vl|nemotron-3-nano-omni/i;
const NOT_CHAT = /guard|retriever|embed|rerank|reward|parse|topic-control|detect|translate|decision/i; // on the same list, but not for talking or tools
/** What is known of an NVIDIA model by its name: { chat, contextWindow?, maxOutputTokens?, images? }. */
export function nvidiaModel(id) { const s = String(id ?? ''); if (NOT_CHAT.test(s)) return { chat: false }; return { chat: true, ...(BIG.test(s) ? { contextWindow: WINDOW, maxOutputTokens: OUTPUT } : {}), images: SEES.test(s) }; }

const ULTRA = 'nvidia/nemotron-3-ultra-550b-a55b', SUPER = 'nvidia/nemotron-3.5-super-vl-120b-a12b', LIGHT = 'nvidia/nemotron-3.5-lightning-30b-a3b';
/** Best first. The Reviewer isn't the Builder's model, so it doesn't miss the same things. */
export const NVIDIA_CREW = { scout: [LIGHT, SUPER, ULTRA], builder: [ULTRA, SUPER, LIGHT], writer: [SUPER, ULTRA, LIGHT], reviewer: [SUPER, ULTRA, LIGHT], tidier: [LIGHT, SUPER, ULTRA] };

const TOOL = [{ type: 'function', function: { name: 'ready', description: 'Say that you are ready.', parameters: { type: 'object', properties: { word: { type: 'string' } }, required: ['word'] } } }];
/** One small real request: does this model answer with this key, and does it call a tool? (Agents can do nothing without tools.) → { ok, ms, why } */
export async function tryModel({ baseUrl, key, model, fetchImpl = fetch, timeout = 60_000 }) {
  const t = Date.now(), done = (ok, why = '') => ({ ok, ms: Date.now() - t, why });
  try {
    const r = await fetchImpl(`${String(baseUrl).replace(/\/+$/, '')}/chat/completions`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, signal: AbortSignal.timeout(timeout),
      body: JSON.stringify({ model, stream: false, max_completion_tokens: 2048, tools: TOOL, messages: [{ role: 'user', content: 'Call the tool "ready" with word set to "yes". Do nothing else.' }] }) });
    if (!r.ok) return done(false, `status ${r.status} ${String(await r.text().catch(() => '')).replace(/\s+/g, ' ').replaceAll(key, '<key>').slice(0, 160)}`);
    const m = (await r.json())?.choices?.[0]?.message; return m?.tool_calls?.some((c) => c.function?.name === 'ready') ? done(true) : done(false, 'it did not use the tool');
  } catch (e) { return done(false, e?.name === 'TimeoutError' ? 'no answer in a minute' : String(e?.message ?? e).slice(0, 120)); }
}
/** The crew on NVIDIA: each specialist's best model that is on the list and passes tryModel (each model is asked once). → { crew: { scout: model }, tried: { model: result } } */
export async function pickNvidiaCrew({ available, check, wants = NVIDIA_CREW }) {
  const tried = {}, crew = {}, ask = async (m) => (tried[m] ??= available.includes(m) ? await check(m) : { ok: false, ms: 0, why: 'not on the list' });
  for (const [who, list] of Object.entries(wants)) for (const m of list) if ((await ask(m)).ok) { crew[who] = m; break; }
  return { crew, tried };
}
