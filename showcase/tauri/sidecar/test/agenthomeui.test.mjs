// The agents' home (showcase/roamies/agent-home.js), driven through a stand-in DOM: the full status text can be opened
// and copied, the panel can be dragged and remembers where, and a mission shows ONE state. Run: npm test
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { makeDom } from './fakedom.mjs';

const load = (opts) => {
  const dom = makeDom(opts);
  vm.createContext(dom.ctx);
  vm.runInContext(fs.readFileSync(new URL('../../../roamies/agent-home.js', import.meta.url), 'utf8'), dom.ctx, { filename: 'agent-home.js' });
  const R = dom.ctx.window.Roamie;
  R.agentHome.send = (m) => dom.sent.push(JSON.parse(JSON.stringify(m)));
  return { dom, R, home: R.agentHome };
};
const agent = (o = {}) => ({ id: 'a1', title: 'Write an essay', state: 'working', step: 'Opening Google Docs', tool: null, mission: null, reason: null, ask: null, result: null, ...o });
const LONG = 'Got stuck (nothing happened for 3 minutes)';

// ---- (c) the whole status text can be read, and copied
{
  const { dom, R, home } = load();
  home.event({ type: 'launch', agent: agent() });
  home.event({ type: 'fail', agent: agent({ state: 'failed', reason: LONG }) });
  const status = dom.byClass('ah-status')[0], row = dom.byClass('ah-row')[0];
  assert.equal(status.textContent, `Couldn't finish: ${LONG}`, 'the text itself is never cut (only the CSS clips a closed row)');
  assert.ok(row.classList.contains('open'), 'a failed row starts open, so the reason is readable in full');
  const copy = dom.byClass('ah-copy')[0];
  assert.ok(copy, 'a Copy chip');
  copy.fire('click');
  assert.deepEqual(dom.sent.at(-1), { type: 'agent_copy', id: 'a1' }, 'Copy asks the sidecar to copy this agent\'s status');
  // A working row is closed until clicked; clicking the status toggles it.
  home.event({ type: 'launch', agent: agent({ id: 'a2', title: 'Other' }) });
  const r2 = dom.byClass('ah-row').find((r) => r.querySelector('.ah-title').textContent === 'Other');
  assert.ok(!r2.classList.contains('open'));
  r2.querySelector('.ah-status').fire('click');
  assert.ok(r2.classList.contains('open'), 'click opens');
  r2.querySelector('.ah-status').fire('click');
  assert.ok(!r2.classList.contains('open'), 'click closes');
  assert.equal(R.agentStatusText(agent({ state: 'failed', reason: LONG })), `Couldn't finish: ${LONG}`);
  assert.equal(R.agentStatusText(agent({ state: 'working', step: '' })), 'Starting');
}
// ---- (a) the panel moves: drag by the header, remembered as an offset from the corner, double-click puts it back
{
  const { dom, R, home } = load();
  const place = (size, safe, view, off) => Array.from(R.agentHomePlace(size, safe, view, off));
  const safe = { top: 25, right: 0, bottom: 70, left: 0 };
  assert.deepEqual(place([300, 200], safe, [1440, 900]), [1128, 37], 'no offset: the corner, as before');
  assert.deepEqual(place([300, 200], safe, [1440, 900], { dx: 0, dy: 0 }), [1128, 37]);
  assert.deepEqual(place([300, 200], safe, [1440, 900], { dx: -400, dy: 300 }), [728, 337], 'the offset moves it');
  assert.deepEqual(place([300, 200], safe, [1440, 900], { dx: -5000, dy: -5000 }), [12, 37], 'never past the left or the top');
  assert.deepEqual(place([300, 200], safe, [1440, 900], { dx: 5000, dy: 5000 }), [1128, 900 - 70 - 12 - 44], 'never off the right; the header stays on screen at the bottom');
  assert.deepEqual(place([300, 200], safe, [1440, 900], { dx: NaN, dy: 'x' }), [1128, 37], 'an invalid offset is ignored');
  assert.deepEqual(place([300, 200], safe, [1440, 900], null), [1128, 37]);
  assert.deepEqual(place([300, 900], safe, [1440, 900], { dx: -100, dy: 100 }), [1028, 137], 'a tall column still moves');
  assert.deepEqual(place([300, 200], safe, [1440, 900], { dx: -400, dy: 300 }), place([300, 200], safe, [1440, 900], R.agentHomeClamp([300, 200], safe, [1440, 900], { dx: -400, dy: 300 })), 'the clamped offset places the same');
  // a smaller screen than the one it was dragged on: still in view
  assert.deepEqual(place([300, 200], safe, [800, 600], { dx: -2000, dy: 2000 }), [12, 600 - 70 - 12 - 44]);

  home.event({ type: 'launch', agent: agent() });
  const col = dom.byClass('ah-col')[0], head = dom.byClass('ah-head')[0];
  const at = () => col.style.transform;
  dom.intervals.forEach((i) => i.f()); // the 1 s re-pin
  assert.equal(at(), 'translate(1128px, 37px)');
  // pressing a button in the header does not start a drag
  const btn = new (head.constructor)('button'); btn.parentElement = head;
  head.fire('pointerdown', { target: btn, clientX: 1200, clientY: 50, button: 0, pointerId: 1 });
  head.fire('pointermove', { clientX: 1100, clientY: 150, pointerId: 1 });
  assert.equal(at(), 'translate(1128px, 37px)', 'a button press is not a drag');
  // a real drag, left 300 and down 200
  head.fire('pointerdown', { clientX: 1200, clientY: 50, button: 0, pointerId: 1 });
  assert.ok(dom.byClass('ah')[0].classList.contains('drag'));
  head.fire('pointermove', { clientX: 900, clientY: 250, pointerId: 1 });
  assert.equal(at(), 'translate(828px, 237px)', 'it follows the pointer');
  assert.equal(home.pos.dx, -300);
  dom.intervals.forEach((i) => i.f());
  assert.equal(at(), 'translate(828px, 237px)', 'the 1 s re-pin keeps the spot');
  assert.ok(R.homeHit(900, 250) !== undefined);
  head.fire('pointermove', { clientX: -4000, clientY: -4000, pointerId: 1 });
  assert.equal(at(), 'translate(12px, 37px)', 'dragged past the edge: held at the safe area');
  head.fire('pointermove', { clientX: 900, clientY: 250, pointerId: 1 });
  head.fire('pointerup', { pointerId: 1 });
  assert.ok(!dom.byClass('ah')[0].classList.contains('drag'));
  assert.deepEqual(dom.sent.filter((m) => m.type === 'home_pos'), [{ type: 'home_pos', dx: -300, dy: 200 }], 'sent once, on release');
  head.fire('pointermove', { clientX: 100, clientY: 100, pointerId: 1 });
  assert.equal(at(), 'translate(828px, 237px)', 'no movement after the release');
  // double-click: back in the corner, and remembered
  head.fire('dblclick');
  assert.equal(at(), 'translate(1128px, 37px)');
  assert.deepEqual(dom.sent.at(-1), { type: 'home_pos', dx: 0, dy: 0 });
  // the sidecar's saved spot, on start
  home.setPos(-100, 50);
  assert.equal(at(), 'translate(1028px, 87px)');
  // the hit region (click-through) is measured fresh while it moves
  assert.equal(typeof R.homeHit(1, 1), 'boolean');
}

const src = fs.readFileSync(new URL('../../../roamies/agent-home.js', import.meta.url), 'utf8');
assert.ok(/\.ah-row\.open \.ah-status \{[^}]*white-space: normal/.test(src), 'an open row wraps its status');
console.log('agenthomeui tests: passed');
