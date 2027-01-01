// A whole set of original assets from one sentence: a plan (style, colours, list), then every item made by the right maker and checked before it counts.
//   pictures: the picture services Jarvis already has, all with the same style line   icons: SVG written by a model, cleaned and checked here
//   sounds, music, seamless textures, simple 3D models: made here by code from the plan's numbers, so they are his, free, and the same again with one seed
// Each set is a folder with a list of what is in it: who made it, from which words, the rights, size and version. Nothing is a placeholder: what fails is
// left out and named. Not included: photographs of real people, brands, songs of others.
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { randomBytes } from 'node:crypto';
import { clip, tidy } from './phrases.mjs';
import { seeded } from './experiments.mjs';
import { sealPage } from './playbooks.mjs';
import { RATE, wav } from './radio.mjs';

export const LIMITS = { image: 6, icon: 12, sound: 10, music: 2, texture: 4, model: 6 };
const num = (v, lo, hi, d) => (Number.isFinite(+v) && v !== null && v !== '' ? Math.min(hi, Math.max(lo, +v)) : d), hex = (c, d = '#808080') => (/^#[\da-f]{6}$/i.test(c) ? c.toLowerCase() : d), rgb = (c) => [1, 3, 5].map((i) => parseInt(hex(c).slice(i, i + 2), 16));

// ---- sound
/** One effect from a few numbers (like the old arcade makers): wave, pitch sliding from f to g, length, noise, vibrato. */
export function makeSound({ wave = 'square', f = 440, g = f, ms = 250, noise = 0, vibrato = 0, volume = 0.5, seed = 1 } = {}) {
  f = num(f, 30, 6000, 440); g = num(g, 30, 6000, f); const n = Math.round(RATE * num(ms, 30, 4000, 250) / 1000), r = seeded(seed), b = Buffer.alloc(n * 2), nz = num(noise, 0, 1, 0), vib = num(vibrato, 0, 1, 0), vol = num(volume, 0.05, 0.9, 0.5); let ph = 0, last = 0;
  for (let i = 0; i < n; i++) { const t = i / n, hz = f * (g / f) ** t * (1 + vib * 0.08 * Math.sin(2 * Math.PI * 7 * i / RATE)); ph = (ph + hz / RATE) % 1; const w = wave === 'sine' ? Math.sin(2 * Math.PI * ph) : wave === 'saw' ? 2 * ph - 1 : wave === 'triangle' ? 4 * Math.abs(ph - 0.5) - 1 : ph < 0.5 ? 0.7 : -0.7; if (i % Math.max(1, Math.round(RATE / hz / 8)) === 0) last = r() * 2 - 1; const env = Math.min(1, i / (RATE * 0.004)) * (1 - t) ** 1.6; b.writeInt16LE(Math.max(-1, Math.min(1, (w * (1 - nz) + last * nz) * env * vol)) * 32767 | 0, i * 2); }
  return wav(b);
}
const SCALES = { calm: [0, 2, 4, 7, 9], dark: [0, 2, 3, 7, 8], epic: [0, 2, 3, 5, 7, 10], happy: [0, 2, 4, 5, 7, 9, 11] };
/** A loop of 16 bars: bass, soft chords, a melody that repeats itself with changes. */
export function makeMusic({ mood = 'calm', bpm = 90, seed = 1, bars = 8 } = {}) {
  const sc = SCALES[mood] ?? SCALES.calm, r = seeded(seed), beat = 60 / num(bpm, 50, 170, 90), len = Math.round(RATE * beat * 4 * num(bars, 4, 16, 8)), mix = new Float32Array(len), hz = (d, o) => 55 * 2 ** (o + (sc[((d % sc.length) + sc.length) % sc.length] + 12 * Math.floor(d / sc.length)) / 12);
  const note = (at, dur, f, v, soft) => { const a = Math.round(at * RATE), n = Math.round(dur * RATE); for (let i = 0; i < n; i++) { const t = i / RATE, e = Math.min(1, t / (soft ? 0.25 : 0.01)) * (soft ? Math.min(1, (dur - t) / 0.4) : Math.exp(-t * 3)); mix[(a + i) % len] += (Math.sin(2 * Math.PI * f * t) + 0.35 * Math.sin(4 * Math.PI * f * t) + 0.12 * Math.sin(6 * Math.PI * f * t)) * e * v; } };
  const roots = Array.from({ length: 4 }, (_, i) => (i ? Math.floor(r() * sc.length) : 0)), tune = Array.from({ length: 16 }, () => (r() < 0.3 ? null : Math.floor(r() * 8)));
  for (let b = 0; b < Math.round(len / RATE / beat / 4); b++) { const t = b * 4 * beat, k = roots[b % 4]; note(t, beat * 2, hz(k, 0), 0.22); note(t + beat * 2, beat * 2, hz(k, 0), 0.18); for (const d of [0, 2, 4]) note(t, beat * 4, hz(k + d, 2), 0.05, true); for (let s = 0; s < 8; s++) { let d = tune[(b % 2) * 8 + s]; if (d !== null && r() < 0.15) d += r() < 0.5 ? 1 : -1; if (d !== null) note(t + s * beat / 2, beat * 0.9, hz(k + d, 3), 0.08); } }
  let top = 0; for (const x of mix) top = Math.max(top, Math.abs(x)); const b = Buffer.alloc(len * 2); for (let i = 0; i < len; i++) b.writeInt16LE(mix[i] / (top || 1) * 0.8 * 32767 | 0, i * 2); return wav(b);
}

// ---- pictures made by code
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ n >>> 1 : n >>> 1; return n >>> 0; });
const crc = (b) => { let c = 0xFFFFFFFF; for (const x of b) c = CRC[(c ^ x) & 255] ^ c >>> 8; return (c ^ 0xFFFFFFFF) >>> 0; };
const chunk = (t, d) => { const h = Buffer.alloc(8), e = Buffer.alloc(4), td = Buffer.concat([Buffer.from(t), d]); h.writeUInt32BE(d.length); h.write(t, 4); e.writeUInt32BE(crc(td)); return Buffer.concat([h, d, e]); };
export function png(w, h, px) { const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2; const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) px.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3); return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]); }
/** A square texture whose edges meet: noise on a ring of cells, coloured between two or three colours. */
export function makeTexture({ kind = 'cloud', colors = ['#203040', '#8090a0'], scale = 6, seed = 1, size = 512 } = {}) {
  const r = seeded(seed), cs = colors.slice(0, 3).map(rgb), lay = [1, 2, 4, 8].map((k) => { const n = Math.max(2, Math.round(num(scale, 2, 16, 6))) * k; return { n, g: Float32Array.from({ length: n * n }, () => r()) }; }), ease = (t) => t * t * (3 - 2 * t);
  const at = ({ n, g }, u, v) => { const x = u * n, y = v * n, i = Math.floor(x), j = Math.floor(y), a = ease(x - i), b = ease(y - j), p = (q, w) => g[(w % n) * n + q % n]; return (p(i, j) * (1 - a) + p(i + 1, j) * a) * (1 - b) + (p(i, j + 1) * (1 - a) + p(i + 1, j + 1) * a) * b; }, px = Buffer.alloc(size * size * 3);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const u = x / size, v = y / size; let s = 0, w = 0.5; for (const l of lay) { s += at(l, u, v) * w; w /= 2; } s /= 0.9375; if (kind === 'rock') s = Math.abs(s * 2 - 1); if (kind === 'wood') s = (Math.sin((v * 8 + s * 1.5) * 2 * Math.PI) + 1) / 2; if (kind === 'metal') s = s * 0.3 + at(lay[3], 0, v) * 0.7; const q = Math.min(0.9999, Math.max(0, s)) * (cs.length - 1), k = Math.floor(q), f = q - k; for (let c = 0; c < 3; c++) px[(y * size + x) * 3 + c] = Math.round(cs[k][c] * (1 - f) + (cs[k + 1] ?? cs[k])[c] * f); }
  return png(size, size, px);
}
/** A PNG (8 bits, plain or with transparency, not interlaced) → { w, h, px (4 bytes each) } or null */
export function readPng(b) {
  if (b.length < 60 || b.readUInt32BE(0) !== 0x89504e47) return null; const w = b.readUInt32BE(16), h = b.readUInt32BE(20), n = { 0: 1, 2: 3, 4: 2, 6: 4 }[b[25]]; if (b[24] !== 8 || !n || b[28] || w * h > 2e7) return null;
  const parts = []; for (let at = 8; at + 12 <= b.length;) { const l = b.readUInt32BE(at), t = b.toString('latin1', at + 4, at + 8); if (t === 'IDAT') parts.push(b.subarray(at + 8, at + 8 + l)); at += 12 + l; if (t === 'IEND') break; } let raw; try { raw = zlib.inflateSync(Buffer.concat(parts), { maxOutputLength: 9e7 }); } catch { return null; }
  const row = w * n, px = Buffer.alloc(w * h * 4), cur = Buffer.alloc(row), up = Buffer.alloc(row); if (raw.length < (row + 1) * h) return null;
  for (let y = 0; y < h; y++) { const f = raw[y * (row + 1)], from = y * (row + 1) + 1; for (let i = 0; i < row; i++) { const a = i >= n ? cur[i - n] : 0, u = up[i], c = i >= n ? up[i - n] : 0, p = a + u - c, pa = Math.abs(p - a), pb = Math.abs(p - u), pc = Math.abs(p - c); cur[i] = raw[from + i] + (f === 1 ? a : f === 2 ? u : f === 3 ? (a + u) >> 1 : f === 4 ? (pa <= pb && pa <= pc ? a : pb <= pc ? u : c) : 0); } cur.copy(up); for (let x = 0; x < w; x++) { const i = x * n, o = (y * w + x) * 4; if (n < 3) { px[o] = px[o + 1] = px[o + 2] = cur[i]; px[o + 3] = n === 2 ? cur[i + 1] : 255; } else { px[o] = cur[i]; px[o + 1] = cur[i + 1]; px[o + 2] = cur[i + 2]; px[o + 3] = n === 4 ? cur[i + 3] : 255; } } }
  return { w, h, px };
}
/** The plain background taken away: everything that hangs together with the edge and has its colour. Soft at the rim. → a PNG with transparency, or null when there is no plain background. */
export function cutOut({ w, h, px }) {
  const rim = []; for (let x = 0; x < w; x += 2) rim.push(x, (h - 1) * w + x); for (let y = 0; y < h; y += 2) rim.push(y * w, y * w + w - 1); const mid = [0, 1, 2].map((c) => rim.map((i) => px[i * 4 + c]).sort((a, b) => a - b)[rim.length >> 1]), far = (i) => Math.hypot(px[i * 4] - mid[0], px[i * 4 + 1] - mid[1], px[i * 4 + 2] - mid[2]);
  if (rim.filter((i) => far(i) < 40).length < rim.length * 0.8) return null; const out = new Uint8Array(w * h), todo = rim.filter((i) => far(i) < 48); for (const i of todo) out[i] = 1;
  while (todo.length) { const i = todo.pop(), x = i % w; for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && !out[j] && far(j) < 48) { out[j] = 1; todo.push(j); } }
  return seeThrough({ w, h, px }, out, mid, far);
}
/** 1 Jan: the looser key for a green screen that came back as a gradient: any clear green joined to the edge, as long as it changes only gently from pixel to pixel. → a PNG or null */
export function keyGreen({ w, h, px }) {
  const green = (i) => px[i * 4 + 1] > 60 && px[i * 4 + 1] - Math.max(px[i * 4], px[i * 4 + 2]) > 30;
  const rim = []; for (let x = 0; x < w; x += 2) rim.push(x, (h - 1) * w + x); for (let y = 0; y < h; y += 2) rim.push(y * w, y * w + w - 1);
  const todo = rim.filter(green); if (todo.length < rim.length * 0.8) return null; const out = new Uint8Array(w * h); for (const i of todo) out[i] = 1;
  while (todo.length) { const i = todo.pop(), x = i % w; for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && !out[j] && green(j) && Math.hypot(px[j * 4] - px[i * 4], px[j * 4 + 1] - px[i * 4 + 1], px[j * 4 + 2] - px[i * 4 + 2]) < 28) { out[j] = 1; todo.push(j); } }
  return seeThrough({ w, h, px }, out, null, null);
}
/** The marked pixels made clear and the rim softened → a PNG, or null when too little or nearly everything would go. */
function seeThrough({ w, h, px }, out, mid, far) {
  let gone = 0; for (const v of out) gone += v; if (gone < w * h * 0.08 || gone > w * h * 0.97) return null; const px2 = Buffer.from(px);
  for (let i = 0; i < w * h; i++) { if (out[i]) { px2.fill(0, i * 4, i * 4 + 4); continue; } const x = i % w; if (!((x && out[i - 1]) || (x < w - 1 && out[i + 1]) || out[i - w] || out[i + w])) continue; if (!mid) { px2[i * 4 + 1] = Math.min(px2[i * 4 + 1], Math.max(px2[i * 4], px2[i * 4 + 2])); continue; } const a = Math.min(1, Math.max(0.15, (far(i) - 30) / 110)); for (let c = 0; c < 3; c++) px2[i * 4 + c] = Math.max(0, Math.min(255, (px[i * 4 + c] - mid[c] * (1 - a)) / a)); px2[i * 4 + 3] = Math.round(a * 255); }
  const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 6; const raw = Buffer.alloc((w * 4 + 1) * h); for (let y = 0; y < h; y++) px2.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4); return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const SVG_OK = /^(?:svg|g|path|circle|ellipse|rect|line|polyline|polygon|defs|linearGradient|radialGradient|stop|title|clipPath|mask)$/;
