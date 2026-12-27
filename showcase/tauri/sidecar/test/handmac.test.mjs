// Hand mode on the whole Mac: only the fixed list of orders reaches the helper that moves the mouse.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { createHandMac, dockApps, job, order } from '../handmac.mjs';
import { parseDashboard } from '../dashboard.mjs';

function fake({ hello = '{"ready":true,"trusted":true,"volume":42}\n' } = {}) {
  const lines = [], p = new EventEmitter(); p.stdout = new EventEmitter(); p.stdin = Object.assign(new EventEmitter(), { writable: true, write: (s) => lines.push(JSON.parse(s)), end: () => { p.stdin.writable = false; } }); p.kill = () => {};
  if (hello) setTimeout(() => p.stdout.emit('data', hello), 1); return { p, lines };
}
test('orders are checked, capped and nothing else gets through', () => {
  assert.deepEqual(order({ m: 'move', x: 1, y: 2, extra: 'x' }), { m: 'move', x: 1, y: 2 }); assert.deepEqual(order({ m: 'click', x: 1, y: 2, n: 99 }), { m: 'click', x: 1, y: 2, n: 3 }); assert.deepEqual(order({ m: 'scroll', dy: -9000 }), { m: 'scroll', dy: -200 }); assert.deepEqual(order({ m: 'up' }), { m: 'up' });
  for (const bad of [null, {}, { m: 'key', k: 'c' }, { m: 'move', x: '1', y: 2 }, { m: 'click', x: Infinity, y: 0 }, { m: 'scroll' }]) assert.equal(order(bad), null);
  assert.deepEqual(job('key:copy'), { send: { m: 'key', k: 'c', mods: ['cmd'] } }); for (const bad of ['key:delete', 'key:constructor', 'media:x', 'win:up', 'app:../x', 'volume:-1', 'rm', null]) assert.equal(job(bad), null, String(bad));
});
test('it starts once, says why it can’t, and lets go at the end', async () => {
  const f = fake(), placed = [], opened = []; const h = createHandMac({ helper: () => '/x', start: () => f.p, place: async (s) => { placed.push(s); return { ok: true }; }, openPath: async (p) => opened.push(p), apps: async () => [{ name: 'Finder', path: '/F.app', icon: null }] });
  assert.equal(await h.on(), ''); assert.equal(h.view().volume, 42); h.front(); h.mouse({ m: 'move', x: 5, y: 6 }); await h.do('win:left'); await h.prepare(); await h.do('app:0'); assert.equal(await h.do('app:7'), false);
  assert.deepEqual(f.lines, [{ m: 'front' }, { m: 'move', x: 5, y: 6 }]); assert.deepEqual(placed, ['left']); assert.deepEqual(opened, ['/F.app']); assert.deepEqual(h.view().apps, [{ name: 'Finder', icon: null }], 'no paths go to the page'); h.off(); assert.equal(h.mouse({ m: 'up' }), false);
  assert.match(await createHandMac({ helper: () => null }).on(), /missing from this build/); assert.match(await createHandMac({ helper: () => '/x', start: () => fake({ hello: '{"ready":true,"trusted":false}\n' }).p }).on(), /Accessibility/);
});
test('the Dock is read with Finder first, and odd entries are dropped', async () => {
  const l = await dockApps({ sh: async () => JSON.stringify([{ name: 'Chrome', path: '/Applications/Google Chrome.app' }, { name: 'x', path: '' }, { name: 'y', path: 'rel.app' }]), icon: async () => null }); assert.deepEqual(l.map((a) => a.name), ['Finder', 'Chrome']);
});
test('words for it, and the helper is an extra that can never break the build', () => {
  for (const t of ['control my mac with my hand', 'hand mode on my mac', 'hand mouse']) assert.deepEqual(parseDashboard(t), { kind: 'hands', on: true, mac: true }, t); assert.equal(parseDashboard('control my mac'), null);
  const rs = readFileSync(new URL('../../src-tauri/build.rs', import.meta.url), 'utf8'), fn = rs.slice(rs.indexOf('fn build_pointer_helper')); assert.match(rs, /build_pointer_helper\(\);/); assert.doesNotMatch(fn.slice(0, fn.indexOf('\n}\n')), /panic|expect\(|exit\(/);
});
