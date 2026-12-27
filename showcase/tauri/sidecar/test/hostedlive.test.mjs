// NVIDIA for the subagents (hosted.mjs, local.mjs, agents.mjs) and the live view of the screen (livescreen.mjs).
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { test } from 'node:test';
import { NVIDIA_CREW, isHosted, isNvidia, nvidiaModel, pickNvidiaCrew, tryModel } from '../hosted.mjs';
import { KIND, createLiveScreen, createReader, pack } from '../livescreen.mjs';
import { localModels, toolModels } from '../local.mjs';
import { SUBAGENTS } from '../subagents.mjs';

const URL_ = 'https://integrate.api.nvidia.com/v1';
test('a service on the internet is told from a server at home', () => {
  assert.ok(isHosted(URL_)); assert.ok(isNvidia(URL_)); assert.ok(!isNvidia('https://nvidia.com.evil.io/v1'));
  for (const u of ['http://127.0.0.1:1234/v1', 'http://192.168.1.40:8000/v1', 'https://10.0.0.2/v1', 'https://box.local/v1', 'https://mac.tail1.ts.net/v1', 'http://example.com/v1', 'nonsense']) assert.ok(!isHosted(u), u);
});
test('NVIDIA models get a real window and answer length, eyes where they have them, and no guards or embedders', () => {
  const m = (rawId) => ({ rawId, endpointId: 'nvidia', contextWindow: 4096, contextWindowKnown: false, supportsTools: true, supportsImages: false, supportsThinking: false });
  const probe = { reachable: true, endpoint: { id: 'nvidia', label: 'NVIDIA', baseUrl: URL_, custom: true, kind: 'custom' }, models: ['nvidia/nemotron-3-ultra-550b-a55b', 'nvidia/nemotron-3.5-super-vl-120b-a12b', 'nvidia/llama-3.1-nemotron-safety-guard-8b-v3', 'nvidia/nv-embedqa-mistral-7b-v2', 'some/other'].map(m) };
  const got = toolModels([probe]); assert.deepEqual(got.map((x) => x.id.split('/').at(-1)), ['nemotron-3-ultra-550b-a55b', 'nemotron-3.5-super-vl-120b-a12b', 'other']);
  assert.equal(got[0].contextWindow, 131072); assert.equal(got[0].maxOutputTokens, 16384); assert.equal(got[2].contextWindow, 32768);
  assert.deepEqual(localModels([probe]).map((x) => x.id.split('/').at(-1)), ['nemotron-3.5-super-vl-120b-a12b']);
  const home = { ...probe, endpoint: { ...probe.endpoint, baseUrl: 'http://192.168.1.4/v1' } }; assert.equal(toolModels([home])[0].contextWindow, 32768, 'the same name on his own server keeps the careful limits');
  assert.equal(nvidiaModel('nvidia/nemotron-3.5-embed-8b').chat, false);
});
test('every specialist gets its best NVIDIA model that works; each model is asked once; one with none keeps its own', async () => {
  assert.deepEqual(Object.keys(NVIDIA_CREW).sort(), SUBAGENTS.map((s) => s.id).sort()); assert.notEqual(NVIDIA_CREW.builder[0], NVIDIA_CREW.reviewer[0]);
  const all = [...new Set(Object.values(NVIDIA_CREW).flat())], asked = [], r = await pickNvidiaCrew({ available: all, check: async (m) => { asked.push(m); return { ok: !/ultra/.test(m), ms: 1, why: '' }; } });
  assert.match(r.crew.builder, /super-vl/); assert.match(r.crew.scout, /lightning/); assert.equal(asked.length, new Set(asked).size);
  assert.deepEqual((await pickNvidiaCrew({ available: [], check: async () => ({ ok: true }) })).crew, {});
});
test('the trial is a real tool call; the key is never in a reason', async () => {
  const go = (res) => tryModel({ baseUrl: URL_, key: 'nvapi-SECRET', model: 'm', fetchImpl: async (u, o) => { assert.ok(!u.includes('SECRET')); assert.equal(JSON.parse(o.body).tools.length, 1); return res; } });
  assert.equal((await go(new Response(JSON.stringify({ choices: [{ message: { tool_calls: [{ function: { name: 'ready' } }] } }] })))).ok, true);
  assert.equal((await go(new Response(JSON.stringify({ choices: [{ message: { content: 'yes' } }] })))).ok, false);
  const bad = await go(new Response('bad key nvapi-SECRET', { status: 401 })); assert.equal(bad.ok, false); assert.match(bad.why, /401/); assert.doesNotMatch(bad.why, /SECRET/);
});
test('several subagents at once on a service; one at a time on his own computer', () => {
  assert.match(fs.readFileSync(new URL('../agents.mjs', import.meta.url), 'utf8'), /own = md\.provider === 'local' && !isHosted\(md\.baseUrl\), cap = own \? LIMITS\.local : LIMITS\.running/);
});

