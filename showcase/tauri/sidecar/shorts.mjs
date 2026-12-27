// The Shorts studio for his YouTube channel: "make a Short about …" / "make the next episode of …".
// Script first (he reads it and says go), then one picture per beat, one male narration, an ffmpeg render with slow zoom, crossfades and
// word-timed captions, automatic checks, and only then the video. Nothing is ever posted without him pressing Yes (shortspost.mjs).
// Code decides every route; the side model only writes words. Rendering goes through where() (shortsrender.mjs), so it can move to a server later.
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { jsonIn, clip } from './phrases.mjs';
import { captionGroups, assFile, render, check, probeDuration, toWav, wavOf, wordTimes, fromAlignment } from './shortsrender.mjs';

export const DEFAULT_SERIES = [
  { name: 'In this town', style: 'Roblox-style brainrot: absurd, fast, loud, meme energy, second person', look: 'Roblox-style 3D game render, blocky avatars, bright saturated colours', voice: 'Puck', brainrot: true },
  { name: '30-day glow-up', style: 'a calm, honest, motivating diary of one real-looking character over 30 days', look: 'realistic cinematic photograph, natural light', voice: 'Charon' },
  { name: 'Blind wedding', style: 'an emotional story with suspense and a twist, told seriously', look: 'realistic cinematic photograph, warm film colours', voice: 'Enceladus' },
  { name: 'What if', style: 'a curious, clear what-if explainer with real consequences', look: 'cinematic digital art, dramatic light', voice: 'Orus' },
];
export const MALE_VOICES = ['Charon', 'Puck', 'Enceladus', 'Orus', 'Fenrir', 'Algenib', 'Achird', 'Iapetus', 'Algieba', 'Alnilam', 'Schedar', 'Rasalgethi'];
export const ELEVEN_VOICE = 'pNInz6obpgDQGcFmaJgB'; // ElevenLabs' own default male voice ("Adam")
const KEEP = 8, YES_FOR = 5 * 60_000;
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Which series these words mean, or null. */
export const seriesIn = (series, words) => { const t = ` ${norm(words)} `; return [...series].sort((a, b) => b.name.length - a.name.length).find((s) => t.includes(` ${norm(s.name)} `)) ?? null; };

