import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createClipsIn, safeName } from '../clipsin.mjs';
import { createVideoEditor, parseVideo } from '../videoeditor.mjs';
import { offered } from '../moretabs.mjs';

test('a clip from the iPhone in pieces: goes on where it stopped, never over another file, only media', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'clips-')), got = []; let free = 1e12; const c = createClipsIn({ dir, free: async () => free, done: async (p) => got.push(p) }), id = 'abcdefgh1', m = (at, o = {}) => ({ id, name: 'beach.MOV', size: 10, at, ...o });
  assert.equal(safeName('../../.ssh/id_rsa.mp4'), 'id_rsa.mp4'); assert.equal(safeName('..\\x/.hidden.mov'), 'hidden.mov'); assert.equal(safeName('טיול לים.mov'), 'טיול לים.mov');
  assert.deepEqual(await c.take(m(0), Buffer.from('01234')), { ok: true, at: 5 }); const lost = await c.take(m(0), Buffer.from('01234')); assert.deepEqual([lost.status, lost.at], [409, 5]); const again = createClipsIn({ dir, free: async () => free, done: async (p) => got.push(p) }); assert.equal((await again.take(m(0), Buffer.from('0'))).at, 5, 'also after a restart'); assert.equal((await again.take(m(5), Buffer.from('56789'))).done, 'beach.mov'); assert.equal(await fs.readFile(got[0], 'utf8'), '0123456789');
  assert.equal((await c.take(m(0, { id: 'abcdefgh2' }), Buffer.from('9876543210'))).done, 'beach 2.mov'); assert.equal(await fs.readFile(got[0], 'utf8'), '0123456789'); for (const [o, b, s] of [[{ name: 'x.sh' }, 'x', 415], [{ id: '../../x' }, 'x', 400], [{ size: 5e9 }, 'x', 413], [{ size: 1 }, 'xx', 400], [{ size: NaN }, 'x', 400]]) assert.equal((await c.take(m(0, { id: 'zzzzzzzz9', ...o }), Buffer.from(b))).status, s); free = 1e9; assert.equal((await c.take(m(0, { id: 'yyyyyyyy9' }), Buffer.from('x'))).status, 507);
  await fs.writeFile(path.join(dir, '.oldoldold.part'), 'x'); await c.tidy(Date.now() + 3 * 864e5); assert.ok(!(await fs.readdir(dir)).some((f) => f.endsWith('.part')));
});
test('his clips: added, taken off, a kind and a shape, and the edit is made of them', async () => {
  assert.equal(parseVideo('add clips').kind, 'clips'); assert.equal(parseVideo('upload my videos').do, 'pick'); assert.equal(parseVideo('add my song').kind, 'song'); assert.equal(parseVideo('clear my clips').do, 'clear'); for (const t of ['add a video call', 'add music to my playlist', 'choose a sound']) if (t !== 'choose a sound') assert.equal(parseVideo(t), null, t);
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'tray-')), f = (n) => path.join(dir, n); for (const n of ['a.mov', 'b.mov', 'c.jpg', 's.mp3', 'x.txt']) await fs.writeFile(f(n), 'x'); let st = null, choose = [f('a.mov'), f('b.mov'), f('x.txt')], now = Date.now(); const v = createVideoEditor({ dir: f('out'), now: () => now, load: () => st, save: async (o) => { st = structuredClone(o); }, checkRead: () => ({ level: 'safe' }), choose: async () => choose, picked: async () => [], find: async () => [], open() {}, tell() {} });
  assert.match(await v.said('add clips'), /You have 2 clips/); choose = [f('s.mp3')]; assert.match(await v.button('song'), /and the song s\. Press Make/); await v.add([f('c.jpg'), f('a.mov')]); assert.equal(v.tray().clips.length, 3); await v.button('off:0'); assert.deepEqual(v.tray().clips.map((p) => path.basename(p)), ['b.mov', 'c.jpg']); await v.button('style:doom'); await v.button('style:rm'); await v.button('shape'); assert.deepEqual([v.tray().style, v.tray().shape], ['doom', 'wide']);
  const c = v.cards()[0], o = offered([c]); for (const k of ['video:make', 'video:add', 'video:song', 'video:clear', 'video:off:1', 'video:style:talk']) assert.ok(o.has(k), k); assert.equal(v.said('add clips', { phone: true }) instanceof Promise, true); choose = []; assert.match(await v.said('add clips'), /added nothing/); st.tray.used = now; now += 13 * 36e5; await v.add([f('a.mov')]); assert.deepEqual(v.tray().clips.length, 1, 'a new set the next day'); await v.button('clear'); assert.equal(v.tray().clips.length, 0); assert.match(await v.button('make'), /Add your clips first/); assert.ok(await fs.readFile(f('a.mov')));
});
