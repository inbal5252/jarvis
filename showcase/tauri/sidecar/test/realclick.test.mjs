// A script press that does nothing is followed by one real mouse click (chromedirect.mjs, realclick.mjs).
import test from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createChromeDirect, SCRIPTS } from '../chromedirect.mjs';
import { createClickList, KEEP_MS, MAX_SITES, reacted } from '../realclick.mjs';

const which = (args) => Object.keys(SCRIPTS).find((n) => JSON.stringify(args.slice(0, args.indexOf('--'))) === JSON.stringify(SCRIPTS[n].flatMap((l) => ['-e', l])));
const STATE = { u: 'https://example.com/', f: 'a', s: 'complete', el: 'x', x: '0,0', fo: '', d: 0, md: '', net: 0, m: 0 };
/** works: 'script' | 'mouse' | 'none' — which press the pretend page listens to. */
function chrome({ works = 'script', url = 'https://example.com/', found = {}, real = null, list = createClickList() } = {}) {
  const c = { ops: [], clicks: [], list }; let changed = false;
  const run = async (args) => {
    const name = which(args), v = args.slice(args.indexOf('--') + 1);
    if (name === 'info') return `${url}\nfalse\nT`;
    if (name !== 'js') { if (name === 'select') c.ops.push('select'); return '3'; }
    const d = JSON.parse(v[1].slice(v[1].lastIndexOf('})(') + 3, -1)); c.ops.push(d.op);
    const now = { ...STATE, u: url, m: changed ? 2 : 0 };
    if (d.op === 'find') return JSON.stringify({ ok: true, ref: 'e1', label: d.on, name: d.on, tag: 'button', role: 'button', type: '', auto: '', about: '', href: '', url: '', plain: true, ...found });
    if (d.op === 'click') { if (works === 'script') changed = true; return JSON.stringify({ ok: true, before: { ...STATE, u: url } }); }
    if (d.op === 'state') c.during?.();
    if (d.op === 'state') return JSON.stringify({ ok: true, state: now });
    if (d.op === 'spot') return JSON.stringify({ ok: true, x: 100, y: 200, now, before: { ...STATE, u: url } });
    if (d.op === 'read') return JSON.stringify({ ok: true, url, title: 'P', items: [], text: 'hi' });
    return JSON.stringify({ ok: true, s: 'complete', u: url, f: 'a', c: 1, n: 1, v: -1 });
  };
  c.d = createChromeDirect({ run, clickList: list, checkFetch: async () => ({ level: 'safe' }), ask: async () => 'Yes', isYes: (a) => a === 'Yes', sleep: async () => {}, patience: 1,
    realClick: real ?? (async (x, y) => { c.clicks.push([x, y]); if (works === 'mouse') changed = true; }) });
  c.press = (on, o) => c.d.tool.execute({ steps: [{ do: 'click', on }] }, o ?? {});
  c.count = (op) => c.ops.filter((x) => x === op).length;
  return c;
}

test('a script press that works is never followed by the mouse', async () => {
  const c = chrome(); assert.match(await c.press('Next'), /pressed “Next”/);
  assert.deepEqual([c.count('click'), c.clicks.length], [1, 0]);
});

test('nothing happened: one real click, and the site is remembered', async () => {
  const c = chrome({ works: 'mouse' });
  assert.match(await c.press('Next'), /with the real mouse/); assert.deepEqual(c.clicks, [[100, 200]]);
  assert.ok(c.ops.indexOf('select') < c.ops.indexOf('spot')); assert.deepEqual(c.list.sites(), ['example.com']);
  c.ops.length = 0; await c.press('Next');
  assert.equal(c.count('click'), 0, 'next time straight to the mouse');
});

test('neither works: said once, not repeated, not remembered', async () => {
  const c = chrome({ works: 'none' });
  assert.match(await c.press('Next'), /will not press it again/); assert.equal(c.clicks.length, 1); assert.deepEqual(c.list.sites(), []);
});

