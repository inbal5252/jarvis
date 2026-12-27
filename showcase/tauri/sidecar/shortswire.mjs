// Connects the Shorts studio and the channel coach to the app, so sidekick.mjs only needs a few lines.
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { createShorts, createShortPictures, parseShort } from './shorts.mjs';
import { findFfmpeg } from './shortsrender.mjs';
import { createPoster, createVideoServer } from './shortspost.mjs';
import { createChannelCoach } from './channelcoach.mjs';
import { GeminiVoice, GEMINI_MODELS } from './gemini.mjs';
import { composioAccounts } from './composio.mjs';

const ELEVEN = 'elevenlabs';

/** One stretch of narration from Gemini → { pcm, rate }. Every key and model is tried before giving up. */
export function createGeminiSpeech({ keys, Voice = GeminiVoice, models = GEMINI_MODELS }) {
  return async function speak({ text, voice, signal }) {
    for (const key of (await keys()).filter(Boolean)) {
      for (const model of models) {
        if (signal?.aborted) throw new Error('stopped');
        const pcm = await new Promise((res) => {
          const parts = []; let v = null;
          const end = (ok) => { clearTimeout(t); signal?.removeEventListener('abort', stop); res(ok && parts.length ? Buffer.concat(parts) : null); };
          const stop = () => { v.abort(); end(false); }, t = setTimeout(stop, 60_000);
          signal?.addEventListener('abort', stop, { once: true });
          v = new Voice({ key, model, voice, onAudio: (b) => parts.push(Buffer.from(b)), onEnd: () => end(true), onError: () => end(false) });
          v.say(text); v.end();
        });
        if (pcm) return { pcm, rate: 24000 };
      }
    }
    if (signal?.aborted) throw new Error('stopped');
    throw new Error('Gemini would not make the voice. Check the Gemini key on the Model page.');
  };
}

export function createShortsKit({ dataDir, dataFile, config, saveConfig, secrets, mcp, askSide, who, geminiKeys, nvidia, askBox, note, tell, log, changed }) {
  const dir = path.join(dataDir, '..', 'Shorts');
  const run = (cmd, args, input) => new Promise((res) => { const p = execFile(cmd, args, () => res()); if (input != null) p.stdin.end(input); });
  const elevenKey = async () => (config.elevenlabsKeySaved ? (await secrets.get(ELEVEN).catch(() => null)) || null : null);
  const logShorts = (o) => log('shorts', o);
  const open = (target) => run('/usr/bin/open', [target]);
  const manual = async ({ file, title, description }) => { await run('/usr/bin/pbcopy', [], `${title}\n\n${description}`); await run('/usr/bin/open', ['-R', file]); await run('/usr/bin/open', ['https://studio.youtube.com']); };
  const post = createPoster({ mcp, account: () => composioAccounts.get('youtube'), manual, log: logShorts });
  const studio = createShorts({ dir, store: dataFile('shorts'), ask: askSide, picture: createShortPictures({ nvidia, log: logShorts }), tts: { eleven: elevenKey, gemini: createGeminiSpeech({ keys: geminiKeys }) }, ffmpeg: findFfmpeg, post, open, changed, tell, log: logShorts });
  const coach = createChannelCoach({ mcp, ask: askSide, ...dataFile('channelcoach'), who, series: () => studio.series(), mine: () => studio.history(), account: () => composioAccounts.get('youtube'), log: logShorts, changed });
  const server = createVideoServer({ file: (id) => studio.videoFile(id) });
  const video = (s) => ({ src: server.url(s.id, s.version), id: s.id });

  async function keyBox() {
    const key = String((await askBox({ prompt: 'Your ElevenLabs API key (kept with your other keys; it is used only for Short narration)', placeholder: 'sk_…', mask: true })) ?? '').trim();
    if (!key) return;
    await secrets.set(ELEVEN, key); config.elevenlabsKeySaved = true; saveConfig(); note('ElevenLabs key saved. New Shorts use its male voice.'); changed();
  }
  return {
    studio, coach,
    cards: () => [...studio.cards(video), ...coach.cards()],
    async act(what, text, from) {
      if (what === 'shortkey') { if (from === 'phone') return 'Add the ElevenLabs key on your Mac, on the Content screen.'; void keyBox().catch(() => note('I could not save that key.', true)); return null; }
      if (what === 'shortkeyoff') { await secrets.delete(ELEVEN).catch(() => {}); config.elevenlabsKeySaved = false; saveConfig(); return 'The ElevenLabs key is removed. Gemini does the voice.'; }
      if (what.startsWith('reply')) return coach.act(what);
      // Writing and uploading take a while: the screen is answered at once and the line follows.
      if (/^short(?:new|ep|change|yes)\b/.test(what)) { void studio.act(what, text).then((r) => { if (r) note(r.startsWith('Here is the script') ? 'The script is ready. Read it, then press Go.' : r); changed(); }).catch(() => note('That did not work. Try again.', true)); return what === 'shortyes' ? 'Uploading…' : 'Writing the script…'; }
      return studio.act(what, text);
    },
    /** Something said or typed → { done: Promise<reply> } or null. */
    heard(text) { const c = parseShort(text, studio.series()); if (!c) return null; const r = studio.handle(text); return r ? { kind: c.kind, done: r } : null; },
    videoBytes: async (id) => { const f = studio.videoFile(String(id)); return f ? fs.readFile(f).catch(() => null) : null; },
    /** For the morning briefing: never holds it up for long. */
    briefLine: () => Promise.race([coach.brief(), new Promise((r) => { const t = setTimeout(() => r(null), 30_000); t.unref?.(); })]).catch(() => null),
  };
}