/** A drawing as text: only plain shapes stay. Throws when it is not one. */
export function cleanSvg(raw) {
  const s = /<svg[\s\S]*<\/svg>/i.exec(String(raw))?.[0]; if (!s) throw new Error('no drawing came back'); if (s.length > 60_000) throw new Error('too big');
  for (const [, n] of s.matchAll(/<\/?\s*([a-zA-Z][\w:-]*)/g)) if (!SVG_OK.test(n)) throw new Error(`<${n}> is not allowed in it`); if (/\bon\w+\s*=|javascript:|href\s*=|url\(\s*['"]?(?!#)|<!|<\?|style\s*=/i.test(s)) throw new Error('it has something in it besides shapes'); if (!/viewBox=/i.test(s)) throw new Error('it has no viewBox'); if (!/<(?:path|circle|rect|polygon|ellipse|line|polyline)\b/i.test(s)) throw new Error('it is empty');
  const open = []; for (const [, end, n, self] of s.matchAll(/<(\/?)([a-zA-Z]\w*)[^>]*?(\/?)>/g)) { if (end) { if (open.pop() !== n) throw new Error('its tags do not match'); } else if (!self) open.push(n); } if (open.length) throw new Error('its tags do not match'); return /xmlns=/.test(s) ? s : s.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
}
// ---- 3D
const FACE = { box: () => { const p = [], n = [], ix = []; for (const [a, u, v] of [[0, 1, 2], [1, 2, 0], [2, 0, 1]]) for (const s of [1, -1]) { const b = p.length / 3; for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const q = [0, 0, 0], m = [0, 0, 0]; q[a] = s * 0.5; q[u] = i * 0.5 * s; q[v] = j * 0.5; m[a] = s; p.push(...q); n.push(...m); } ix.push(b, b + 1, b + 2, b, b + 2, b + 3); } return { p, n, ix }; },
  sphere: () => { const p = [], n = [], ix = [], R = 12, S = 20; for (let i = 0; i <= R; i++) for (let j = 0; j <= S; j++) { const a = Math.PI * i / R, b = 2 * Math.PI * j / S, q = [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)]; p.push(...q.map((x) => x / 2)); n.push(...q); if (i < R && j < S) { const k = i * (S + 1) + j; ix.push(k, k + 1, k + S + 1, k + 1, k + S + 2, k + S + 1); } } return { p, n, ix }; },
  tube: (top = 0.5) => { const p = [], n = [], ix = [], S = 24; for (let j = 0; j <= S; j++) { const a = 2 * Math.PI * j / S, c = Math.cos(a), s = Math.sin(a), l = Math.hypot(1, 0.5 - top); p.push(c * top, 0.5, s * top, c * 0.5, -0.5, s * 0.5); n.push(c / l, (0.5 - top) / l, s / l, c / l, (0.5 - top) / l, s / l); if (j < S) { const k = j * 2; ix.push(k, k + 2, k + 1, k + 2, k + 3, k + 1); } } for (const [y, r] of [[0.5, top], [-0.5, 0.5]]) { if (!r) continue; const b = p.length / 3; p.push(0, y, 0); n.push(0, Math.sign(y), 0); for (let j = 0; j <= S; j++) { const a = 2 * Math.PI * j / S; p.push(Math.cos(a) * r, y, Math.sin(a) * r); n.push(0, Math.sign(y), 0); if (j < S) ix.push(...(y > 0 ? [b, b + j + 2, b + j + 1] : [b, b + j + 1, b + j + 2])); } } return { p, n, ix }; } };
const SHAPES = { box: FACE.box, sphere: FACE.sphere, cylinder: () => FACE.tube(0.5), cone: () => FACE.tube(0) };
/** Simple shapes put together → one GLB file (glTF 2.0) that Blender, Unity (with a glTF importer), Godot and the web open. */
export function makeModel({ name = 'model', parts = [] } = {}) {
  parts = parts.slice(0, 40).filter((p) => SHAPES[p?.shape]); if (!parts.length) throw new Error('no shapes in it'); const bin = [], j = { asset: { version: '2.0', generator: 'Jarvis' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: clip(name, 40), children: [] }], meshes: [], materials: [], accessors: [], bufferViews: [], buffers: [] }; let at = 0; const made = {}, mats = new Map();
  const put = (buf, target) => { bin.push(buf, Buffer.alloc((4 - buf.length % 4) % 4)); j.bufferViews.push({ buffer: 0, byteOffset: at, byteLength: buf.length, target }); at += buf.length + (4 - buf.length % 4) % 4; return j.bufferViews.length - 1; };
  const lin = (c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4), v3 = (v, d, lo, hi) => [0, 1, 2].map((i) => num(v?.[i], lo, hi, d));
  for (const p of parts) {
    const g = made[p.shape] ??= (() => { const { p: P, n, ix } = SHAPES[p.shape](), ax = [0, 1, 2].map((a) => P.filter((_, i) => i % 3 === a)), c = P.length / 3; j.accessors.push({ bufferView: put(Buffer.from(Float32Array.from(P).buffer), 34962), componentType: 5126, count: c, type: 'VEC3', min: ax.map((a) => Math.fround(Math.min(...a))), max: ax.map((a) => Math.fround(Math.max(...a))) }, { bufferView: put(Buffer.from(Float32Array.from(n).buffer), 34962), componentType: 5126, count: c, type: 'VEC3' }, { bufferView: put(Buffer.from(Uint16Array.from(ix).buffer), 34963), componentType: 5123, count: ix.length, type: 'SCALAR' }); return j.accessors.length - 3; })();
    const key = `${hex(p.color)}${p.metal ? 1 : 0}${p.glow ? 1 : 0}`; if (!mats.has(key)) { const c = rgb(p.color).map(lin); mats.set(key, j.materials.length); j.materials.push({ pbrMetallicRoughness: { baseColorFactor: [...c, 1], metallicFactor: p.metal ? 0.9 : 0, roughnessFactor: p.metal ? 0.35 : 0.8 }, ...(p.glow ? { emissiveFactor: c } : {}) }); }
    const [x, y, z] = v3(p.turn, 0, -360, 360).map((a) => a * Math.PI / 360), [cx, cy, cz, sx, sy, sz] = [Math.cos(x), Math.cos(y), Math.cos(z), Math.sin(x), Math.sin(y), Math.sin(z)]; j.meshes.push({ primitives: [{ attributes: { POSITION: g, NORMAL: g + 1 }, indices: g + 2, material: mats.get(key) }] }); j.nodes.push({ mesh: j.meshes.length - 1, translation: v3(p.at, 0, -50, 50), scale: v3(p.size, 1, 0.01, 50), rotation: [sx * cy * cz + cx * sy * sz, cx * sy * cz - sx * cy * sz, cx * cy * sz + sx * sy * cz, cx * cy * cz - sx * sy * sz] }); j.nodes[0].children.push(j.nodes.length - 1);
  }
  j.buffers.push({ byteLength: at }); let t = Buffer.from(JSON.stringify(j)); t = Buffer.concat([t, Buffer.alloc((4 - t.length % 4) % 4, 32)]); const b = Buffer.concat(bin), h = Buffer.alloc(20), h2 = Buffer.alloc(8); h.write('glTF'); h.writeUInt32LE(2, 4); h.writeUInt32LE(28 + t.length + b.length, 8); h.writeUInt32LE(t.length, 12); h.write('JSON', 16); h2.writeUInt32LE(b.length); h2.write('BIN\0', 4); return Buffer.concat([h, t, h2, b]);
}
/** Is the file really what its name says? → null or what is wrong */
export function checkFile(name, b) {
  const e = path.extname(name), s = (n) => b.toString('latin1', 0, n); if (b.length < 100) return 'empty'; if (e === '.png') return s(8) === '\x89PNG\r\n\x1a\n' ? null : 'not a PNG'; if (e === '.jpg') return b[0] === 0xff && b[1] === 0xd8 ? null : 'not a JPEG'; if (e === '.webp') return s(4) === 'RIFF' ? null : 'not a WebP';
  if (e === '.wav') { let top = 0; for (let i = 44; i + 1 < b.length; i += 20) top = Math.max(top, Math.abs(b.readInt16LE(i - i % 2))); return s(4) !== 'RIFF' ? 'not a WAV' : top < 300 ? 'silent' : null; } if (e === '.glb') return s(4) === 'glTF' && b.readUInt32LE(8) === b.length ? null : 'a broken model'; if (e === '.svg') { try { cleanSvg(b.toString()); return null; } catch (x) { return x.message; } } return null;
}
const PLAN = `You plan a set of original assets. Answer with JSON only: {"title":"…","style":"one line that every picture shares: medium, light, mood, colours","colors":["#rrggbb" ×4],"images":[{"name":"…","what":"…","shape":"1:1|16:9|9:16","cut":true for a single character, object or sticker that is laid over something else and so needs no background, false for a scene}],"icons":[{"name":"…","what":"…"}],"sounds":[{"name":"…","wave":"square|sine|saw|triangle","f":440,"g":880,"ms":200,"noise":0,"vibrato":0}],"music":[{"name":"…","mood":"calm|dark|epic|happy","bpm":90}],"textures":[{"name":"…","kind":"cloud|rock|wood|metal","colors":["#…","#…"],"scale":6}],"models":[{"name":"…","parts":[{"shape":"box|sphere|cylinder|cone","at":[x,y,z],"size":[x,y,z],"turn":[x,y,z in degrees],"color":"#…","metal":false,"glow":false}]}]}. Only the kinds the request needs; at most 5 images, 8 icons, 8 sounds, 1 music, 3 textures, 4 models with 4 to 20 parts each, y is up, about 1 unit big. Everything original: no brand, no known character, no real person, no artist's name.`;
/** d: { dir, ask(system, text), picture(prompt, shape) → { data, type, by } | { why }, open(file), tell, undo, now, log, changed } */
export function createAssets(d) {
  const now = d.now ?? Date.now; let cur = null, list = null; const indexFile = path.join(d.dir, 'sets.json');
  const all = async () => (list ??= JSON.parse(await fs.readFile(indexFile, 'utf8').catch(() => '[]'))), save = async () => { await fs.mkdir(d.dir, { recursive: true }); await fs.writeFile(indexFile, JSON.stringify(list, null, 1)); d.changed?.(); }, fname = (s) => clip(String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, ''), 40) || 'item';
  async function make(q) {
    if (cur) return `I am still making ${cur.title}.`; const x = cur = { title: clip(q, 60), done: 0, of: 1 }; d.changed?.();
    void (async () => { try {
      const raw = await d.ask(PLAN, q), p = JSON.parse(/\{[\s\S]*\}/.exec(raw)?.[0] ?? 'null'); if (!p) throw new Error('I could not make a plan for that'); const pick = (k, n) => (Array.isArray(p[k]) ? p[k] : []).slice(0, n), colors = (p.colors ?? []).map((c) => hex(c)).slice(0, 5), seed = randomBytes(3).readUIntBE(0, 3);
      const jobs = [...pick('images', LIMITS.image).map((i) => ['image', i]), ...pick('icons', LIMITS.icon).map((i) => ['icon', i]), ...pick('sounds', LIMITS.sound).map((i) => ['sound', i]), ...pick('music', LIMITS.music).map((i) => ['music', i]), ...pick('textures', LIMITS.texture).map((i) => ['texture', i]), ...pick('models', LIMITS.model).map((i) => ['model', i])]; if (!jobs.length) throw new Error('the plan was empty');
      const base = `${fname(p.title || q)}`, l = await all(); let id = base; for (let n = 2; l.some((s) => s.id === id); n++) id = `${base}-${n}`; const s = { id, title: clip(p.title || q, 80), ask: clip(q, 300), style: clip(p.style, 300), colors, seed, at: now(), items: [], missing: [] }, dir = path.join(d.dir, id); Object.assign(x, { title: s.title, of: jobs.length }); await fs.mkdir(dir, { recursive: true }); d.changed?.();
      for (const [n, [kind, i]] of jobs.entries()) { if (x.stop) break; try { const it = await one(kind, i, { style: s.style, colors, seed: seed + n }), sub = path.join(dir, `${kind}s`), file = path.join(sub, `${fname(i.name)}${it.ext}`), bad = checkFile(file, it.data); if (bad) throw new Error(bad); await fs.mkdir(sub, { recursive: true }); await fs.writeFile(file, it.data); s.items.push({ kind, name: clip(i.name, 60), file: path.relative(dir, file), bytes: it.data.length, by: it.by, rights: it.rights, ...(it.uncut ? { uncut: true } : {}), v: 1, made: i }); } catch (e) { s.missing.push({ kind, name: clip(i.name, 60), why: clip(e?.message ?? e, 100) }); } x.done = n + 1; d.changed?.(); }
      if (!s.items.length) throw new Error(`nothing could be made: ${s.missing[0]?.why}`); l.push(s); await gallery(s); await save(); await d.open(path.join(dir, 'Look.html')); d.tell({ title: 'Your assets are ready', body: `${s.title}: ${s.items.length} files${s.items.some((i) => i.uncut) ? `. Background not removed on ${s.items.filter((i) => i.uncut).map((i) => i.name).join(', ')}` : ''}${s.missing.length ? `, ${s.missing.length} did not work (${s.missing[0].why})` : ''}. They are in Roamies, Assets.` });
    } catch (e) { d.tell({ title: 'No assets this time', body: clip(e?.message ?? e, 160) }); } finally { cur = null; d.changed?.(); } })(); return 'I plan the set first, then make each piece and check it. I tell you when it is done.';
  }
  async function one(kind, i, { style, colors, seed }) {
    const mine = { by: 'Jarvis, by code', rights: 'Yours. Nobody else’s material is in it.' };
    if (kind === 'sound') return { ext: '.wav', data: makeSound({ ...i, seed }), ...mine }; if (kind === 'music') return { ext: '.wav', data: makeMusic({ ...i, seed }), ...mine }; if (kind === 'texture') return { ext: '.png', data: makeTexture({ ...i, colors: (i.colors?.length > 1 ? i.colors : colors).map((c) => hex(c)), seed }), ...mine }; if (kind === 'model') return { ext: '.glb', data: makeModel(i), ...mine };
    if (kind === 'icon') { let last; for (let t = 0; t < 2; t++) try { return { ext: '.svg', data: Buffer.from(cleanSvg(await d.ask('Draw one icon as SVG code and answer with the code only. viewBox="0 0 64 64", at most 12 plain shapes (path, circle, rect, polygon, ellipse, line, g), colours only as fill and stroke attributes, no text, no style, no script, no links. Original: no logo, no known character.', `${i.what ?? i.name}. Style: ${style}. Colours: ${colors.join(', ')}.${last ? ` The last try failed: ${last.message}.` : ''}`))), by: 'a text model, as code', rights: 'Yours to use. Check a logo with a trademark search before you sell with it.' }; } catch (e) { last = e; } throw last; }
    const cut = i.cut === true, shape = ['1:1', '16:9', '9:16'].includes(i.shape) ? i.shape : null, words = `${i.what ?? i.name}${cut ? ', the whole of it, alone in the middle, on a completely plain flat bright green background without any shadow or floor' : ''}. ${style}. Colours ${colors.join(', ')}. No text, no logo, no known character.`;
    const r = await d.picture(words, shape); if (!r?.data) throw new Error(r?.why === 'billing' || r?.why === 'busy' ? 'the free picture services have no room now' : 'no picture service answered');
    const rights = (x) => `Made by ${x.by}. Read its terms before you sell it.`, asIs = { ext: /png/.test(r.type) ? '.png' : /webp/.test(r.type) ? '.webp' : '.jpg', data: Buffer.from(r.data, 'base64'), by: r.by, rights: rights(r) };
    if (!cut) return asIs;
    // 1 Jan: a gradient green gets the looser key, then one new picture; if the background is still there it says so.
    if (d.toPng) for (let t = 0, x = r; t < 2; t++) {
      if (t) x = await d.picture(words, shape).catch(() => null); if (!x?.data) break;
      const p = /png/.test(x.type) ? Buffer.from(x.data, 'base64') : await d.toPng(Buffer.from(x.data, 'base64'), /webp/.test(x.type) ? '.webp' : '.jpg').catch(() => null), q = p && readPng(p), c = q && (cutOut(q) || keyGreen(q));
      if (c) return { ext: '.png', data: c, by: `${x.by}, background taken away by Jarvis`, rights: rights(x) };
    }
    return { ...asIs, by: `${r.by}, background not removed`, uncut: true };
  }
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  async function gallery(s) {
    const dir = path.join(d.dir, s.id), MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.wav': 'audio/wav' }, cards = []; for (const i of s.items) { const e = path.extname(i.file), b = MIME[e] ? await fs.readFile(path.join(dir, i.file)) : null, u = b && b.length < 6e6 ? `data:${MIME[e]};base64,${b.toString('base64')}` : null; cards.push(`<li>${u && e === '.wav' ? `<audio controls src="${u}"></audio>` : u ? `<img alt="" src="${u}">` : '<p class="m">3D model: open it in Blender, Godot or Unity</p>'}<b>${esc(i.name)}</b><span>${esc(i.file)} · ${Math.ceil(i.bytes / 1024)} KB</span><span>${esc(i.by)}</span></li>`); }
    await fs.writeFile(path.join(dir, 'Look.html'), sealPage(`<title>${esc(s.title)}</title><style>body{font:16px/24px -apple-system,sans-serif;margin:0;padding:40px;background:#0c1016;color:#e8edf4}h1{font-size:32px;line-height:40px;margin:0 0 8px}ul{list-style:none;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:24px}img{width:100%;aspect-ratio:1;object-fit:contain;background:#fff1;border-radius:8px}audio{width:100%}b,span{display:block}span{color:#93a0b2;font-size:13px;line-height:20px}i{display:inline-block;width:32px;height:32px;border-radius:8px;margin-right:8px}</style><h1>${esc(s.title)}</h1><p>${esc(s.style)}</p><p>${s.colors.map((c) => `<i style="background:${c}"></i>`).join('')}</p><ul>${cards.join('')}</ul>${s.missing.length ? `<p>Did not work: ${esc(s.missing.map((m) => `${m.name} (${m.why})`).join(', '))}</p>` : ''}`)); await fs.writeFile(path.join(dir, 'set.json'), JSON.stringify(s, null, 1));
  }
  const find = async (q) => { const l = await all(), w = tidy(q ?? '').toLowerCase(); return w ? l.findLast((s) => s.title.toLowerCase().includes(w) || s.ask.toLowerCase().includes(w)) ?? null : l.at(-1) ?? null; };
  /** Into a game or web project: a new folder in it, nothing of his is replaced. */
  async function copyTo(s, project) { const unity = await fs.stat(path.join(project, 'ProjectSettings')).then(() => true, () => false), to = path.join(project, unity ? 'Assets' : 'assets', s.id); if (await fs.stat(to).then(() => true, () => false)) return `It already has a folder ${s.id}.`; await fs.mkdir(path.dirname(to), { recursive: true }); await fs.cp(path.join(d.dir, s.id), to, { recursive: true }); d.undo?.push(`copied ${s.title} into ${path.basename(project)}`, async () => { await d.trash(to); return 'The copy is in the Trash.'; }); return `${s.title} is in ${path.basename(project)}, in ${unity ? 'Assets' : 'assets'}/${s.id}.${unity && s.items.some((i) => i.kind === 'model') ? ' For the 3D models Unity needs its free package glTFast.' : ''}`; }
  return { make, find, copyTo, list: () => list ?? [], load: all, view: () => cur && { ...cur }, stop: () => { if (cur) cur.stop = true; return cur ? 'I stop after this piece.' : 'I am not making any.'; }, open: async (s) => { await d.open(path.join(d.dir, s.id, 'Look.html')); return `${s.title} is open.`; }, search: async (q) => (await all()).flatMap((s) => s.items.filter((i) => `${i.name} ${i.kind} ${s.title}`.toLowerCase().includes(q.toLowerCase())).map((i) => ({ set: s, ...i }))) };
}
export function parseAssets(said) {
  const t = tidy(said).replace(/[’]/g, "'"); let m;
  if ((m = /^(?:make|create|build|generate|design)(?: me)? (?:a |an |some |the )?(?:complete |full |whole |small |original )*(?:(?:set|pack|collection) of (?:original )?)?(?:game |app |original )?(?:assets?(?: (?:set|pack|collection))?|asset pack|sound effects|icon set|icons)(?: (?:for|of|about) )(.{3,600})$/i.exec(t))) return { do: 'make', q: /sound|icon/i.test(t) ? t : m[1] };
  if (/^(?:show|open|list)(?: me)? my assets$|^my assets$/i.test(t)) return { do: 'list' }; if ((m = /^find (?:my )?(.{2,40}) (?:asset|sound|icon|texture|model)s?(?: in my assets)?$/i.exec(t)) && /asset/i.test(t)) return { do: 'find', q: m[1] }; if ((m = /^(?:copy|put) (?:my |the |those |these )?(?:(.{2,50}) )?assets (?:in|into|to) (?:my |the )?(?:project )?(.{2,40}?)(?: project)?$/i.exec(t))) return { do: 'copy', q: m[1], to: m[2] }; return null;
}
