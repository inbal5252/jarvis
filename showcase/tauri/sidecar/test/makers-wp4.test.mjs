// 1 Jan: builder routes, model follow-ups and the green-screen cut.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createBuilder, parseBuild } from '../builder.mjs';
import { createModelMaker } from '../modelmaker.mjs';
import { createAssets, cutOut, keyGreen, png, readPng } from '../assetshop.mjs';
const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wp4-'));
try {
  for (const t of ['build me a multi-page website', 'make a website with images about cats', 'build me a full website for my bakery']) assert.equal(parseBuild(t).big, true, t);
  assert.equal(parseBuild('build a landing page for bikes').big, undefined);
  assert.equal(parseBuild('add images').op, 'change');
  assert.equal(parseBuild('add a contact form to my website').op, 'change');
  assert.equal(parseBuild('add milk to my shopping list'), null);
  assert.deepEqual(parseBuild('open last presentation'), { op: 'open', kind: 'presentation' });
  assert.deepEqual(parseBuild('open the presentation that you said you made'), { op: 'open', kind: 'presentation' });

  const site = path.join(dir, 'w.html'); await fs.writeFile(site, 'x');
  let state = { last: { kind: 'website', title: 'Cats', file: site, ref: 'a', sections: [] } }; state.history = [state.last];
  const jobs = [], d = { may: () => true, load: () => state, dir, apps: { load: async () => [] }, bigJob: (w) => { jobs.push(w); return 'ok'; } };
  const b = createBuilder(d);
  assert.match(await b.run(parseBuild('open last presentation')), /no presentation/);
  await b.run(parseBuild('build me a multi-page website')); await b.run(parseBuild('add images'));
  assert.equal(jobs.length, 2); assert.ok(jobs[1].includes(site));
  assert.match(await createBuilder({ ...d, bigJob: undefined }).run(parseBuild('add images')), /nothing changed/);
  await fs.rm(site);
  assert.match(await b.run(parseBuild('open last website')), /nothing to open/);

  let told, opened, asked = 0; const next = () => new Promise((r) => { told = r; });
  const m = createModelMaker({ dir, local: async () => { asked++; return { parts: [] }; }, checkWrite: () => ({ level: 'safe' }), open: (f) => { opened = f; }, tell: (x) => told(x) });
  let p = next(); m.said('make a 3D model of Saturn'); await p;
  await new Promise((r) => setImmediate(r));
  p = next(); assert.ok(m.said('add details and a rocket ship flying to it'));
  const done = await p; assert.match(done.title, /ready/); assert.match(done.body, /Saturn with rocket ship/); assert.match(done.body, /could not make details/);
  assert.equal(asked, 0); assert.match(opened, /Saturn with rocket ship .*\.usdz$/);
  await new Promise((r) => setImmediate(r));
  assert.equal(m.said('add images'), null);
  const before = opened; p = next(); m.said('add a zorb'); assert.match((await p).body, /as it was/); assert.equal(opened, before);

  // a gradient green screen with a red disc on it
  const w = 120, h = 90, px = Buffer.alloc(w * h * 3);
  for (let i = 0; i < w * h; i++) { const x = i % w, y = i / w | 0; px.set(Math.hypot(x - 60, y - 45) < 25 ? [200, 50, 40] : [10 + x, 100 + y + x / 2, 20], i * 3); }
  const grad = readPng(png(w, h, px)); assert.equal(cutOut(grad), null);
  const cut = readPng(keyGreen(grad)); assert.equal(cut.px[3], 0); assert.equal(cut.px[(45 * w + 60) * 4 + 3], 255);

  const run = async (pictures) => {
    let n = 0; const q = next(), out = path.join(dir, 'A' + Math.random().toString(36).slice(2));
    const a = createAssets({ dir: out, ask: async () => JSON.stringify({ title: 'Space', images: [{ name: 'rocket', what: 'a rocket', cut: true }] }), picture: async () => ({ data: pictures[Math.min(n++, pictures.length - 1)].toString('base64'), type: 'image/png', by: 'Test' }), toPng: async (x) => x, open: async () => {}, tell: (x) => told(x) });
    await a.make('space'); const t = await q; return { t, n, item: (await a.load())[0].items[0] };
  };
  const flat = png(w, h, Buffer.alloc(w * h * 3, 128));
  const good = await run([png(w, h, px)]); assert.equal(good.n, 1); assert.match(good.item.by, /taken away/);
  const again = await run([flat, png(w, h, px)]); assert.equal(again.n, 2); assert.match(again.item.by, /taken away/);
  const bad = await run([flat]); assert.equal(bad.n, 2); assert.match(bad.item.by, /background not removed/); assert.match(bad.t.body, /Background not removed on rocket/);
  console.log('makers wp4 ok');
} finally { await fs.rm(dir, { recursive: true, force: true }); }
