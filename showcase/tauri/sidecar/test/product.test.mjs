// The product builder: what counts, the two questions, the helper pipeline, page checks, private links and the 7-day public share.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createProducts, known, parseProduct } from '../productbuilder.mjs';
import { checkPages } from '../productpages.mjs';

test('his words', () => {
  assert.equal(parseProduct('design me an app for tracking chores').kind, 'new');
  assert.equal(parseProduct('Jarvis, make a landing page for my business idea').kind, 'new');
  assert.equal(parseProduct('change the landing page: a bigger headline').kind, 'edit');
  assert.equal(parseProduct('share it with my friends').kind, 'share');
  for (const t of ['make an app icon', 'open the app store', 'tonight, build me an app for dogs', 'share my screen', 'change the app volume', 'design a logo']) assert.equal(parseProduct(t), null, t);
  const k = known('for students that reminds them of homework'); assert.ok(k.who && k.does);
  assert.equal(known('for my business idea').desc, '');
});

const good = { 'index.html': '<a href="app.html">app</a><form method="post" action="signup"><input name="email"></form>', 'app.html': '<a href="screen-2.html">next</a>', 'screen-2.html': '<a href="screen-3.html">n</a>', 'screen-3.html': '<script>var a = 1;</script>', 'idea.md': '# Idea' };
const write = async (dir, files) => { await fs.mkdir(dir, { recursive: true }); for (const [n, c] of Object.entries(files)) await fs.writeFile(path.join(dir, n), c); };

test('page checks', async () => {
  const d = await fs.mkdtemp(path.join(os.tmpdir(), 'pc-')); await write(d, good); assert.deepEqual(await checkPages(d), []);
  await write(d, { 'app.html': '<a href="nope.html">x</a><img src="https://x.com/a.png"><script>var = ;</script> lorem ipsum' });
  const bad = (await checkPages(d)).join(' '); assert.match(bad, /nope\.html/); assert.match(bad, /offline/); assert.match(bad, /JavaScript error/); assert.match(bad, /lorem/);
});

const get = (url, opts = {}) => new Promise((res, rej) => { const r = http.request(url, { method: opts.method ?? 'GET' }, (x) => { let b = ''; x.on('data', (d) => { b += d; }); x.on('end', () => res({ status: x.statusCode, body: b, head: x.headers })); }); r.on('error', rej); r.end(opts.body); });
const settle = async (pb) => { for (let i = 0; i < 8; i++) { await new Promise((r) => setTimeout(r, 20)); await pb.tick(); } };

test('two questions, writer, builder, reviewer, one fix; sign-ups; share asks first and ends after 7 days', async () => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'pb-')); let t = Date.now(), v = {}, n = 0, yes = false, opened = null;
  const agents = {}, started = [], told = [], ts = [];
  const pb = createProducts({ load: () => structuredClone(v), save: async (x) => { v = x; }, home, now: () => t, sharePort: 0, open: (u) => { opened = u; }, tell: (x) => told.push(x), confirm: async () => yes, phoneUrl: () => 'https://mac.ts.net/',
    hostName: async () => 'mac.ts.net', tailscale: async (a) => { ts.push(a.join(' ')); return { ok: true, out: '{}', all: '' }; }, agent: (id) => agents[id] ?? null,
    start: async ({ subagent }) => { const id = `a${++n}`, dir = path.join(home, id); started.push(subagent); await write(path.join(dir, 'files'), subagent === 'writer' ? { 'idea.md': '# Idea' } : subagent === 'builder' ? good : {}); agents[id] = { state: 'done', dir, report: 'index.html: the headline is vague' }; return id; } });
  assert.match(pb.handle('design me an app'), /who is it for/); assert.match(pb.handle('students'), /main thing/); assert.match(await pb.handle('reminds them of homework'), /On it/);
  await settle(pb);
  assert.deepEqual(started, ['writer', 'builder', 'reviewer', 'builder']); const p = v.projects[0]; assert.equal(p.stage, 'done');
  assert.match(told.at(-1).link.href, /^https:\/\/mac\.ts\.net\/products\//);
  const page = await get(opened); assert.equal(page.status, 200); assert.match(page.head['content-security-policy'], /sandbox/);
  assert.equal((await get(opened.replace('index.html', 'idea.md'))).status, 404, 'the notes are never served');
  await get(opened.replace('index.html', 'signup'), { method: 'POST', body: 'email=a%40b.co' });
  assert.match(await fs.readFile(path.join(home, 'Developer/Products', p.slug, 'signups.txt'), 'utf8'), /a@b\.co/);
  assert.match(await pb.handle('share it with my friends'), /Nothing was published/); assert.ok(!ts.some((x) => x.startsWith('funnel')));
  yes = true; assert.match(await pb.handle('share it with my friends'), /public for 7 days at https:\/\/mac\.ts\.net:10000/); assert.ok(ts.some((x) => x.startsWith('funnel --bg --https=10000')));
  t += 8 * 864e5; await pb.tick(); assert.equal(v.share, null); assert.equal(ts.at(-1), 'funnel --https=10000 off');
  pb.close();
});

test('the phone server: product links need a paired phone first, night reports too', async () => {
  const { createMobile } = await import('../mobile.mjs'); const { serveReport } = await import('../nightreport.mjs');
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'pm-')); await write(path.join(home, 'Developer/Products/demo'), good); await fs.writeFile(path.join(home, 'r.md'), 'REPORT');
  const pb = createProducts({ load: () => ({ projects: [{ slug: 'demo', title: 'demo', stage: 'done' }] }), save: async () => {}, home });
  const m = createMobile({ getConfig: () => ({ mobileHost: 'mac.ts.net' }), setConfig() {}, channel: () => ({ poll: async () => ({ idle: true }) }), hear: async () => '', pages: {}, port: 0, tailscale: {}, products: { serve: async (q, r, p, ok) => (await serveReport(q, r, p, ok, [{ report: path.join(home, 'r.md') }])) || pb.serve(q, r, p, ok) } });
  await m.listen(); const u = `http://127.0.0.1:${m.port}`, away = { 'x-forwarded-for': '100.1.1.1', 'x-forwarded-host': 'mac.ts.net', 'tailscale-user-login': 'x@y.z' };
  const ask = (p, headers) => new Promise((res) => http.get(u + p, { headers }, (x) => { let b = ''; x.on('data', (d) => { b += d; }); x.on('end', () => res({ status: x.statusCode, body: b, to: x.headers.location })); }));
  assert.equal((await ask('/products/demo', away)).status, 401); assert.equal((await ask('/report/0', away)).status, 404);
  const open = await ask('/products/demo'); assert.equal(open.status, 302); assert.equal((await ask(open.to, away)).status, 200);
  assert.equal((await ask(open.to, { host: 'evil.example' })).status, 403); assert.equal((await ask('/report/0')).body, 'REPORT');
  await m.stop().catch(() => {}); pb.close();
});
