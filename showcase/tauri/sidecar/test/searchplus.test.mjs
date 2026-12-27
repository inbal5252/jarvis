// web_search with Google grounding (searchplus.mjs): routing, the race, fallbacks, both answer shapes, the monthly cap.
import test from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createCounter, createGrounding, formatGrounded, isFresh, isLocal, parseGrounded, smartSearch, timeRangeFor } from '../searchplus.mjs';

const HITS = (n = 5) => `Web search results for: "q"\n\n${Array.from({ length: n }, (_, i) => `${i + 1}. [P${i}](https://e.com/${i})`).join('\n')}\n`;
const NONE = 'No search results found for: "q".';
const base = (answer = () => HITS()) => { const calls = []; return { calls, name: 'web_search', description: 'Search.', parameters: {}, execute: async (a, c) => { calls.push({ ...a, signal: c.signal }); return answer(a); } }; };
// A clock that only moves when told to.
function clock() { const w = []; return { wait: (ms) => new Promise((r) => w.push({ ms, r })), fire: () => w.splice(0).forEach((x) => x.r()), waits: w }; }
const later = () => { let res; const p = new Promise((r) => { res = r; }); return { p, res }; };
const tick = () => new Promise((r) => setImmediate(r));
const run = (tool, args, signal = new AbortController().signal) => tool.execute(args, { signal });

test('which questions are factual-now, and what is local', () => {
  for (const q of ['latest iPhone', 'bitcoin price', 'who is the CEO of Intel', 'weather', 'pharmacy opening hours', 'events 2026', 'חדשות', 'כמה עולה דלק']) assert.ok(isFresh(q), q);
  for (const q of ['how to open a jar', 'define entropy', 'youtube studio link', 'pasta recipe']) assert.ok(!isFresh(q), q);
  assert.ok(isFresh('pasta recipe', 'week'));
  assert.deepEqual(['news today', 'latest news', 'bitcoin price'].map(timeRangeFor), ['day', 'week', null]);
  for (const q of ['weather', "what's the weather today", 'מזג אוויר מחר', 'pizza near me']) assert.ok(isLocal(q), q);
  for (const q of ['weather in London', 'weather Haifa', 'מזג אוויר בחיפה', 'best laptop', 'weather Israel']) assert.ok(!isLocal(q), q);
});

test('factual-now: both start at once, and a quick Google answer wins', async () => {
  const b = base(), c = clock(), g = later(); let asked = 0;
  const p = run(smartSearch(b, () => { asked++; return g.p; }, { wait: c.wait }), { query: 'latest news' });
  await tick(); assert.equal(b.calls.length, 1); assert.equal(asked, 1); assert.equal(c.waits[0].ms, 4000);
  assert.equal(b.calls[0].time_range, 'week');
  g.res('GOOGLE'); assert.equal(await p, 'GOOGLE'); assert.ok(b.calls[0].signal.aborted);
});

test('past the hedge the keyless results are given; empty ones wait for Google; a failed Google changes nothing', async () => {
  let c = clock(), signal;
  let p = run(smartSearch(base(), (_a, o) => { signal = o.signal; return new Promise(() => {}); }, { wait: c.wait }), { query: 'bitcoin price' });
  await tick(); c.fire(); assert.equal(await p, HITS()); assert.ok(signal.aborted);
  c = clock(); const g = later();
  p = run(smartSearch(base(() => NONE), () => g.p, { wait: c.wait }), { query: 'bitcoin price' });
  await tick(); c.fire(); await tick(); g.res('LATE'); assert.equal(await p, 'LATE');
  assert.equal(await run(smartSearch(base(), async () => null, { wait: clock().wait }), { query: 'bitcoin price' }), HITS());
  assert.equal(await run(smartSearch(base(), async () => { throw new Error('429'); }, { wait: clock().wait }), { query: 'bitcoin price' }), HITS());
});

test('a time range that finds nothing is dropped, and local queries get Israel', async () => {
  const b = base((a) => (a.time_range ? NONE : HITS()));
  assert.equal(await run(smartSearch(b), { query: 'weather today' }), HITS());
  assert.deepEqual(b.calls.map((c) => [c.query, c.time_range]), [['weather today Israel', 'day'], ['weather today Israel', undefined]]);
});

test('plain lookups ask Google only when keyless is thin', async () => {
  let asked = 0; const g = async () => { asked++; return 'GOOGLE'; };
  assert.equal(await run(smartSearch(base(), g), { query: 'pasta recipe' }), HITS()); assert.equal(asked, 0);
  assert.equal(await run(smartSearch(base(() => HITS(2)), g), { query: 'pasta recipe' }), 'GOOGLE'); assert.equal(asked, 1);
  assert.equal(await run(smartSearch(base(() => NONE), async () => null), { query: 'pasta recipe' }), NONE);
});

test('Stop ends both at once', async () => {
  const ctl = new AbortController(), b = base(() => new Promise(() => {})); let signal;
  const p = run(smartSearch(b, (_a, o) => { signal = o.signal; return new Promise(() => {}); }), { query: 'latest news' }, ctl.signal);
  await tick(); ctl.abort(); await assert.rejects(p); assert.ok(signal.aborted && b.calls[0].signal.aborted);
});

const INTERACTION = { steps: [{ type: 'google_search_call', arguments: { queries: ['a', 'b'] } }, { type: 'model_output', content: [{ type: 'text', text: 'Answer, 26 Dec.', annotations: [{ type: 'url_citation', url: 'https://a.com/x', title: 'A' }, { type: 'url_citation', url: 'https://a.com/x', title: 'A' }] }] }] };
const GENERATE = { candidates: [{ content: { parts: [{ text: 'Answer two.' }] }, groundingMetadata: { webSearchQueries: ['a'], groundingChunks: [{ web: { uri: 'https://b.com/y', title: 'B' } }] } }] };
const res = (status, j) => ({ ok: status === 200, status, json: async () => j });

test('both answer shapes are read', () => {
  assert.deepEqual(parseGrounded(INTERACTION), { text: 'Answer, 26 Dec.', sources: [{ url: 'https://a.com/x', title: 'A' }], queries: 2 });
  assert.deepEqual(parseGrounded(GENERATE).sources, [{ url: 'https://b.com/y', title: 'B' }]);
  assert.match(formatGrounded('q', parseGrounded(GENERATE)), /1\. \[B\]\(https:\/\/b\.com\/y\)\n\nSearched just now with Google\./);
});

test('the key is only in the header; a rejected shape falls back; 429 rests 15 minutes', async () => {
  const calls = []; let status = [400, 200, 200, 429], t = Date.parse('2026-12-26T12:00:00Z');
  const counter = createCounter({ now: () => t });
  const g = createGrounding({ key: async () => 'SECRETKEY', area: () => 'Haifa', now: () => t, counter, fetchImpl: async (url, o) => { calls.push({ url, o }); const s = status.shift() ?? 200; return res(s, url.endsWith('/interactions') ? INTERACTION : GENERATE); } });
  assert.match(await g({ query: 'q' }), /Answer two/);
  assert.equal(calls.length, 2); assert.equal(counter.count(), 1);
  for (const c of calls) { assert.ok(!c.url.includes('SECRETKEY') && !c.o.body.includes('SECRETKEY')); assert.equal(c.o.headers['x-goog-api-key'], 'SECRETKEY'); }
  assert.match(calls[0].o.body, /"store":false/); assert.match(calls[0].o.body, /26 December 2026.*Israel.*Haifa/s);
  await g({ query: 'q' }); assert.equal(calls.length, 3, 'the shape that worked is used first');
  assert.equal(await g({ query: 'q' }), null); assert.equal(await g({ query: 'q' }), null); assert.equal(calls.length, 4);
  t += 16 * 60_000; assert.ok(await g({ query: 'q' }));
});

test('no key, domain filters, no sources or a network error give null', async () => {
  const never = async () => { throw new Error('fetch failed'); };
  assert.equal(await createGrounding({ key: async () => null, fetchImpl: never })({ query: 'q' }), null);
  assert.equal(await createGrounding({ key: async () => 'k', fetchImpl: never })({ query: 'q' }), null);
  assert.equal(await createGrounding({ key: async () => 'k', fetchImpl: never })({ query: 'q', include_domains: ['a.com'] }), null);
  assert.equal(await createGrounding({ key: async () => 'k', fetchImpl: async () => res(200, { steps: [{ type: 'model_output', content: [{ type: 'text', text: 'from memory' }] }] }) })({ query: 'q' }), null);
});

test('the monthly cap: kept on disk, logged once, a new month starts again', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'su-')), 'search-usage.json'), logs = [];
  let t = new Date(2026, 11, 26).getTime();
  const c = createCounter({ file, now: () => t, cap: 2, log: (k) => logs.push(k) });
  assert.deepEqual([c.take(), c.take(), c.take(), c.take()], [true, true, false, false]); assert.deepEqual(logs, ['search_cap']);
  assert.equal(createCounter({ file, now: () => t }).count(), 2);
  let fetched = 0;
  assert.equal(await createGrounding({ key: async () => 'k', counter: c, fetchImpl: async () => { fetched++; } })({ query: 'q' }), null); assert.equal(fetched, 0);
  t = new Date(2027, 0, 1).getTime(); assert.ok(c.take());
});