test('buying, sending, forms and add-to-cart are never pressed twice on a guess', async () => {
  for (const [on, found] of [['Buy now', {}], ['Send', {}], ['Delete', {}], ['Add to cart', {}], ['Download', {}], ['Continue', { sends: true, post: true }]]) {
    const c = chrome({ works: 'none', found });
    assert.match(await c.press(on), /did not press it again/, on); assert.equal(c.clicks.length, 0, on);
  }
  const c = chrome({ works: 'none', found: { plain: false } }); await c.press('A tab'); assert.equal(c.clicks.length, 0);
});

test('known sites and canvas go straight to the mouse; YouTube only for ad controls', async () => {
  for (const o of [{ url: 'https://www.figma.com/f' }, { found: { canvas: true, plain: false } }]) {
    const c = chrome({ works: 'mouse', ...o }); await c.press('Share settings'); assert.deepEqual([c.count('click'), c.clicks.length], [0, 1]);
  }
  const c = chrome({ works: 'mouse', url: 'https://www.youtube.com/watch?v=1' });
  await c.press('Skip'); assert.deepEqual([c.count('click'), c.clicks.length], [0, 1]);
  const other = chrome({ url: 'https://www.youtube.com/watch?v=1' }); await other.press('Next'); assert.equal(other.clicks.length, 0);
});

test('a mouse that cannot be used is one plain line, tried once', async () => {
  let tries = 0; const c = chrome({ works: 'none', real: async () => { tries++; throw new Error('user is active'); } });
  assert.match(await c.press('Next'), /could not use the real mouse just now/); assert.equal(tries, 1);
});

test('Stop during the check means no real click', async () => {
  const c = chrome({ works: 'mouse' }); c.during = () => c.d.halt();
  assert.match(await c.press('Next'), /stopped/); assert.equal(c.clicks.length, 0);
});

test('the list: records, expires after 30 days, is capped, and lasts on disk', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rc-')), 'realclick.json'); let t = 1e12;
  const l = createClickList({ file, now: () => t });
  for (let i = 0; i < MAX_SITES + 5; i++) { t++; l.record(`s${i}.com`); }
  assert.equal(l.sites().length, MAX_SITES); assert.ok(!l.needs('s0.com') && createClickList({ file, now: () => t }).needs('s50.com'));
  t += KEEP_MS; assert.equal(l.sites().length, 0);
  assert.ok(l.needs('docs.google.com') && !l.needs('google.com') && !l.needs('notfigma.com') && !l.needs('youtube.com', 'Home'));
  l.record('www2.youtube.com'); assert.equal(l.sites().length, 0);
});

test('unsure counts as a reaction', () => {
  assert.ok(!reacted(STATE, { ...STATE }));
  for (const after of [null, { ...STATE, u: 'b' }, { ...STATE, m: 1 }, { ...STATE, m: null }, { ...STATE, el: 'gone' }, { ...STATE, d: 1 }]) assert.ok(reacted(STATE, after));
});

test('researched list: canvas apps, Google Maps by path, and presses that need a person on any site', async () => {
  const { createClickList } = await import('../realclick.mjs');
  const l = createClickList();
  for (const h of ['www.canva.com', 'miro.com', 'excalidraw.com', 'www.photopea.com', 'earth.google.com']) assert.equal(l.needs(h, 'Button'), true, h);
  assert.equal(l.needs('www.google.com', 'Directions', '/maps/place/x'), true);
  assert.equal(l.needs('www.google.com', 'Search', '/search'), false);
  assert.equal(l.needs('example.com', 'Full screen'), true);
  assert.equal(l.needs('example.com', 'Copy link'), true);
  assert.equal(l.needs('example.com', 'Continue with Google'), true);
  assert.equal(l.needs('example.com', 'Next page'), false);
  assert.equal(l.needs('www.youtube.com', 'Subscribe'), false);
});
