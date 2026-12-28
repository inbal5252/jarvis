// Draws a timeline (videoplan.mjs) with ffmpeg: every shot by itself, so a long edit needs no more memory than a short one, then captions, sound and the last check.
// Sound is mixed here, sample by sample: the music goes down when someone speaks, and every sound effect lands with its loudest point on the picture it belongs to.
import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ff, loudness, looks, pcm, probe, run } from './videotools.mjs';
import { FPS, GRADES, SHAPES, TINT } from './videoplan.mjs';

const HERE = fileURLToPath(new URL('./video/', import.meta.url)), SFX = (() => { try { return JSON.parse(readFileSync(path.join(HERE, 'sfx/index.json'), 'utf8')); } catch { return {}; } })(), RATE = 48000;
export const SOUNDS = Object.keys(SFX);
const n4 = (x) => Number(x.toFixed(4)), even = (x) => Math.max(2, Math.round(x / 2) * 2);
const HDR = 'zscale=t=linear:npl=203,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=mobius:desat=0,zscale=t=bt709:m=bt709:r=tv';

/** How the clip's own time runs inside a shot: fast, slow in the middle, fast. → { take: seconds of the clip it needs, expr: new time from old time } */
export function ramp(sp, seconds) {
  if (!sp) return { take: seconds, expr: null }; if (sp.flat) return { take: seconds * sp.flat, expr: `(PTS-STARTPTS)/${n4(sp.flat)}` };
  const K = 12, v = (u) => (u < 0.28 ? sp.from + (sp.mid - sp.from) * (0.5 - 0.5 * Math.cos(Math.PI * u / 0.28)) : u < 0.62 ? sp.mid : sp.mid + (sp.to - sp.mid) * (0.5 - 0.5 * Math.cos(Math.PI * (u - 0.62) / 0.38))), src = [0]; for (let i = 0; i < K; i++) src.push(src[i] + v((i + 0.5) / K) * seconds / K);
  const scale = sp.take ? sp.take / src[K] : 1; let e = `${n4(seconds)}+(T-${n4(src[K] * scale)})`; for (let i = K - 1; i >= 0; i--) { const a = src[i] * scale, b = src[i + 1] * scale; e = `if(lt(T,${n4(b)}),${n4(seconds * i / K)}+(T-${n4(a)})*${n4(seconds / K / (b - a))},${e})`; } return { take: src[K] * scale, expr: `(${e})/TB` };
}
/** One shot → its ffmpeg picture filter. m: probe() of its file. */
export function shotFilter(s, m, W, H, { grade = '', taste = { effects: 1 } } = {}) {
  const sec = s.n / FPS, r = ramp(s.speed, sec), z = s.zoom ?? { from: 1, to: 1 }, a = W / H, src = m.w / m.h, still = !s.enter || s.enter === 'cut', moves = Math.abs(z.to - z.from) > 0.002, base = moves ? 1 : z.from, out = [];
  if (s.black) return { vf: `scale=${W}:${H},setsar=1,fps=${FPS},tpad=stop_mode=clone:stop_duration=2,drawbox=c=black:t=fill,format=yuv420p`, take: 0.2 };
  if (m.hdr) out.push(HDR); if (r.expr) out.push(`setpts='${r.expr}'`); else out.push('setpts=PTS-STARTPTS');
  const blur = s.wide && src > a * 1.05; if (blur) out.push(`split[a][b];[a]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=24:2,eq=brightness=-.12[a];[b]scale=${W}:-2:flags=lanczos[b];[a][b]overlay=0:(H-h)/2`);
  else { const cw = Math.min(m.w, m.h * a) / base, ch = cw / a, x = Math.min(m.w - cw, Math.max(0, (s.x ?? 0.5) * m.w - cw / 2)), y = Math.max(0, (m.h - ch) * (s.talk ? 0.38 : 0.5)); out.push(`crop=${even(cw)}:${even(ch)}:${Math.round(x)}:${Math.round(y)}`, `scale=${W}:${H}:flags=lanczos`); }
  out.push('setsar=1', `fps=${FPS}`, `tpad=stop_mode=clone:stop_duration=2`);
  const e = taste.effects ?? 1, hit = (s.hit ?? 0) * e, over = z.over ?? s.n, parts = []; // zoom and shake in one step, between the pixels, so a slow push never trembles
  if (moves) parts.push(`${n4(z.from)}+(${n4(z.to - z.from)})*${z.over ? `(1-pow(1-min(1,on/${over}),3))` : `min(1,on/${Math.max(1, s.n - 1)})`}`); else parts.push('1'); if (s.enter === 'zoom') parts.push(`${n4(0.32 * Math.min(1.2, e))}*exp(-on/2.4)`); if (hit) parts.push(`${n4(0.05 * hit)}*exp(-on/4)`);
  const whip = s.enter === 'whip';
  if (moves || s.enter === 'zoom' || hit || whip) { const Z = `(${parts.join('+')})`, sx = `${hit ? `+W*${n4(0.022 * hit)}*exp(-on/3.2)*sin(on*2.3)` : ''}${whip ? '+W*0.55*exp(-on/1.5)' : ''}`, sy = hit ? `+H*${n4(0.012 * hit)}*exp(-on/3.2)*cos(on*2.9)` : '', L = `(W-W/${Z})/2${sx}`, R = `(W+W/${Z})/2${sx}`, T = `(H-H/${Z})/2${sy}`, B = `(H+H/${Z})/2${sy}`; out.push(`perspective=x0='${L}':y0='${T}':x1='${R}':y1='${T}':x2='${L}':y2='${B}':x3='${R}':y3='${B}':interpolation=cubic:sense=source:eval=frame`); }
  if (s.soft) out.push(`boxblur=${Math.round(W * 0.012)}:2`, 'eq=brightness=-.10:saturation=.8');
  if (s.glow && e > 0.2) out.push(`format=gbrp,split[g0][g1];[g1]scale=${even(W / 4)}:${even(H / 4)},curves=master='0/0 0.55/0 1/1',gblur=sigma=9,scale=${W}:${H}[g1];[g0][g1]blend=all_mode=screen:all_opacity=${n4(Math.min(0.9, s.glow * e))}`);
  if (grade) out.push(grade); if (TINT[taste.tint]) out.push(TINT[taste.tint]); if (s.white) out.push(`fade=t=out:s=${Math.max(0, s.n - s.white)}:n=${s.white}:color=white`); if (whip) out.push("avgblur=sizeX=60:sizeY=2:enable='lt(n,4)'"); if (s.enter === 'flash') out.push('fade=t=in:s=0:n=5:color=white'); if (s.enter === 'glitch' || hit >= 0.9 || (s.split && e > 0.3)) out.push(`rgbashift=rh=-${Math.round(W * 0.012)}:bh=${Math.round(W * 0.012)}:enable='lt(n,${s.enter === 'glitch' ? 5 : 4})'`); if (s.enter === 'invert') out.push("negate=enable='lt(n,2)'");
  out.push('format=yuv420p'); return { vf: out.join(','), take: r.take + (still ? 0.1 : 0.1) };
}

