// The heavy part of the Shorts studio: captions, ffmpeg render and the checks. Every ffmpeg run goes through where(),
// which today is this Mac; a server can take its place later without the rest of the studio changing.
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const W = 1080, H = 1920, FPS = 30, XFADE = 0.3;
/** Where the heavy work runs. */
export const where = () => ({
  name: 'mac',
  run: (bin, args, { cwd, signal, timeout = 20 * 60_000, keepOut = false } = {}) => new Promise((resolve) => {
    const p = spawn(bin, args, { cwd, signal, timeout, stdio: ['ignore', keepOut ? 'pipe' : 'ignore', 'pipe'] });
    let err = ''; const out = [];
    p.stderr.on('data', (b) => { err = (err + b).slice(-20_000); }); p.stdout?.on('data', (b) => out.push(b));
    p.on('error', (e) => resolve({ code: -1, err: `${err}\n${e.message}`, out: Buffer.concat(out) }));
    p.on('close', (code) => resolve({ code: code ?? -1, err, out: Buffer.concat(out) }));
  }),
});

/** The ffmpeg shipped in the app (fetch-ffmpeg.sh), else one already on the computer. */
export function findFfmpeg(env = process.env) {
  return [env.JARVIS_FFMPEG, fileURLToPath(new URL('./ffmpeg/ffmpeg', import.meta.url)), '/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg'].find((f) => f && existsSync(f)) ?? null;
}

const must = async (bin, args, opts, what) => { const r = await where().run(bin, args, opts); if (r.code !== 0) throw new Error(opts.signal?.aborted ? 'stopped' : `${what} failed: ${r.err.trim().split('\n').slice(-2).join(' ').slice(-200)}`); return r; };

export function wavOf(pcm, rate) { const h = Buffer.alloc(44); h.write('RIFF', 0, 'latin1'); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8, 'latin1'); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36, 'latin1'); h.writeUInt32LE(pcm.length, 40); return Buffer.concat([h, pcm]); }
export const toWav = (bin, from, to, signal) => must(bin, ['-y', '-v', 'error', '-i', from, '-ar', '48000', '-ac', '1', to], { signal }, 'reading the voice');
export async function probeDuration(bin, file) { const r = await where().run(bin, ['-hide_banner', '-i', file]); const m = /Duration: (\d+):(\d+):(\d+\.\d+)/.exec(r.err); return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0; }

/** Word times inside one spoken stretch, shared out by the words' lengths. */
export function wordTimes(text, start, end) {
  const words = String(text).split(/\s+/).filter(Boolean), weight = (w) => w.length + 1 + (/[.!?,;:]$/.test(w) ? 3 : 0), sum = words.reduce((n, w) => n + weight(w), 0);
  let t = start; return words.map((w) => { const d = ((end - start) * weight(w)) / sum, x = { text: w, start: t, end: t + d }; t += d; return x; });
}
/** ElevenLabs' character times → word times, and how long each beat's picture stays. */
export function fromAlignment(says, a, total) {
  const chars = a.characters, from = a.character_start_times_seconds, to = a.character_end_times_seconds, words = [], starts = [];
  let i = 0;
  for (const say of says) {
    let first = null;
    for (const w of say.split(/\s+/).filter(Boolean)) {
      while (i < chars.length && /\s/.test(chars[i])) i++;
      const s = from[i] ?? to.at(-1) ?? 0; let e = s; for (let n = 0; n < w.length && i < chars.length; n++, i++) e = to[i];
      words.push({ text: w, start: s, end: e }); first ??= s;
    }
    starts.push(first ?? 0);
  }
  const end = Math.max(total, to.at(-1) ?? 0);
  return { words, durations: starts.map((s, k) => (k === starts.length - 1 ? end : starts[k + 1]) - (k ? s : 0)) };
}

