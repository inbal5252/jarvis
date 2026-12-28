// The video editor's hands and ears: what is in a file, where someone speaks, where the beats are, where something moves, and how loud it is.
// Everything here is measured with ffmpeg and plain arithmetic on this Mac. No model, nothing leaves the Mac.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const own = (n) => fileURLToPath(new URL(`./ffmpeg/${n}`, import.meta.url));
// Tests run from source before the bundle is made. Prefer the build script's checked
// cache to a system FFmpeg that may lack libass (needed by titles and captions).
const cached = (n) => fileURLToPath(new URL(`./vendor/ffmpeg-b6.1.1/${n}`, import.meta.url));
/** Jarvis's own ffmpeg (fetch-ffmpeg.sh), else one that is installed. */
export const toolPath = (n) => [own(n), cached(n), `/opt/homebrew/bin/${n}`, `/usr/local/bin/${n}`, `/usr/bin/${n}`].find((p) => existsSync(p)) ?? null;
export const hasTools = () => !!toolPath('ffmpeg') && !!toolPath('ffprobe');

let live = new Set();
/** Runs a tool. → its output as bytes. Throws with the last lines of what it said. */
export function run(name, args, { input = null, timeout = 20 * 60_000, max = 1 << 30, onLine = null, signal = null, cwd } = {}) {
  const bin = toolPath(name); if (!bin) return Promise.reject(new Error('The video part is missing from this build. Quit me and open me again so it can download.'));
  return new Promise((ok, no) => {
    const p = spawn(bin, args, { stdio: ['pipe', 'pipe', 'pipe'], cwd }); live.add(p); let out = [], n = 0, err = '', over = false; const end = (f, v) => { clearTimeout(t); live.delete(p); signal?.removeEventListener('abort', stop); f(v); }, stop = () => { over = 'stopped'; p.kill('SIGKILL'); }, t = setTimeout(() => { over = 'it took too long'; p.kill('SIGKILL'); }, timeout);
    if (signal?.aborted) stop(); else signal?.addEventListener('abort', stop, { once: true });
    p.stdout.on('data', (d) => { n += d.length; if (n > max) { over = 'too big'; p.kill('SIGKILL'); } else out.push(d); }); p.stderr.on('data', (d) => { const s = String(d); err = (err + s).slice(-6000); onLine?.(s); }); p.stdin.on('error', () => {}); p.on('error', (e) => end(no, e));
    p.on('close', (c) => (c === 0 && !over ? end(ok, Object.assign(Buffer.concat(out), { said: err })) : end(no, new Error(over || err.trim().split('\n').slice(-3).join(' ').slice(-300) || `${name} ended with ${c}`)))); if (input) p.stdin.end(input); else p.stdin.end();
  });
}
export const stopAll = () => { for (const p of live) p.kill('SIGKILL'); };
process.on('exit', stopAll);
const ff = (args, o) => run('ffmpeg', ['-hide_banner', '-nostdin', '-loglevel', 'error', ...args], o);

/** → { kind: 'video' | 'audio' | 'image', s, w, h, fps, sound, hdr } (w and h as it is seen, after turning) */
export async function probe(file, o) {
  const j = JSON.parse(String(await run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file], { timeout: 30_000, ...o }))), v = j.streams?.find((x) => x.codec_type === 'video' && !x.disposition?.attached_pic), a = j.streams?.find((x) => x.codec_type === 'audio');
  const rate = (r) => { const [x, y] = String(r ?? '0/1').split('/').map(Number); return y ? x / y : 0; }, s = Number(j.format?.duration) || Number(v?.duration) || Number(a?.duration) || 0;
  if (!v && !a) throw new Error('That is not a video, a picture or a sound.'); if (!v) return { kind: 'audio', s, sound: true };
  const turn = Math.abs(Number(v.side_data_list?.find((x) => x.rotation != null)?.rotation ?? v.tags?.rotate ?? 0)) % 180 === 90, w = turn ? v.height : v.width, h = turn ? v.width : v.height, still = /^(?:png|mjpeg|webp|bmp|tiff|gif|hevc)$/.test(v.codec_name) && !a && (s < 0.2 || !(rate(v.avg_frame_rate) > 0) || /image2|_pipe/.test(j.format?.format_name ?? ''));
  return { kind: still ? 'image' : 'video', s, w, h, fps: rate(v.avg_frame_rate) || rate(v.r_frame_rate) || 30, sound: !!a, hdr: /arib-std-b67|smpte2084/.test(v.color_transfer ?? '') };
}

