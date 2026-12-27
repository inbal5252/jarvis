// The page program's press, look and spot parts, on a pretend page.
import test from 'node:test'; import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';
import { pageCall } from '../chromedirect.mjs';
test('page program: click arms a watcher, state sees the change, spot gives screen points', async () => {
  const { window, document, MutationObserver, Event } = parseHTML('<html><body><button data-jv="e1">Go</button><p></p></body></html>');
  const b = document.querySelector('button');
  class MouseEvent extends Event {}
  Object.assign(window, { screenX: 10, screenY: 30, outerWidth: 1200, outerHeight: 900, innerWidth: 1200, innerHeight: 820, devicePixelRatio: 2 });
  b.getClientRects = () => [1]; b.getBoundingClientRect = () => ({ left: 100, top: 50, width: 40, height: 20 }); b.scrollIntoView = () => {}; b.click = () => {};
  Object.defineProperty(b, 'innerText', { get: () => b.textContent }); Object.defineProperty(document.body, 'innerText', { get: () => document.body.textContent });
  document.elementFromPoint = () => b;
  const run = (d) => JSON.parse(new Function('window', 'document', 'getComputedStyle', 'innerHeight', 'location', 'MutationObserver', 'MouseEvent', 'PointerEvent', 'scrollTo', 'scrollBy', `return ${pageCall(d)}`)(window, document, () => ({ visibility: 'visible', display: 'block' }), 820, { href: 'https://x.test/' }, MutationObserver, MouseEvent, undefined, () => {}, () => {}));
  const c = run({ op: 'click', ref: 'e1', label: 'Go' });
  assert.ok(c.ok, JSON.stringify(c)); assert.equal(c.before.m, 0); assert.ok(c.before.u && c.before.f);
  let s = run({ op: 'state', ref: 'e1' }).state; assert.deepEqual(s, c.before);
  document.querySelector('p').setAttribute('class', 'open'); await new Promise((r) => setTimeout(r, 5));
  s = run({ op: 'state', ref: 'e1' }).state; assert.ok(s.m > 0, 'mutation counted');
  const at = run({ op: 'spot', ref: 'e1', label: 'Go' });
  assert.deepEqual([at.x, at.y], [130, 170]); assert.equal(at.before.m, 0);
});
