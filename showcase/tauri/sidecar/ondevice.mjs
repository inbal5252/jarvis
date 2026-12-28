// A fixed, bundled program. No shell or remote fallback. All prompts and frames travel over pipes.
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

const binary = fileURLToPath(new URL('./jarvis-local', import.meta.url));
export function onDevice(mode, value, signal, executable = binary) {
  signal?.throwIfAborted();
  const payload = (/^(hearLocal|camera|screen|translate-[a-z]{2})$/.test(mode)) ? {mode, image:value} : {mode, prompt:value};
  return new Promise((resolve, reject) => {
    const p = execFile(executable, [], { signal, timeout: payload.image ? 12000 : 100000, maxBuffer: 128 * 1024 }, (error, data) => {
      if (signal?.aborted) return reject(signal.reason);
      let r;
      try { if (!error) r = JSON.parse(data); } catch { /* no partial results */ }
      if (!r || r.error) return reject(new Error(r?.error === 'language' ? 'That language pair is unavailable on this Mac. No downloads were requested.' : r?.error === 'declined' ? 'The on-device model could not complete this request. Try a shorter or different description.' : 'Local processing is unavailable. Check that Apple Intelligence is available on this Mac.'));
      resolve(r);
    });
    p.stdin.on('error', () => {});
    p.stdin.end(JSON.stringify(payload));
  });
}

// A new local file on every save, never an overwrite. No titles or model output in paths.
export async function saveOutput(d, area, name, contents, signal) {
  signal?.throwIfAborted();
  const dir = path.join(d.dir, area), file = path.join(dir, name);
  if (path.basename(name) !== name || d.checkWrite(file).level !== 'safe') throw new Error('Protected output folder.');
  await fs.mkdir(dir, {recursive:true});
  if ((await fs.lstat(dir)).isSymbolicLink() || d.checkWrite(file).level !== 'safe') throw new Error('Protected output folder.');
  signal?.throwIfAborted();
  await fs.writeFile(file, contents, {flag:'wx',mode:0o600,signal});
  return file;
}
export const suffix = () => randomUUID().slice(0,8);
export function openOutput(d, area, file) {
  if (!file || path.dirname(file) !== path.join(d.dir, area) || !/\.(md|html)$/.test(file) || d.checkRead(file).level !== 'safe') return 'I can’t open that file.';
  d.open(file);
  return 'Opening it on your Mac.';
}