const LEAD = /^(?:(?:hey|ok|okay)[, ]+)?(?:jarvis[, ]+)?(?:(?:can|could|will) you )?(?:please )?/i;
/** { kind: 'new'|'episode'|'go'|'change'|'post'|'yes'|'stop'|'show', … } | null, for a whole utterance. */
export function parseShort(said, series = DEFAULT_SERIES) {
  const t = String(said ?? '').trim().replace(/[.!?]+$/, '').replace(LEAD, '').replace(/ please$/i, '');
  if (!t || t.length > 400) return null; let m;
  if ((m = /^(?:make|create|do|start)(?: me| us)? (?:the )?(?:next|new|another) (?:episode|part|video|short) (?:of|in|for) (?:my |the )?(.+?)(?: series)?(?: (?:about|where) (.+))?$/i.exec(t))) { const s = seriesIn(series, m[1]); return s ? { kind: 'episode', series: s.name, topic: m[2] ?? '' } : null; }
  if ((m = /^(?:make|create|do)(?: me| us)? (?:a |an |another |a new )(.*?)(?:youtube )?short(?: video)?(?: for (?:my |the )?(?:channel|youtube))?(?: (?:about|on|where) (.+))?$/i.exec(t))) {
    const s = seriesIn(series, m[1]) ?? (m[2] ? seriesIn(series, m[2]) : null);
    if (m[1].trim() && !seriesIn(series, m[1])) return null; // "make a short list", "make a short summary …" are not videos
    return m[2] || s ? { kind: 'new', topic: m[2] ?? '', series: s?.name ?? null } : null;
  }
  if (/^(?:go (?:ahead )?(?:with|on) (?:the|my) short|(?:make|render|finish|build) (?:the|that|my) short)$/i.test(t)) return { kind: 'go' };
  if ((m = /^(?:change|rewrite|redo|fix) (?:the |my )?(?:short(?:'s)? )?script(?: so(?: that)?| and| to|:|,)? +(.{3,})$/i.exec(t))) return { kind: 'change', text: m[1] };
  if (/^(?:post|upload|publish) (?:the |my |that )?short(?: (?:to|on) youtube)?$/i.test(t)) return { kind: 'post' };
  if (/^(?:post|upload|publish) (?:the |my |that )?short(?: (?:to|on) youtube)? (?:as )?public(?:ly)?$/i.test(t)) return { kind: 'post', public: true };
  if (/^yes,? post it$/i.test(t)) return { kind: 'yes' };
  if (/^(?:stop|cancel) (?:making )?(?:the |my )?short$/i.test(t)) return { kind: 'stop' };
  if (/^(?:show|open|play)(?: me)? (?:the |my )(?:last |latest )?short$/i.test(t)) return { kind: 'show' };
  return null;
}

export function scriptSystem({ series, brainrot, episode, past }) {
  return `You write narration scripts for YouTube Shorts on the channel WhatIfProductions.
Series: ${series.name}. Style: ${series.style}.
${brainrot ? 'This series IS brainrot style: chaotic, meme-like, over the top.' : 'This is NOT a brainrot video: no meme slang, no "skibidi", "rizz", "sigma" or chaos. Write it sincerely and clearly.'}
${episode ? `This is episode ${episode}.${past.length ? ` Earlier episode titles: ${past.join(' | ')}. Continue, do not repeat.` : ''}` : ''}
Rules: spoken length 25 to 40 seconds, so 70 to 100 words in total. The first beat is a hook that lands in the first 2 seconds (under 9 words). 6 to 8 beats, one or two short sentences each. One clear payoff in the last beat. No stage directions, emojis or brackets in "say".
Answer with JSON only: {"title":"under 80 characters","description":"2 sentences","hashtags":["#Shorts","#..."],"character":"one fixed visual description of the main character (age, hair, clothes, colours), reused in every picture","beats":[{"say":"narration","show":"what the picture shows, no text in the picture"}]}`;
}
/** The model's answer → a script, or { error } saying what is wrong with it. */
export function readScript(text) {
  const j = jsonIn(text); if (!j) return { error: 'no JSON' };
  const beats = (Array.isArray(j.beats) ? j.beats : []).map((b) => ({ say: clip(String(b?.say ?? '').replace(/\[[^\]]*\]|[{}\\]/g, '').replace(/\s+/g, ' ').trim(), 240), show: clip(String(b?.show ?? ''), 240) })).filter((b) => b.say);
  const words = beats.reduce((n, b) => n + b.say.split(/\s+/).length, 0);
  if (beats.length < 5 || beats.length > 9) return { error: `${beats.length} beats; it needs 6 to 8` };
  if (words < 50 || words > 125) return { error: `${words} words; it needs 70 to 100` };
  const tags = [...new Set(['#Shorts', ...(Array.isArray(j.hashtags) ? j.hashtags : []).map((h) => `#${String(h).replace(/[^\p{L}\p{N}_]/gu, '')}`).filter((h) => h.length > 1)])].slice(0, 6);
  return { title: clip(String(j.title ?? beats[0].say).replace(/[<>]/g, ''), 90), description: clip(String(j.description ?? '').replace(/[<>]/g, ''), 500), hashtags: tags, character: clip(String(j.character ?? ''), 240), beats, words };
}

/** One picture of a beat: the free service (with a seed, so the look holds), then NVIDIA's free model. Paid pictures are never used here. */
export function createShortPictures({ nvidia = async () => null, fetchImpl = fetch, wait = (ms) => new Promise((r) => setTimeout(r, ms)), log = () => {} }) {
  return async function picture({ prompt, seed, file, signal }) {
    const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt.slice(0, 900))}?width=1080&height=1920&seed=${seed}&nologo=true`;
    for (let i = 0; i < 4; i++) {
      if (signal?.aborted) throw new Error('stopped');
      const t = Date.now(), r = await fetchImpl(url, { signal: AbortSignal.any([AbortSignal.timeout(120_000), ...(signal ? [signal] : [])]) }).catch(() => null);
      if (r?.ok && /^image\//.test(r.headers?.get?.('content-type') ?? '')) { const b = Buffer.from(await r.arrayBuffer()); if (b.length > 2000) { await fs.writeFile(file, b); log({ step: 'picture', ms: Date.now() - t, ok: true }); return; } }
      log({ step: 'picture', ms: Date.now() - t, ok: false, status: r?.status ?? 0 });
      if (i < 3) await wait(r?.status === 429 ? 46_000 : 8_000); // the free service allows one picture every 45 seconds
    }
    const key = await nvidia().catch(() => null);
    if (key) {
      const r = await fetchImpl('https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux.2-klein-4b', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify({ prompt: prompt.slice(0, 900), width: 1024, height: 1024, steps: 4 }), signal: AbortSignal.timeout(90_000) }).catch(() => null);
      const a = r?.ok ? (await r.json().catch(() => null))?.artifacts?.[0] : null;
      if (a?.base64 && !['CONTENT_FILTERED', 'ERROR'].includes(a.finishReason)) { await fs.writeFile(file, Buffer.from(a.base64, 'base64')); log({ step: 'picture_nvidia', ok: true }); return; }
    }
    throw new Error('The free picture service would not make a picture just now. Press Try again in a few minutes.');
  };
}

/**
 * createShorts({ dir, store: { load, save }, ask(system, user), picture, tts: { eleven() -> key|null, gemini({ text, voice, signal }) -> { pcm, rate } },
 *   ffmpeg() -> path|null, post (shortspost.mjs), open(target), changed(), tell({ title, body }), log, now })
 */
export function createShorts({ dir, store, ask, picture, tts, ffmpeg, post, open = async () => {}, changed = () => {}, tell = () => {}, log = () => {}, now = Date.now, fetchImpl = fetch, fontsDir = '/System/Library/Fonts/Supplemental', musicDir = () => path.join(dir, 'Music') }) {
  const data = () => { const d = store.load(); d.list ??= []; d.series ??= DEFAULT_SERIES.map((s) => ({ ...s })); return d; };
  let job = null; // { id, abort, step, at }: one at a time
  let confirm = null; // { id, privacy, at }: the question "post it?" waiting for his Yes
  let writing = false, uploading = false;
  const current = () => { const d = data(); return d.list.find((x) => x.id === d.current) ?? null; };
  const save = async () => { await store.save(data()); changed(); };
  const L = (o) => log(o);
  { const d = data(); for (const s of d.list) if (s.stage === 'making') { s.stage = 'failed'; s.error = 'Jarvis restarted while making it.'; } }

  const spoken = (s) => `Here is the script for “${s.script.title}”, ${s.series}. ${s.script.beats.map((b) => b.say).join(' ')}\n\n${costLine(s)} Say “make the short”, or “change the script: …”.`;
  let hasEleven = false;
  const costLine = (s) => { const chars = s.script.beats.reduce((n, b) => n + b.say.length + 1, 0); return `Cost: pictures free (about ${s.script.beats.length} to ${s.script.beats.length * 2} minutes), voice ${hasEleven ? `ElevenLabs, about ${chars} of your monthly characters` : 'Gemini, about 1 US cent'}.`; };

  async function write({ topic, series, change = null, old = null }) {
    if (writing) return 'I am still writing the last script.';
    if (job) return 'I am still making a Short. Press Stop first, or wait until it is ready.';
    writing = true; const t = now(); changed();
    try {
      hasEleven = !!(await tts.eleven().catch(() => null));
      const d = data(), s = d.series.find((x) => x.name === series) ?? seriesIn(d.series, topic) ?? d.series.find((x) => x.name === 'What if') ?? d.series[0];
      const past = d.list.filter((x) => x.series === s.name && x.id !== old?.id && ['ready', 'posted'].includes(x.stage)).map((x) => x.script.title);
      const episode = old?.episode ?? (past.length ? past.length + 1 : null);
      const system = scriptSystem({ series: s, brainrot: !!s.brainrot && /in this town/i.test(s.name), episode, past: past.slice(-5) });
      let user = old ? `Rewrite this script. Change asked: ${change}\nScript: ${JSON.stringify({ title: old.script.title, character: old.script.character, beats: old.script.beats })}` : topic ? `Topic: ${topic}` : 'Pick a strong new idea for the next episode.';
      let r = readScript(await ask(system, user));
      if (r.error) r = readScript(await ask(system, `${user}\n\nYour last answer was not usable (${r.error}). Follow the rules exactly.`));
      if (r.error) { L({ step: 'script', ms: now() - t, ok: false }); return 'I could not write a good script just now. Ask me again.'; }
      const item = { id: old?.id ?? crypto.randomBytes(4).toString('hex'), series: s.name, episode, topic: topic || old?.topic || '', voice: old?.voice ?? (MALE_VOICES.includes(s.voice) ? s.voice : 'Charon'), seed: old?.seed ?? crypto.randomInt(1, 1e6), seeds: {}, script: r, stage: 'script', at: now() };
      d.list = [...d.list.filter((x) => x.id !== item.id), item].slice(-KEEP); d.current = item.id; confirm = null; await save(); L({ step: 'script', ms: now() - t, ok: true });
      return spoken(item);
    } catch { L({ step: 'script', ms: now() - t, ok: false }); return 'I could not reach a model to write the script. Try again in a moment.'; } finally { writing = false; changed(); }
  }

  async function narrate(s, folder, bin, signal) {
    const key = await tts.eleven().catch(() => null), beats = s.script.beats, out = path.join(folder, 'voice.wav');
    if (key) {
      const text = beats.map((b) => b.say).join(' '), d = data(), voice = d.series.find((x) => x.name === s.series)?.elevenVoice || ELEVEN_VOICE;
      const r = await fetchImpl(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}/with-timestamps?output_format=mp3_44100_128`, { method: 'POST', headers: { 'xi-api-key': key, 'content-type': 'application/json' }, body: JSON.stringify({ text, model_id: 'eleven_multilingual_v2' }), signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]) }).catch(() => null);
      const j = r?.ok ? await r.json().catch(() => null) : null;
      if (j?.audio_base64 && j.alignment) { const mp3 = path.join(folder, 'voice.mp3'); await fs.writeFile(mp3, Buffer.from(j.audio_base64, 'base64')); await toWav(bin, mp3, out, signal); return { file: out, by: 'ElevenLabs', ...fromAlignment(beats.map((b) => b.say), j.alignment, await probeDuration(bin, out)) }; }
      L({ step: 'voice_eleven', ok: false, status: r?.status ?? 0 }); // falls back to Gemini, and says so on the card
    }
    const parts = [], words = [], durations = []; let rate = 24000, t = 0;
    for (const b of beats) {
      const { pcm, rate: hz } = await tts.gemini({ text: b.say, voice: MALE_VOICES.includes(s.voice) ? s.voice : 'Charon', signal });
      rate = hz; const gap = Buffer.alloc(Math.round(hz * 0.15) * 2), d = (pcm.length + gap.length) / 2 / hz;
      words.push(...wordTimes(b.say, t, t + pcm.length / 2 / hz)); parts.push(pcm, gap); durations.push(d); t += d;
    }
    await fs.writeFile(out, wavOf(Buffer.concat(parts), rate));
    return { file: out, by: key ? 'Gemini (ElevenLabs refused)' : 'Gemini', words, durations };
  }

  async function music(seed) { try { const m = musicDir(), f = (await fs.readdir(m)).filter((x) => /\.(mp3|m4a|wav|aac)$/i.test(x)).sort(); return f.length ? path.join(m, f[seed % f.length]) : null; } catch { return null; } }

  /** what: { pictures: all missing ones, voice: make again } → runs in the background */
  async function make(s, { revoice = false, redo = null } = {}) {
    if (job) return 'I am still making a Short.';
    const bin = ffmpeg();
    if (!bin) return 'The video tool (ffmpeg) is not in this copy of Jarvis. Build Jarvis again, then press Go.';
    const abort = new AbortController(), signal = abort.signal;
    job = { id: s.id, abort, step: 'Starting', at: now() }; s.stage = 'making'; s.error = null; s.note = null; confirm = null; await save();
    const step = (x) => { job.step = x; changed(); };
    const done = (async () => {
      const t0 = now();
      try {
        const folder = path.join(dir, s.id); await fs.mkdir(folder, { recursive: true });
        const pics = [];
        for (let i = 0; i < s.script.beats.length; i++) {
          const file = path.join(folder, `picture-${i + 1}.jpg`), d = data(), look = d.series.find((x) => x.name === s.series)?.look ?? '';
          if (redo === i || !existsSync(file)) { step(`Picture ${i + 1} of ${s.script.beats.length}`); await picture({ prompt: `${look}. ${s.script.character}. ${s.script.beats[i].show}. Vertical composition, no text, no watermark.`, seed: s.seeds[i] ?? s.seed, file, signal }); }
          pics.push(file);
        }
        let v = s.narration;
        if (revoice || !v || !existsSync(v.file)) { step('Recording the voice'); const t = now(); v = await narrate(s, folder, bin, signal); s.narration = v; L({ step: 'voice', ms: now() - t, ok: true }); }
        const out = path.join(folder, 'short.mp4'), song = await music(s.seed);
        let size = 96, speed = 1, pad = 0, problems = [];
        for (let attempt = 0; attempt < 2; attempt++) {
          step(attempt ? 'Fixing and rendering again' : 'Rendering'); const t = now();
          const ass = path.join(folder, 'captions.ass'); await fs.writeFile(ass, assFile(captionGroups(v.words.map((w) => ({ ...w, start: w.start / speed, end: w.end / speed }))), { size }));
          const durations = v.durations.map((d, i) => d / speed + (i === v.durations.length - 1 ? 0.4 + pad : 0));
          await render(bin, { folder, pics, durations, voice: v.file, speed, music: song, out, fontsDir, signal });
          L({ step: 'render', ms: now() - t, ok: true });
          step('Checking it'); const c = await check(bin, { out, folder, fontsDir, signal }); problems = c.problems; L({ step: 'check', ms: now() - t, ok: !problems.length, problems: problems.map((p) => p.kind).join(',') });
          if (!problems.length || attempt) break;
          for (const p of problems) {
            if (p.kind === 'long') speed = Math.min(1.35, c.duration / 56);
            else if (p.kind === 'short') pad = 15.5 - c.duration;
            else if (p.kind === 'safe') size = 80;
            else if (p.kind === 'black') { let at = 0; const i = Math.max(0, durations.findIndex((d) => (at += d) > p.at + 0.25)); s.seeds[i] = crypto.randomInt(1, 1e6); step(`Redoing picture ${i + 1}`); await picture({ prompt: `${s.script.beats[i].show}. Bright, well lit. Vertical composition, no text.`, seed: s.seeds[i], file: pics[i], signal }); }
          }
        }
        if (problems.length) throw new Error(`I made it, but it did not pass my check: ${problems.map((p) => p.say).join('; ')}.`);
        s.stage = 'ready'; s.video = out; s.voiceBy = v.by; s.version = (s.version ?? 0) + 1; s.note = [v.by.startsWith('Gemini (') ? 'ElevenLabs did not answer, so the voice is Gemini.' : '', song ? '' : 'No music: put your own songs in Roamies, Shorts, Music if you want some.'].filter(Boolean).join(' ');
        L({ step: 'done', ms: now() - t0, ok: true }); tell({ title: 'Your Short is ready', body: `“${s.script.title}”. Look at it on the Content screen before posting.` });
      } catch (e) {
        const stopped = signal.aborted; s.stage = stopped ? 'script' : 'failed'; s.error = stopped ? null : clip(String(e?.message ?? e).replace(/\s+/g, ' '), 260);
        L({ step: stopped ? 'stopped' : 'failed', ms: now() - t0, ok: false }); if (!stopped) tell({ title: 'The Short did not work', body: s.error });
      } finally { job = null; await save().catch(() => {}); }
    })();
    api.done = done;
    return 'I am making it now. I will tell you when it is ready; you can press Stop.';
  }

  function stop() { if (!job) return false; job.abort.abort(); return true; }

  function askPost(privacy) {
    const s = current(); if (!s || !['ready', 'posted'].includes(s.stage)) return 'There is no finished Short to post yet.';
    confirm = { id: s.id, privacy, at: now() }; changed();
    return `Post “${s.script.title}” to YouTube as ${privacy.toUpperCase()}? Press Yes on the Content screen, or say “yes, post it”.`;
  }
  async function doPost() {
    const c = confirm; confirm = null; const s = current();
    if (!c || !s || c.id !== s.id || now() - c.at > YES_FOR) { changed(); return 'Nothing is waiting to be posted. Press Post first.'; }
    if (uploading) return 'It is already uploading.';
    uploading = true; changed(); const t = now();
    try {
      const r = await post({ file: s.video, title: s.script.title, description: `${s.script.description}\n\n${s.script.hashtags.join(' ')}`.trim(), tags: s.script.hashtags.map((h) => h.slice(1)), privacy: c.privacy });
      L({ step: 'post', ms: now() - t, ok: r.ok });
      s.postNote = r.ok ? '' : r.say;
      if (r.ok) { s.stage = 'posted'; s.videoId = r.videoId ?? null; s.privacy = c.privacy; }
      await save(); return r.say;
    } finally { uploading = false; changed(); }
  }

  function addSeries(text) {
    const [head, ...rest] = String(text).split(';'), m = /^\s*([^:]{2,40}):\s*(.*)$/.exec(head); if (!m) return 'Write it like this: Haunted hotel: slow scary story; look: dark photograph; voice: Charon';
    const d = data(), name = m[1].trim(), s = d.series.find((x) => norm(x.name) === norm(name)) ?? { name, style: '', look: 'realistic cinematic photograph', voice: 'Charon' };
    if (m[2].trim()) s.style = clip(m[2].trim(), 200);
    for (const part of rest) { const [k, ...v] = part.split(':'), val = v.join(':').trim(); if (/^\s*look\s*$/i.test(k) && val) s.look = clip(val, 200); if (/^\s*voice\s*$/i.test(k)) { const n = MALE_VOICES.find((x) => x.toLowerCase() === val.toLowerCase()); if (!n) return `The male voices are: ${MALE_VOICES.join(', ')}.`; s.voice = n; } if (/^\s*eleven(?:labs)?(?: voice)?\s*$/i.test(k) && /^[\w-]{10,40}$/.test(val)) s.elevenVoice = val; }
    if (!d.series.includes(s)) d.series.push(s);
    void save(); return `Saved the series ${s.name}.`;
  }

  /** The studio's cards on the Content screen (drawn like the other screens, moretabs.mjs). video(s) → { src, id } for the players. */
  function cards(video = () => null) {
    const d = data(), s = current(), out = [];
    out.push({ title: 'Shorts studio', zone: 'main', tone: 'lit', note: s && s.stage !== 'ready' && s.stage !== 'posted' ? '' : 'Tell me what the next Short is about. You see the script before anything is made.',
      ...(writing ? { note: 'Writing the script…', live: true } : {}),
      add: { hint: 'A Short about…', do: 'shortnew', button: 'Write it' }, buttons: d.series.slice(0, 6).map((x, i) => ({ label: `Next: ${x.name}`, do: `shortep:${i}` })) });
    if (s) {
      const c = { title: clip(s.script.title, 60), zone: 'main', aside: s.series, lines: [], buttons: [] };
      const beats = (acts) => s.script.beats.map((b, i) => ({ text: b.say, sub: `${i + 1}. ${b.show}`, ...(acts ? { acts: [{ label: 'Redo picture', do: `shortredo:${i + 1}` }] } : {}) }));
      if (s.stage === 'script') { c.lines = beats(false); c.note = costLine(s); c.buttons = [{ label: 'Go, make it', do: 'shortgo' }, { label: 'Drop it', do: 'shortdrop' }]; c.add = { hint: 'What should change?', do: 'shortchange', button: 'Change' }; }
      if (s.stage === 'making') { c.note = `${job?.step ?? 'Working'}…`; c.live = true; c.buttons = [{ label: 'Stop', do: 'shortstop', stop: true }]; }
      if (s.stage === 'failed') { c.note = s.error; c.buttons = [{ label: 'Try again', do: 'shortgo' }, { label: 'Drop it', do: 'shortdrop' }]; c.add = { hint: 'What should change?', do: 'shortchange', button: 'Change' }; }
      if (s.stage === 'ready' || s.stage === 'posted') {
        c.video = video(s); c.lines = beats(true); c.note = [s.stage === 'posted' ? `Posted (${s.privacy}).` : '', `Voice: ${s.voiceBy}.`, s.note, s.postNote].filter(Boolean).join(' ');
        c.buttons = [{ label: 'Open the video', do: 'shortwatch' }, { label: 'Another voice', do: 'shortvoice' }, ...(s.stage === 'ready' ? [{ label: 'Post (private)…', do: 'shortpost:private' }, { label: 'Post public…', do: 'shortpost:public' }] : []), { label: 'Drop it', do: 'shortdrop' }];
        c.add = { hint: 'Change the script…', do: 'shortchange', button: 'Change' };
      }
      if (uploading) { c.note = 'Uploading to YouTube…'; c.live = true; c.buttons = []; delete c.add; }
      out.push(c);
      if (confirm && confirm.id === s.id && now() - confirm.at <= YES_FOR) out.splice(1, 0, { title: 'Post it?', zone: 'main', tone: 'lit', note: `“${s.script.title}” goes to YouTube as a ${confirm.privacy.toUpperCase()} Short. The video file is sent through Composio.`, buttons: [{ label: 'Yes, post it', do: 'shortyes' }, { label: 'No', do: 'shortno' }] });
    }
    out.push({ title: 'Series and voice', zone: 'side', tuck: true, hint: String(d.series.length), lines: d.series.map((x) => ({ text: x.name, sub: `${x.style}. Look: ${x.look}. Voice: ${x.voice}` })), add: { hint: 'Name: style; look: …; voice: Charon', do: 'shortseries', button: 'Save' },
      buttons: [{ label: 'ElevenLabs key', do: 'shortkey' }, { label: 'Remove that key', do: 'shortkeyoff' }, { label: 'Open the Shorts folder', do: 'shortfolder' }] });
    return out;
  }

  /** A button or box of those cards. → a line for him, or null */
  async function act(what, text = '') {
    const [k, arg] = String(what).split(/:(.*)/s), d = data(), s = current();
    switch (k) {
      case 'shortnew': { if (!text) return null; const x = seriesIn(d.series, text); return write({ topic: text, series: x?.name }); }
      case 'shortep': { const x = d.series[Number(arg)]; return x ? write({ topic: '', series: x.name }) : null; }
      case 'shortgo': return s && ['script', 'failed'].includes(s.stage) ? make(s) : 'There is no script waiting. Ask me to make a Short first.';
      case 'shortchange': return s && text && !job ? write({ topic: s.topic, series: s.series, change: text, old: s }).then(async (r) => { const n = current(); if (n && n !== s && n.stage === 'script') await fs.rm(path.join(dir, n.id), { recursive: true, force: true }).catch(() => {}); return r; }) : null;
      case 'shortstop': return stop() ? 'Stopped.' : null;
      case 'shortdrop': if (!s || job) return null; d.list = d.list.filter((x) => x !== s); d.current = null; confirm = null; await save(); return 'Dropped. The files stay in the Shorts folder.';
      case 'shortredo': { const i = Number(arg) - 1; if (!s || !s.script.beats[i]) return null; s.seeds[i] = crypto.randomInt(1, 1e6); return make(s, { redo: i }); }
      case 'shortvoice': if (!s) return null; s.voice = MALE_VOICES[(MALE_VOICES.indexOf(s.voice) + 1) % MALE_VOICES.length]; return (await tts.eleven().catch(() => null)) ? 'With the ElevenLabs key the voice is the one set for this series. Remove the key to try other voices.' : make(s, { revoice: true });
      case 'shortpost': return askPost(arg === 'public' ? 'public' : 'private');
      case 'shortyes': return doPost();
      case 'shortno': confirm = null; changed(); return 'Not posted.';
      case 'shortwatch': if (s?.video) await open(s.video); return null;
      case 'shortfolder': await fs.mkdir(path.join(dir, 'Music'), { recursive: true }); await open(dir); return null;
      case 'shortseries': return text ? addSeries(text) : null;
      default: return null;
    }
  }

  /** Something he said or typed. → the reply, or null when it is not about Shorts. */
  function handle(said) {
    const d = data(), c = parseShort(said, d.series); if (!c) return null; const s = current();
    if (c.kind === 'new' || c.kind === 'episode') return write({ topic: c.topic, series: c.series });
    if (c.kind === 'go') return s ? act('shortgo') : null;
    if (c.kind === 'change') return s ? act('shortchange', c.text) : null;
    if (c.kind === 'post') return s ? Promise.resolve(askPost(c.public ? 'public' : 'private')) : null;
    if (c.kind === 'yes') return confirm ? doPost() : null;
    if (c.kind === 'stop') return job ? act('shortstop') : null;
    if (c.kind === 'show') return s?.video ? open(s.video).then(() => 'Here is your last Short.') : null;
    return null;
  }

  const api = {
    handle, act, cards, stop, current, done: Promise.resolve(),
    busy: () => (job ? { id: 'short', label: `Short: ${job.step}`, at: job.at } : null),
    videoFile: (id) => data().list.find((x) => x.id === id && x.video)?.video ?? null,
    history: () => data().list.filter((x) => x.videoId).map((x) => ({ videoId: x.videoId, series: x.series })),
    series: () => data().series,
  };
  return api;
}