/** 2 to 3 words at a time, never across the end of a sentence. */
export function captionGroups(words) {
  const out = []; let g = [];
  const flush = () => { if (g.length) { out.push({ text: g.map((w) => w.text).join(' '), start: g[0].start, end: g.at(-1).end }); g = []; } };
  for (const w of words) {
    if (g.length && [...g, w].map((x) => x.text).join(' ').length > 18) flush();
    g.push(w);
    if (g.length >= 3 || /[.!?,;:]["”']?$/.test(w.text)) flush();
  }
  flush();
  for (let i = 0; i < out.length - 1; i++) out[i].end = Math.min(out[i + 1].start, out[i].end + 0.4);
  return out;
}
const stamp = (s) => { const cs = Math.max(0, Math.round(s * 100)); return `${Math.floor(cs / 360000)}:${String(Math.floor(cs / 6000) % 60).padStart(2, '0')}:${String(Math.floor(cs / 100) % 60).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`; };
// Kept clear of YouTube's buttons (right side) and title (bottom).
export const MARGIN = { left: 90, right: 170, bottom: 520 };
export function assFile(groups, { size = 96 } = {}) {
  const line = (g) => { const t = g.text.replace(/[{}\\]/g, '').toUpperCase(), long = Math.max(...t.split(' ').map((w) => w.length)); return `Dialogue: 0,${stamp(g.start)},${stamp(g.end)},C,,0,0,0,,${long > 12 ? `{\\fs${Math.floor((size * 12) / long)}}` : ''}${t}`; };
  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${W}
PlayResY: ${H}
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: C,Arial Black,${size},&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,8,3,2,${MARGIN.left},${MARGIN.right},${MARGIN.bottom},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${groups.map(line).join('\n')}
`;
}

const assFilter = (fontsDir) => `ass=captions.ass${fontsDir && existsSync(fontsDir) ? `:fontsdir='${fontsDir}'` : ''}`;

/** pictures → one moving clip each → crossfaded together with the captions, the voice and (his own) music. durations[i]: how long picture i stays. */
export async function render(bin, { folder, pics, durations, voice, speed = 1, music = null, out, fontsDir, signal }) {
  const total = durations.reduce((a, b) => a + b, 0), clips = [];
  for (let i = 0; i < pics.length; i++) { // one at a time: an 8 GB Mac
    const len = durations[i] + (i < pics.length - 1 ? XFADE : 0), frames = Math.max(2, Math.round(len * FPS)), clip = path.join(folder, `clip-${i + 1}.mp4`);
    const z = i % 2 ? `1.14-0.14*on/${frames}` : `1+0.14*on/${frames}`, x = i % 4 < 2 ? 'iw/2-(iw/zoom/2)' : `(iw-iw/zoom)*on/${frames}`;
    await must(bin, ['-y', '-v', 'error', '-i', pics[i], '-vf', `scale=1620:2880:force_original_aspect_ratio=increase,crop=1620:2880,zoompan=z='${z}':x='${x}':y='ih/2-(ih/zoom/2)':d=${frames}:s=${W}x${H}:fps=${FPS},format=yuv420p`, '-frames:v', String(frames), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', clip], { signal }, `picture ${i + 1}`);
    clips.push(clip);
  }
  const graph = []; let v = '0:v', at = 0;
  for (let i = 1; i < clips.length; i++) { at += durations[i - 1]; graph.push(`[${v}][${i}:v]xfade=transition=fade:duration=${XFADE}:offset=${at.toFixed(3)}[x${i}]`); v = `x${i}`; }
  graph.push(`[${v}]${assFilter(fontsDir)},format=yuv420p[vout]`);
  const vi = clips.length, voiceChain = `[${vi}:a]${speed !== 1 ? `atempo=${speed.toFixed(3)},` : ''}aresample=48000,apad[voice]`;
  graph.push(voiceChain);
  if (music) graph.push(`[${vi + 1}:a]aresample=48000,volume=0.12[bed]`, `[voice][bed]amix=inputs=2:duration=first:normalize=0[mix]`);
  graph.push(`[${music ? 'mix' : 'voice'}]atrim=0:${total.toFixed(3)},loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[aout]`);
  await must(bin, ['-y', '-v', 'error', ...clips.flatMap((c) => ['-i', c]), '-i', voice, ...(music ? ['-stream_loop', '-1', '-i', music] : []), '-filter_complex', graph.join(';'), '-map', '[vout]', '-map', '[aout]',
    '-t', total.toFixed(3), '-r', String(FPS), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-maxrate', '5M', '-bufsize', '10M', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', path.basename(out)], { cwd: folder, signal }, 'the render');
  await Promise.all(clips.map((c) => fs.rm(c, { force: true })));
}

/** The captions alone on black, small: where do they land, and are they drawn at all? → { x0, x1, y0, y1 } in full-size pixels, or null. */
export async function captionBox(bin, { folder, fontsDir, duration, signal }) {
  const r = await must(bin, ['-v', 'error', '-f', 'lavfi', '-i', `color=black:s=${W}x${H}:r=4:d=${duration.toFixed(2)}`, '-vf', `${assFilter(fontsDir)},scale=270:480,format=gray`, '-f', 'rawvideo', 'pipe:1'], { cwd: folder, signal, keepOut: true }, 'checking the captions');
  let x0 = 270, x1 = -1, y0 = 480, y1 = -1; const b = r.out;
  for (let i = 0; i < b.length; i++) if (b[i] > 120) { const p = i % 129600, x = p % 270, y = (p / 270) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return x1 < 0 ? null : { x0: x0 * 4, x1: (x1 + 1) * 4, y0: y0 * 4, y1: (y1 + 1) * 4 };
}

export async function check(bin, { out, folder, fontsDir, signal }) {
  const info = (await where().run(bin, ['-hide_banner', '-i', out], { signal })).err, duration = await probeDuration(bin, out), problems = [];
  const bad = (kind, say, more = {}) => problems.push({ kind, say, ...more });
  if (duration < 15) bad('short', `it is only ${Math.round(duration)} seconds`); if (duration > 59) bad('long', `it is ${Math.round(duration)} seconds, over the Shorts limit I use`);
  if (!new RegExp(`Video: .*\\b${W}x${H}\\b`).test(info)) bad('size', 'it is not 1080 by 1920');
  if (!/Audio: /.test(info)) bad('audio', 'it has no sound');
  const black = (await must(bin, ['-hide_banner', '-nostats', '-i', out, '-vf', 'blackdetect=d=0.5:pix_th=0.10', '-an', '-f', 'null', '-'], { signal }, 'checking the picture')).err;
  const m = /black_start:([\d.]+)/.exec(black); if (m) bad('black', `the screen is black at second ${Math.round(+m[1])}`, { at: +m[1] });
  const box = await captionBox(bin, { folder, fontsDir, duration, signal });
  if (!box) bad('captions', 'the captions were not drawn');
  else if (box.x0 < 40 || box.x1 > W - 120 || box.y0 < 250 || box.y1 > H - 400) bad('safe', 'the captions reach under YouTube’s buttons', { box });
  return { duration, problems, box };
}