/** Its sound as numbers from -1 to 1. */
export async function pcm(file, { rate = 16000, channels = 1, from = 0, to = null, filter = null, signal = null } = {}) {
  const b = await ff([...(from ? ['-ss', String(from)] : []), ...(to != null ? ['-t', String(to - from)] : []), '-i', file, '-vn', '-ac', String(channels), '-ar', String(rate), ...(filter ? ['-af', filter] : []), '-f', 'f32le', '-'], { signal });
  return new Float32Array(b.buffer, b.byteOffset, b.length >> 2).slice();
}
const DB = (x) => 20 * Math.log10(Math.max(1e-6, x));

/** Where someone speaks: [{ from, to }] in seconds. The room's own noise is measured first, so a fan or a quiet voice is no problem. */
export function speechIn(x, rate, { gap = 0.32, least = 0.14, before = 0.07, after = 0.12 } = {}) {
  const hop = Math.round(rate * 0.01), n = Math.floor(x.length / hop); if (n < 10) return []; const e = new Float32Array(n); let hp = 0, last = 0;
  for (let i = 0; i < n; i++) { let s = 0; for (let k = i * hop; k < (i + 1) * hop; k++) { hp = 0.96 * (hp + x[k] - last); last = x[k]; s += hp * hp; } e[i] = DB(Math.sqrt(s / hop)); }
  const sorted = [...e].sort((a, b) => a - b), low = sorted[Math.floor(n * 0.1)], high = sorted[Math.floor(n * 0.95)]; if (high < -55) return []; if (high - low < 9) return [{ from: 0, to: x.length / rate }];
  const on = Math.max(low + Math.min(12, (high - low) * 0.35), high - 34), off = on - 4, out = []; let at = -1, quiet = 0;
  for (let i = 0; i < n; i++) { if (at < 0) { if (e[i] > on) { at = i; quiet = 0; } } else if (e[i] < off) { if (++quiet * 0.01 >= gap) { out.push([at, i - quiet + 1]); at = -1; } } else quiet = 0; } if (at >= 0) out.push([at, n - quiet]);
  const end = x.length / rate; return out.filter(([a, b]) => (b - a) * 0.01 >= least).map(([a, b]) => ({ from: Math.max(0, a * 0.01 - before), to: Math.min(end, b * 0.01 + after) }));
}