// ---- captions
const RTL = /[\u0590-\u08ff]/, stamp = (t) => { t = Math.max(0, t); const c = Math.round(t * 100); return `${Math.floor(c / 360000)}:${String(Math.floor(c / 6000) % 60).padStart(2, '0')}:${String(Math.floor(c / 100) % 60).padStart(2, '0')}.${String(c % 100).padStart(2, '0')}`; };
const bgr = (hex) => { const h = /^#?([0-9a-f]{6})$/i.exec(hex)?.[1] ?? 'FFE14D'; return `&H${h.slice(4)}${h.slice(2, 4)}${h.slice(0, 2)}&`.toUpperCase(); }, clean = (w) => String(w).replace(/[{}\\\n]/g, '');
/** Words in groups that are read at one glance: one to three words, a new group after a full stop or a breath. */
export function groups(words, { most = 3, letters = 16 } = {}) { const out = []; let g = []; for (const [i, w] of words.entries()) { g.push(w); const next = words[i + 1], len = g.map((x) => x.w).join(' ').length; if (!next || g.length >= most || len + 1 + next.w.length > letters || /[.!?…,;:]$/.test(w.w) || next.from - w.to > 0.3) { out.push(g); g = []; } } return out; }
export function captions(t, taste) {
  const [W, H] = SHAPES[t.shape], tall = H > W, U = Math.min(W, H), S = Math.round((tall ? 108 : 68) * (taste.size ?? 1) * (Math.min(W, H) / 1080)), y = Math.round(H * (tall ? 0.665 : 0.86)), hot = bgr(taste.color ?? '#FFE14D'), pop = '\\fscx88\\fscy88\\t(0,70,\\fscx104\\fscy104)\\t(70,120,\\fscx100\\fscy100)';
  const head = `[Script Info]\nScriptType: v4.00+\nPlayResX: ${W}\nPlayResY: ${H}\nWrapStyle: 0\nScaledBorderAndShadow: yes\nYCbCr Matrix: TV.709\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n`
    + `Style: Pop,Jarvis Heavy,${S},&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,0,0,0,0,100,100,0,0,1,${Math.max(3, Math.round(S * 0.085))},${Math.round(S * 0.04)},5,60,60,0,-1\nStyle: Box,Jarvis Heavy,${Math.round(S * 0.86)},&H00101010,&H00101010,&H00${hot.slice(2, -1)},&H00${hot.slice(2, -1)},0,0,0,0,100,100,0,0,3,${Math.round(S * 0.22)},0,5,60,60,0,-1\nStyle: Quiet,Jarvis Text,${Math.round(S * 0.58)},&H00FFFFFF,&H00FFFFFF,&H50000000,&H78000000,0,0,0,0,100,100,0,0,1,${Math.max(2, Math.round(S * 0.035))},${Math.round(S * 0.03)},5,90,90,0,-1\nStyle: Title,Jarvis Heavy,${Math.round((tall ? 108 : 84) * Math.min(W, H) / 1080)},&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,0,0,0,0,100,100,0,0,1,${tall ? 9 : 7},4,8,80,80,${Math.round(H * (tall ? 0.15 : 0.08))},-1\n${['Line,Jarvis Text,' + Math.round(U * 0.056) + ',&H00FFFFFF,&H00FFFFFF,&H00000000,&H90000000,0,0,0,0,100,100,' + Math.round(U * 0.004) + ',0,1,0,3', 'Doom,Jarvis Text,' + Math.round(U * 0.1) + ',&H00FFFFFF,&H00FFFFFF,&H00000000,&H90000000,0,0,0,0,100,100,' + Math.round(U * 0.022) + ',0,1,0,3', 'Ad,Jarvis Text,' + Math.round(U * 0.092) + ',&H00FFFFFF,&H00FFFFFF,&H00000000,&H90000000,0,0,0,0,100,100,0,0,1,0,3', 'Card,Jarvis Heavy,' + Math.round(U * 0.15) + ',&H00FFFFFF,&H00FFFFFF,&H00000000,&H90000000,0,0,0,0,100,100,0,0,1,0,3'].map((x) => `Style: ${x},5,80,80,0,-1`).join('\n')}\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`;
  const L = [], add = (a, b, st, text, layer = 0) => { if (b - a > 0.03) L.push(`Dialogue: ${layer},${stamp(a)},${stamp(b)},${st},,0,0,0,,${text}`); };
  if (t.title) { const x = t.title.text, big = RTL.test(x) ? x : x.toUpperCase(); add(t.title.from, t.title.to, 'Title', `{\\fad(0,160)${pop}}${clean(big)}`, 2); }
  for (const x of t.texts ?? []) { const y1 = Math.round(H * (x.look === 'Ad' ? (tall ? 0.72 : 0.8) : 0.5)), up = x.look === 'Doom' && !RTL.test(x.text) ? x.text.toUpperCase() : x.text; add(x.from, x.to, x.look, `{\\move(${W / 2},${y1 + Math.round(H * 0.008)},${W / 2},${y1},0,600)\\fad(300,${x.look === 'Card' ? 0 : 260})\\blur0.6}${clean(up)}`, 2); }
  if (t.style && taste.captions !== 'none') for (const g of groups(t.words, { most: 6, letters: 26 })) add(g[0].from, g.at(-1).to + 0.05, 'Line', `{\\pos(${W / 2},${Math.round(H * 0.72)})\\fad(90,90)}${g.map((w) => clean(w.w)).join(' ')}`, 1);
  else if (taste.captions !== 'none') {
    const st = { pop: 'Pop', box: 'Box', quiet: 'Quiet' }[taste.captions] ?? 'Pop', gs = groups(t.words, st === 'Quiet' ? { most: 7, letters: 34 } : { letters: tall ? 15 : 24, most: tall ? 3 : 5 });
    gs.forEach((g, i) => { const end = Math.min(g.at(-1).to + 0.25, gs[i + 1]?.[0].from ?? t.frames / FPS), rtl = g.some((w) => RTL.test(w.w)), up = (w) => (st === 'Pop' && !rtl ? clean(w).toUpperCase() : clean(w)).replace(/[.,;:]+$/, st === 'Quiet' ? '$&' : ''); const at = `{\\pos(${W / 2},${y})`;
      if (st !== 'Pop') return add(g[0].from, end, st, `${at}${st === 'Box' ? pop : '\\fad(60,60)'}}${g.map((w) => up(w.w)).join(' ')}`);
      g.forEach((w, k) => { const to = g[k + 1]?.from ?? end; add(w.from, to, st, `${at}${k ? '' : pop}}${g.map((v, q) => (q === k || v.key ? `{\\1c${hot}${v.key ? '\\fscx112\\fscy112' : ''}}${up(v.w)}{\\1c&HFFFFFF&${v.key ? '\\fscx100\\fscy100' : ''}}` : up(v.w))).join(' ')}`); }); });
  }
  return L.length ? head + L.join('\n') + '\n' : null;
}

// ---- sound
const gain = (db) => 10 ** (db / 20), level = (x) => { let s = 0, n = 0; for (let i = 0; i < x.length; i += 480) { let e = 0; const z = Math.min(x.length, i + 480); for (let k = i; k < z; k++) e += x[k] * x[k]; e /= z - i; if (e > 1e-5) { s += e; n++; } } return n ? 10 * Math.log10(s / n) : -60; };
/** → two channels, 48,000 numbers a second each, one after the other. song: { file, from } ; media: [{ file, sound }] */
export async function mix(t, media, { song = null, taste = {}, keep = 0, signal = null } = {}) {
  const N = Math.ceil(t.frames / FPS * RATE), out = new Float32Array(N * 2), said = new Float32Array(Math.ceil(t.frames / FPS * 100) + 2), files = [...new Set(t.voice.map((v) => v.src))];
  for (const k of files) { if (!media[k].sound) continue; const x = await pcm(media[k].file, { rate: RATE, signal, filter: 'highpass=f=75,afftdn=nr=12:nf=-40:tn=1,equalizer=f=3200:t=q:w=1.2:g=2.5,acompressor=threshold=-22dB:ratio=3:attack=6:release=140' }), parts = t.voice.filter((v) => v.src === k), only = parts.flatMap((v) => [...x.subarray(Math.round(v.from * RATE), Math.round((v.from + v.n / FPS) * RATE)).filter((_, i) => i % 16 === 0)]), g = Math.min(12, gain(-19 - level(Float32Array.from(only)))); // the same loudness for everyone who speaks
    for (const v of parts) { const a = Math.round(v.at / FPS * RATE), n = Math.min(N - a, Math.round(v.n / FPS * RATE)), b = Math.round(v.from * RATE), F = 384; for (let i = 0; i < n; i++) { const e = Math.min(1, i / F, (n - i) / F), y = (x[b + i] ?? 0) * g * e; out[(a + i) * 2] += y; out[(a + i) * 2 + 1] += y; } for (let q = Math.floor(v.at / FPS * 100); q < (v.at + v.n) / FPS * 100 && q < said.length; q++) { let m = 0; for (let i = 0; i < 480; i += 8) m = Math.max(m, Math.abs(x[b + Math.round((q / 100 - v.at / FPS) * RATE) + i] ?? 0) * g); said[q] = m > 0.02 ? 1 : 0; } } }
  if (keep > 0) for (const s of t.shots) { if (!media[s.src]?.sound || s.speed) continue; const x = await pcm(media[s.src].file, { rate: RATE, channels: 2, from: s.in, to: s.in + s.n / FPS, signal }).catch(() => new Float32Array(0)), a = Math.round(s.at / FPS * RATE); for (let i = 0; i < x.length / 2 && a + i < N; i++) { const e = Math.min(1, i / 480, (x.length / 2 - i) / 480) * keep; out[(a + i) * 2] += x[i * 2] * e; out[(a + i) * 2 + 1] += x[i * 2 + 1] * e; } }
  if (song) { const S = N / RATE, x = await pcm(song.file, { rate: RATE, channels: 2, from: song.from ?? 0, to: (song.from ?? 0) + S + 0.05, signal }), talk = t.kind === 'talk', line = t.voice.length > 0, g = gain((talk ? -19 : -13.5) - level(x) + 20 * Math.log10(Math.max(0.05, taste.music ?? 1))), len = x.length / 2; let duck = talk ? 0.35 : 1; const down = 1 - Math.exp(-1 / (0.09 * RATE)), up = 1 - Math.exp(-1 / (0.45 * RATE));
    for (let i = 0; i < N; i++) { const want = !line ? 1 : said[Math.min(said.length - 1, Math.floor((i / RATE + 0.06) * 100))] ? 0.3 : talk ? 0.85 : 1; duck += (want - duck) * (want < duck ? down : up); const k = len ? i % len : 0, e = Math.min(1, i / (talk ? 9600 : 240), (N - i) / (RATE * (talk ? 0.9 : t.style === 'ad' ? 1.6 : 0.25))) * g * duck; out[i * 2] += (x[k * 2] ?? 0) * e; out[i * 2 + 1] += (x[k * 2 + 1] ?? 0) * e; } }
  for (const c of t.cues) { const s = SFX[c.id]; if (!s || (taste.sfx ?? 1) <= 0) continue; const x = await pcm(path.join(HERE, 'sfx', `${c.id}.flac`), { rate: RATE, channels: 2, signal }), end = c.id.startsWith('riser') ? s.s : s.at, a = Math.round((c.at - end) * RATE), g = gain(c.db - s.lufs - 6) * Math.min(1.6, taste.sfx ?? 1); for (let i = Math.max(0, -a); i < x.length / 2 && a + i < N; i++) { out[(a + i) * 2] += x[i * 2] * g; out[(a + i) * 2 + 1] += x[i * 2 + 1] * g; } }
  return out;
}

/** Draws it. media: [{ file, ...probe() }]. → { file, s, checks } */
export async function render(t, media, { out, work, song = null, taste, keep = 0, signal = null, tell = () => {}, quick = false } = {}) {
  await fs.mkdir(work, { recursive: true }); const [W0, H0] = SHAPES[t.shape], k = quick ? 0.5 : 1, W = even(W0 * k), H = even(H0 * k), grade = GRADES[taste.grade] ?? '', list = []; const x264 = (crf, preset) => ['-c:v', 'libx264', '-preset', preset, '-crf', String(crf), '-pix_fmt', 'yuv420p', '-r', String(FPS)];
  for (const [i, s] of t.shots.entries()) {
    const m = media[s.src], f = path.join(work, `s${String(i).padStart(4, '0')}.mp4`), { vf, take } = shotFilter(s, m, W, H, { grade: s.grade && taste.grade === t.style ? GRADES[s.grade] : grade, taste }), input = m.kind === 'image' ? ['-loop', '1', '-framerate', String(FPS), '-t', String(s.n / FPS + 0.2), '-i', m.file] : ['-ss', String(n4(s.in)), '-t', String(n4(take + 0.15)), '-i', m.file];
    await ff([...input, '-an', '-vf', vf, '-frames:v', String(s.n), ...x264(13, 'ultrafast'), '-video_track_timescale', '30000', '-y', f], { signal }); list.push(`file '${path.basename(f)}'`); tell(0.7 * (i + 1) / t.shots.length);
  }
  await fs.writeFile(path.join(work, 'list.txt'), list.join('\n')); const subs = captions(t, taste); if (subs) await fs.writeFile(path.join(work, 'words.ass'), subs); await fs.rm(path.join(work, 'fonts'), { recursive: true, force: true }); await fs.cp(path.join(HERE, 'fonts'), path.join(work, 'fonts'), { recursive: true });
  const sound = await mix(t, media, { song, taste, keep, signal }), raw = path.join(work, 'mix.wav'); await ff(['-f', 'f32le', '-ar', String(RATE), '-ac', '2', '-i', '-', '-c:a', 'pcm_f32le', '-y', raw], { input: Buffer.from(sound.buffer), signal }); tell(0.8);
  // The bundled Mac ffmpeg loses the stereo layout after alimiter. Keep the two channels of mix.wav explicit.
  const l = await loudness(raw, { signal }), quiet = !(l.lufs > -60), even14 = quiet ? 'anull' : `loudnorm=I=-14:TP=-1.2:LRA=11:measured_I=${l.lufs}:measured_TP=${l.peak}:measured_LRA=${l.lra}:measured_thresh=${l.thresh}:offset=${l.offset}:linear=false,alimiter=limit=0.86:level=false`;
  await run('ffmpeg', ['-hide_banner', '-nostdin', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', 'list.txt', '-i', 'mix.wav', '-map', '0:v', '-map', '1:a', ...(subs ? ['-vf', `subtitles=words.ass:fontsdir=fonts${quick ? `,scale=${W}:${H}` : ''}`] : []), ...x264(quick ? 24 : 18, quick ? 'veryfast' : 'fast'), '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-af', `${even14},aformat=channel_layouts=stereo,aresample=${RATE}`, '-c:a', 'aac', '-b:a', '256k', '-frames:v', String(t.frames), '-movflags', '+faststart', '-y', path.resolve(out)], { cwd: work, signal }); tell(0.95);
  const checks = await check(out, t, { signal }); await Promise.all(t.shots.map((_, i) => fs.rm(path.join(work, `s${String(i).padStart(4, '0')}.mp4`), { force: true }))); await fs.rm(raw, { force: true }); return { file: out, s: t.frames / FPS, checks };
}
/** Looks at the finished file itself: → { bad: [plain words], lufs, peak, cuts } */
export async function check(file, t, { signal = null } = {}) {
  const bad = [], m = await probe(file), want = t.frames / FPS; if (Math.abs(m.s - want) > 0.25) bad.push(`it is ${m.s.toFixed(1)} s long and should be ${want.toFixed(1)} s`); if (!m.sound) bad.push('it has no sound');
  const l = await loudness(file, { signal }); if (l.lufs > -60) { if (Math.abs(l.lufs + 14) > 2.5) bad.push(`its loudness is ${l.lufs} instead of -14`); if (l.peak > 0) bad.push('its sound is too loud at one place'); } else if (t.voice.length || t.kind === 'beat') bad.push('it is silent');
  const v = await looks(file, { signal }), dark = v.light.filter((x) => x < 6).length * v.step, still = (() => { let a = 0, b = 0; for (const x of v.move) { b = x < 0.02 ? b + 1 : 0; a = Math.max(a, b); } return a * v.step; })(); if (dark > 0.6) bad.push(`${dark.toFixed(1)} s are black`); if (still > 4 && t.kind === 'beat') bad.push(`nothing moves for ${still.toFixed(1)} s`); return { bad, lufs: l.lufs, peak: l.peak, cuts: v.cuts.length };
}
