// Is somebody speaking? Silero VAD 16 kHz (github.com/snakers4/silero-vad, MIT licence, © 2020-present Silero Team), the original weights, worked out here in
// plain JavaScript: the same few lines run in the phone app and in this sidecar, with nothing to install. A loudness limit can't tell a voice from a car or a fan.
// test/silero.test.mjs holds the original's own answers.
import { WEIGHTS } from './sileroweights.mjs';

/** Self-contained: the phone app gets this very function as text. buf: the weights as 16-bit floats (ArrayBuffer). → { step(512 samples at 16 kHz) → 0..1, reset() } */
export function createSilero(buf) {
  var half = new Uint16Array(buf), at = 0;
  var take = function (n) { // 16-bit floats → 32-bit
    var out = new Float32Array(n); for (var i = 0; i < n; i++) { var h = half[at++], e = h >> 10 & 31, m = h & 1023, s = h & 0x8000 ? -1 : 1; out[i] = e === 0 ? s * m * 5.960464477539063e-8 : s * (1 + m / 1024) * Math.pow(2, e - 15); } return out;
  };
  var c1 = [take(128 * 129 * 3), take(128)], c2 = [take(64 * 128 * 3), take(64)], c3 = [take(64 * 64 * 3), take(64)], c4 = [take(128 * 64 * 3), take(128)], last = [take(128), take(1)], hh = [take(512 * 128), take(512)], ih = [take(512 * 128), take(512)], basis = take(258 * 256);
  var h = new Float32Array(128), c = new Float32Array(128), past = new Float32Array(64), x = new Float32Array(640), g = new Float32Array(512);
  // 3 wide, one zero at each end, then nothing below zero. a: [channel][time]
  var conv = function (a, inCh, len, w, outCh, stride) {
    var n = Math.floor((len - 1) / stride) + 1, out = new Float32Array(outCh * n);
    for (var o = 0; o < outCh; o++) for (var t = 0; t < n; t++) { var sum = w[1][o], p = o * inCh * 3; for (var k = 0; k < 3; k++) { var q = t * stride + k - 1; if (q < 0 || q >= len) continue; for (var i = 0; i < inCh; i++) sum += w[0][p + i * 3 + k] * a[i * len + q]; } out[o * n + t] = sum > 0 ? sum : 0; }
    return out;
  };
  var sig = function (v) { return 1 / (1 + Math.exp(-v)); };
  return {
    reset: function () { h.fill(0); c.fill(0); past.fill(0); },
    step: function (s) {
      var i, j, t; x.set(past, 0); x.set(s, 64); for (i = 0; i < 64; i++) x[576 + i] = x[574 - i]; past.set(s.subarray(448, 512));
      var mag = new Float32Array(129 * 4); for (t = 0; t < 4; t++) for (i = 0; i < 129; i++) { var re = 0, im = 0, b = i * 256, d = (i + 129) * 256, o = t * 128; for (j = 0; j < 256; j++) { var v = x[o + j]; re += basis[b + j] * v; im += basis[d + j] * v; } mag[i * 4 + t] = Math.sqrt(re * re + im * im); }
      var a = conv(conv(conv(conv(mag, 129, 4, c1, 128, 1), 128, 4, c2, 64, 2), 64, 2, c3, 64, 2), 64, 1, c4, 128, 1);
      for (i = 0; i < 512; i++) { var y = hh[1][i] + ih[1][i], r = i * 128; for (j = 0; j < 128; j++) y += hh[0][r + j] * h[j] + ih[0][r + j] * a[j]; g[i] = y; }
      var z = last[1][0]; for (i = 0; i < 128; i++) { c[i] = sig(g[128 + i]) * c[i] + sig(g[i]) * Math.tanh(g[256 + i]); h[i] = sig(g[384 + i]) * Math.tanh(c[i]); if (h[i] > 0) z += last[0][i] * h[i]; }
      return sig(z);
    },
  };
}
export const WEIGHT_BYTES = Buffer.from(WEIGHTS, 'base64');
export const weightBuffer = () => WEIGHT_BYTES.buffer.slice(WEIGHT_BYTES.byteOffset, WEIGHT_BYTES.byteOffset + WEIGHT_BYTES.byteLength);