// ---- beats
function fft(re, im) { const n = re.length; for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } } for (let s = 2; s <= n; s <<= 1) { const a = -2 * Math.PI / s, h = s >> 1; for (let i = 0; i < n; i += s) for (let k = 0; k < h; k++) { const c = Math.cos(a * k), d = Math.sin(a * k), p = i + k, q = p + h, r = re[q] * c - im[q] * d, m = re[q] * d + im[q] * c; re[q] = re[p] - r; im[q] = im[p] - m; re[p] += r; im[p] += m; } } }
/** A song's beats: { bpm, beats: [s], bars: [s] (every fourth, the heavy one), drop: s or null, sure: 0 to 1 }. x at 22050 Hz, one channel. */
export function beatsIn(x, rate = 22050) {
  const N = 1024, H = 256, n = Math.floor((x.length - N) / H), step = H / rate; if (n < 200) return { bpm: 120, beats: [], bars: [], drop: null, sure: 0 };
  const win = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N)), B = 24, edges = Array.from({ length: B + 1 }, (_, i) => Math.max(1, Math.round(N / 2 * (40 * (9000 / 40) ** (i / B)) / (rate / 2)))), flux = new Float32Array(n), low = new Float32Array(n), re = new Float64Array(N), im = new Float64Array(N); let was = new Float32Array(B);
  for (let i = 0; i < n; i++) { for (let k = 0; k < N; k++) { re[k] = x[i * H + k] * win[k]; im[k] = 0; } fft(re, im); const now = new Float32Array(B); let f = 0; for (let b = 0; b < B; b++) { let s = 0; const a = edges[b], z = Math.max(a + 1, edges[b + 1]); for (let k = a; k < z; k++) s += re[k] * re[k] + im[k] * im[k]; now[b] = Math.log1p(20 * Math.sqrt(s / (z - a))); const d = now[b] - was[b]; if (d > 0) f += d * (b < 6 ? 1.6 : 1); if (b < 6) low[i] += now[b]; } flux[i] = i ? f : 0; was = now; }
  const env = new Float32Array(n), R = Math.round(0.4 / step); let sum = 0; for (let i = 0; i < n; i++) { sum += flux[i]; if (i >= R) sum -= flux[i - R]; env[i] = Math.max(0, flux[i] - sum / Math.min(i + 1, R)); } const top = [...env].sort((a, b) => b - a)[Math.floor(n * 0.01)] || 1; for (let i = 0; i < n; i++) env[i] = Math.min(1.5, env[i] / top);
  // The tempo: how well the pattern matches itself one beat later, and two and four later; around 120 is a little likelier than half or double of it.
  let best = [0, 0], all = 0; const same = (lag) => { let s = 0; const a = Math.floor(lag), f = lag - a; for (let i = 0; i + a + 1 < n; i++) s += env[i] * (env[i + a] * (1 - f) + env[i + a + 1] * f); return s / (n - a); };
  for (let bpm = 70; bpm <= 185; bpm += 0.5) { const lag = 60 / bpm / step, s = (same(lag) + 0.6 * same(lag * 2) + 0.4 * same(lag * 4)) * Math.exp(-0.5 * (Math.log2(bpm / 125) / 0.75) ** 2); all += s; if (s > best[0]) best = [s, bpm]; } const P = 60 / best[1] / step;
  // The beats: the path through the strongest hits that keeps close to that tempo.
  const score = new Float32Array(n), from = new Int32Array(n).fill(-1); for (let i = 0; i < n; i++) { let m = 0, w = -1; for (let j = Math.max(0, Math.round(i - 1.6 * P)); j <= i - 0.6 * P; j++) { const v = score[j] - 60 * Math.log((i - j) / P) ** 2; if (v > m) { m = v; w = j; } } score[i] = env[i] + m; from[i] = w; }
  let at = n - 1; for (let i = Math.max(0, Math.round(n - 1.2 * P)); i < n; i++) if (score[i] > score[at]) at = i; const path = []; for (; at >= 0; at = from[at]) path.unshift(at);
  const LATE = N / 2 / rate, time = (i) => i * step + LATE, hit = path.map((i) => { let k = i; for (let j = Math.max(1, i - 3); j <= Math.min(n - 1, i + 3); j++) if (env[j] > env[k]) k = j; return k; }), beats = hit.map((i) => Math.max(0, time(i)));
  const strong = (i) => { let s = 0; for (let k = Math.max(0, i - 2); k <= Math.min(n - 1, i + 4); k++) s = Math.max(s, low[k]); return s; }, phase = [0, 1, 2, 3].map((q) => { let s = 0, c = 0; for (let i = q; i < hit.length; i += 4) { s += strong(hit[i]) + 2 * env[hit[i]]; c++; } return s / Math.max(1, c); }), first = phase.indexOf(Math.max(...phase)), bars = beats.filter((_, i) => i % 4 === first);
  // The drop: where the low end gets heavier and stays.
  const cum = new Float64Array(n + 1); for (let i = 0; i < n; i++) cum[i + 1] = cum[i] + low[i]; const avg = (a, b) => { a = Math.max(0, Math.round(a)); b = Math.min(n, Math.round(b)); return b > a ? (cum[b] - cum[a]) / (b - a) : 0; }, W = 8 * P, mean = avg(0, n) || 1; let drop = null, jump = 0; for (const t of bars) { const i = (t - LATE) / step; if (i < W * 0.45 || i > n - W * 0.5) continue; const g = (avg(i, i + W) - avg(i - W, i)) / mean; if (g > jump) { jump = g; drop = t; } }
  return { bpm: best[1], beats, bars, drop: jump > 0.22 ? drop : null, sure: Math.min(1, best[0] / (all / 231) / 3) };
}

