// The sound of a phone call: Opus (libopus, BSD licence) as plain JavaScript from the opusscript package (MIT), so nothing has to be compiled or loaded beside the app.
import make from 'opusscript/build/opusscript_native_nasm.js';

const FRAME = 960; // 20 ms at 48 kHz
let lib = null;
/** encode(Int16Array(960)) → Buffer; decode(Buffer) → Int16Array at 48 kHz, one channel */
export function createOpus({ bitrate = 40_000 } = {}) {
  lib ??= make(); const m = lib, h = new m.OpusScriptHandler(48000, 1, 2049), inP = m._malloc(5760 * 4), outP = m._malloc(4000), dIn = m._malloc(4000), dOut = m._malloc(5760 * 4);
  h._encoder_ctl(4002, bitrate);
  return {
    encode(pcm) { m.HEAPU16.set(new Uint8Array(pcm.buffer, pcm.byteOffset, FRAME * 2), inP >> 1); // this build takes and gives every byte in a slot of two
      const n = h._encode(inP, FRAME * 2, outP, FRAME); if (n < 0) throw new Error(`opus ${n}`); return Buffer.from(m.HEAPU8.subarray(outP, outP + n)); },
    decode(b) { if (!b.length || b.length > 4000) return new Int16Array(0); m.HEAPU8.set(b, dIn); const n = h._decode(dIn, b.length, dOut); if (n < 0) return new Int16Array(0); return new Int16Array(Uint8Array.from(m.HEAPU16.subarray(dOut >> 1, (dOut >> 1) + n * 2)).buffer); },
    close() { try { m.OpusScriptHandler.destroy_handler(h); } catch { /* gone */ } for (const p of [inP, outP, dIn, dOut]) m._free(p); },
  };
}
export const OPUS_FRAME = FRAME;