const helper = () => { const p = new EventEmitter(); p.stdout = new EventEmitter(); p.stderr = new EventEmitter(); p.stdin = { end() {} }; p.killed = 0; p.kill = () => { p.killed++; }; return p; };
const screen = () => { const o = new EventEmitter(); o.writableLength = 0; o.kinds = []; o.write = (b) => { o.kinds.push(b[4]); return true; }; return o; };
const tick = (ms = 15) => new Promise((r) => { setTimeout(r, ms); });
test('a stream is cut into whole messages wherever the pieces fall', () => {
  const all = Buffer.concat([pack(1, Buffer.from('{}')), pack(2, Buffer.alloc(300, 7), 5n), pack(3)]), read = createReader(), out = []; for (let i = 0; i < all.length; i += 7) out.push(...read(all.subarray(i, i + 7)));
  assert.deepEqual(out.map((m) => m.kind), [1, 2, 3]); assert.deepEqual(Buffer.concat(out.map((m) => m.raw)), all); assert.throws(() => createReader()(Buffer.alloc(20, 255)));
});
test('nothing before the first look at what is in front, nothing while it is private, and it ends with the phone', async () => {
  const p = helper(), out = screen(); let app = '1Password'; const l = createLiveScreen({ helper: () => '/x', start: () => p, front: async () => ({ app }), isPrivate: (f) => f.app === '1Password', checkMs: 5 }), done = l.watch(out), send = (...k) => { for (const x of k) p.stdout.emit('data', pack(x, Buffer.from('{}'))); };
  send(1, 2, 3); assert.deepEqual(out.kinds, []); await tick(); send(2, 3); assert.deepEqual(out.kinds, [KIND.hold]);
  app = 'Notes'; await tick(); send(3); assert.deepEqual(out.kinds, [KIND.hold], 'not until a whole picture'); send(2, 3); assert.deepEqual(out.kinds, [4, 1, 2, 3]);
  app = '1Password'; await tick(); send(2, 3); assert.deepEqual(out.kinds.slice(4), [4]);
  out.emit('close'); assert.equal(await done, 'closed'); assert.ok(p.killed);
});
test('a slow phone skips frames instead of falling behind; a helper that never works is given up', async () => {
  const p = helper(), out = screen(), l = createLiveScreen({ helper: () => '/x', start: () => p, front: async () => ({ app: 'Notes' }), checkMs: 5 }); void l.watch(out); await tick(); const send = (k) => p.stdout.emit('data', pack(k, Buffer.from('{}')));
  send(1); send(2); out.writableLength = 2e6; send(3); send(3); send(2); assert.deepEqual(out.kinds, [1, 2]); out.writableLength = 0; send(3); send(2); assert.deepEqual(out.kinds, [1, 2, 2]); out.emit('close');
  const bad = createLiveScreen({ helper: () => '/x', start: () => { const q = helper(); setTimeout(() => q.emit('exit'), 1); return q; }, front: async () => ({ app: 'Notes' }) }); for (let i = 0; i < 3; i++) assert.equal(await bad.watch(screen()), 'helper'); assert.equal(bad.ready(), false);
  assert.equal(createLiveScreen({ helper: () => null }).ready(), false);
});