// ---- pictures
/** How much moves, how sharp and how bright, ten times a second, where on the picture it moves, and where the film itself cuts: { step, move, sharp, light, x, cuts: [s] } */
export async function looks(file, { from = 0, to = null, signal = null } = {}) {
  const W = 96, H = 54, F = 10, b = await ff([...(from ? ['-ss', String(from)] : []), ...(to != null ? ['-t', String(to - from)] : []), '-i', file, '-an', '-vf', `fps=${F},scale=${W}:${H}:flags=area,format=gray`, '-f', 'rawvideo', '-'], { signal }), S = W * H, n = Math.floor(b.length / S), move = [], sharp = [], light = [], cuts = [], x = [];
  for (let i = 0; i < n; i++) { let m = 0, l = 0, z = 0, cx = 0, cw = 0; const o = i * S; for (let y = 1; y < H - 1; y++) for (let u = 1; u < W - 1; u++) { const k = o + y * W + u, v = b[k]; l += v; const g = 4 * v - b[k - 1] - b[k + 1] - b[k - W] - b[k + W]; z += g * g; if (i) { const d = Math.abs(v - b[k - S]); m += d; if (d > 10) { cx += d * u; cw += d; } } } const q = (W - 2) * (H - 2); move.push(m / q); sharp.push(Math.sqrt(z / q)); light.push(l / q); x.push(cw > 60 ? cx / cw / W : null); }
  if (n > 1) move[0] = move[1]; for (let i = 2; i < n; i++) { const near = [move[i - 2], move[i - 1], move[i + 1] ?? 0, move[i + 2] ?? 0], calm = near.reduce((s, v) => s + v, 0) / 4; if (move[i] > 14 && move[i] > 3.2 * (calm + 1)) { cuts.push(from + i / F); move[i] = calm; } } return { step: 1 / F, from, move, sharp, light, cuts, x };
}
/** One picture with numbered moments of the film(s), for a model to look at: marks [{ file, at, name }] → a JPEG */
export async function sheet(marks, { cols = 5, w = 240, h = 300, dir, signal = null } = {}) {
  const parts = []; for (const m of marks) { const b = await ff(['-ss', String(Math.max(0, m.at)), '-i', m.file, '-frames:v', '1', '-vf', `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:black,format=yuvj420p`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { signal, timeout: 60_000 }).catch(() => Buffer.alloc(0)); parts.push(b.length === w * h * 3 ? b : Buffer.alloc(w * h * 3)); }
  const rows = Math.ceil(marks.length / cols), G = 6, W = cols * (w + G), H = rows * (h + G), all = Buffer.alloc(W * H * 3, 255); parts.forEach((b, i) => { const X = (i % cols) * (w + G), Y = Math.floor(i / cols) * (h + G); for (let y = 0; y < h; y++) b.copy(all, ((Y + y) * W + X) * 3, y * w * 3, (y + 1) * w * 3); });
  const font = `${dir ?? fileURLToPath(new URL('./video/fonts/', import.meta.url))}Heavy.ttf`, text = marks.map((m, i) => `drawtext=fontfile='${font}':text='${i + 1}':fontsize=34:fontcolor=yellow:borderw=4:bordercolor=black:x=${(i % cols) * (w + G) + 8}:y=${Math.floor(i / cols) * (h + G) + 6}`).join(',');
  return ff(['-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-i', '-', '-frames:v', '1', '-vf', text, '-q:v', '4', '-f', 'mjpeg', '-'], { input: all, signal });
}
/** How loud the whole thing is: { lufs, peak } */
export async function loudness(file, o) { const r = await run('ffmpeg', ['-hide_banner', '-nostdin', '-i', file, '-vn', '-af', 'loudnorm=I=-14:TP=-1:LRA=11:print_format=json', '-f', 'null', '-'], o), j = JSON.parse(/\{[^{}]*"input_i"[^{}]*\}/.exec(r.said)?.[0] ?? '{}'); return { lufs: Number(j.input_i), peak: Number(j.input_tp), lra: Number(j.input_lra), thresh: Number(j.input_thresh), offset: Number(j.target_offset) }; }
export { ff };
