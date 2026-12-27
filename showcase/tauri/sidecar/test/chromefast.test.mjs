import test from 'node:test'; import assert from 'node:assert/strict';
import { createChromeDirect, SCRIPTS } from '../chromedirect.mjs'; import { skipAdNow, SKIP_AT_JS, SKIP_STATE_JS, SKIP_JS, handsClicker } from '../skipad.mjs';

const which = (args) => Object.keys(SCRIPTS).find((n) => JSON.stringify(args.slice(0, args.indexOf('--'))) === JSON.stringify(SCRIPTS[n].flatMap((l) => ['-e', l])));
// Chrome in memory that knows its address, so the page program's address check can be played.
function chrome({ results = true } = {}) {
  const c = { url: 'about:blank', calls: [] };
  c.run = async (args) => {
    const name = which(args), v = args.slice(args.indexOf('--') + 1); c.calls.push(name);
    if (name === 'info') return `${c.url}\nfalse\nT`;
    if (name === 'newTab') { c.url = v[0]; return '3'; }
    if (name !== 'js') return name === 'active' ? '3' : 'ok';
    const d = JSON.parse(v[1].slice(v[1].lastIndexOf('})(') + 3, -1)); c.calls[c.calls.length - 1] = `js:${d.op}`;
    if (d.at && d.at !== c.url) return JSON.stringify({ ok: false, moved: true, url: c.url });
    if (d.op === 'probe') return JSON.stringify({ ok: true, s: 'complete', u: c.url, f: c.url, n: 900, c: 3, v: c.url.includes('/results') ? (results ? 5 : 0) : -1 });
    if (d.op === 'video') return JSON.stringify(results ? { ok: true, ref: 'e9', label: 'Video two', url: 'https://www.youtube.com/watch?v=abc' } : { ok: false, total: 0 });
    if (d.op === 'click') { const before = { u: c.url, f: c.url }; c.url = 'https://www.youtube.com/watch?v=abc'; return JSON.stringify({ ok: true, before }); }
    if (d.op === 'read') return JSON.stringify({ ok: true, url: c.url, title: 'Page', items: Array.from({ length: 100 }, (_, i) => `e${i} link "item ${i}"`), text: 'x'.repeat(5000) });
    return JSON.stringify({ ok: true });
  };
  c.make = (more = {}) => createChromeDirect({ run: c.run, checkFetch: async (u) => ({ level: u.includes('bad.example') ? 'block' : 'safe', reason: 'bad' }), sleep: async () => {}, ...more });
  return c;
}

test('youtube search and play by fixed code', async () => {
  const c = chrome(), d = c.make();
  const r = await d.quick({ kind: 'youtube', query: 'MrBeast', play: true, n: 2 });
  assert.deepEqual(r, { ok: true, line: 'Playing “Video two”.', retry: false });
  assert.equal(c.url, 'https://www.youtube.com/watch?v=abc'); assert.ok(d.searched());
  assert.ok(c.calls.length <= 10, c.calls.join());
});

test('no videos: the usual way gets a turn; Stop and switched-off actions do not', async () => {
  let r = await chrome({ results: false }).make().quick({ kind: 'youtube', query: 'x', play: true, n: 1 });
  assert.equal(r.ok, false); assert.equal(r.retry, true);
  r = await chrome().make({ allowActions: () => false }).quick({ kind: 'youtube', query: 'x', play: true, n: 1 });
  assert.equal(r.retry, false); assert.match(r.line, /switched off/);
  const ctl = new AbortController(); ctl.abort();
  r = await chrome().make().quick({ kind: 'site', url: 'https://example.com/', name: 'x' }, { signal: ctl.signal });
  assert.deepEqual([r.line, r.retry], ['Stopped.', false]);
});

test('a short view after steps, the whole page on read', async () => {
  const d = chrome().make();
  const brief = await d.tool.execute({ steps: [{ do: 'open', url: 'example.com' }] }, {});
  assert.ok(brief.includes('item 59') && !brief.includes('item 60') && /short view/.test(brief) && brief.length < 3500);
  const full = await d.tool.execute({ steps: [{ do: 'read' }] }, {});
  assert.ok(full.includes('item 99') && full.length > 5000);
});

test('a page that moved to a blocked address is not read', async () => {
  const c = chrome(), d = c.make();
  await d.tool.execute({ steps: [{ do: 'open', url: 'example.com' }] }, {});
  c.url = 'https://bad.example/';
  const out = await d.tool.execute({ steps: [{ do: 'read' }] }, {});
  assert.match(out, /Blocked for safety/); assert.ok(!out.includes('item 1'));
});

const skipRun = (state) => async (args) => { const js = args.at(-1); if (js === `(${SKIP_AT_JS})()`) return '{"x":100,"y":200}'; if (js === `(${SKIP_STATE_JS})()`) return state.pressed ? 'done' : 'stuck'; if (js === `(${SKIP_JS})()`) { state.js = true; return 'skipped'; } throw new Error('?'); };

test('skip ad presses with the real mouse, restoring is the helper’s, and checks the ad is gone', async () => {
  const state = {}, plans = [];
  const click = handsClicker(async (_s, cmd, plan) => { plans.push([cmd, JSON.parse(plan)]); state.pressed = true; return { ok: true }; });
  assert.equal(await skipAdNow({ run: skipRun(state), realClick: click, wait: async () => {} }), 'Skipped the ad.');
  assert.deepEqual(plans, [['act', { app: 'Google Chrome', steps: [{ do: 'hover', x: 100, y: 200, global: true }, { do: 'click_at', x: 100, y: 200, global: true }] }]]);
  assert.ok(!state.js);
});

test('skip ad that does not take says so; no real mouse falls back to the page press', async () => {
  const state = {};
  assert.match(await skipAdNow({ run: skipRun(state), realClick: async () => {}, wait: async () => {} }), /did not react/);
  assert.match(await skipAdNow({ run: skipRun(state), realClick: async () => { throw new Error('user busy'); }, wait: async () => {} }), /did not react/);
  assert.ok(state.js);
});

test('the page script finds the button’s spot on the screen, zoom included', () => {
  const at = (zoom, extra = {}) => {
    const b = { offsetParent: 1, getBoundingClientRect: () => ({ left: 100, top: 50, width: 40, height: 20 }), contains: () => false };
    const window = { screenX: 10, screenY: 30, outerWidth: 1200, outerHeight: 900, innerWidth: 1200 / zoom, innerHeight: (900 - 80) / zoom, devicePixelRatio: 2 * zoom, ...extra };
    return JSON.parse(new Function('document', 'window', `return (${SKIP_AT_JS})()`)({ querySelectorAll: () => [b], elementFromPoint: () => b }, window));
  };
  assert.deepEqual(at(1), { x: 130, y: 170 });
  assert.deepEqual(at(1.25), { x: 160, y: 185 });
  assert.deepEqual(at(1.25, { innerWidth: 700 }), { x: 160, y: 185 }); // side panel open
});
