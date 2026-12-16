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
const J = (x) => JSON.parse(JSON.stringify(x));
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

  // ---- a drag cannot stick on the click-through overlay (I-2)
  const start = () => head.fire('pointerdown', { clientX: 1200, clientY: 50, button: 0, buttons: 1, pointerId: 2 });
  const hot = () => dom.byClass('ah')[0].classList.contains('drag');
  home.setPos(0, 0); dom.sent.length = 0;
  start();
  assert.equal(R.homeHit(5, 880), true, 'while dragging the whole screen is the panel\'s: the pointer leaving its box must not hand the up-event to the app below');
  assert.deepEqual(J(R.homeRects()).at(-1), [0, 0, 1440, 900], 'Linux: a full-screen region while dragging');
  head.fire('pointerup', { pointerId: 2 });
  assert.equal(R.homeHit(5, 880), false, 'and only while dragging'); dom.sent.length = 0;
  // the button was released outside the window: the next move arrives with no button down
  start();
  head.fire('pointermove', { clientX: 1100, clientY: 80, buttons: 1, pointerId: 2 });
  head.fire('pointermove', { clientX: 300, clientY: 400, buttons: 0, pointerId: 2 });
  assert.equal(hot(), false, 'a move with no button ends the drag');
  assert.equal(dom.sent.filter((m) => m.type === 'home_pos').length, 1, 'and keeps where it was');
  const parked = col.style.transform;
  head.fire('pointermove', { clientX: 10, clientY: 10, buttons: 0, pointerId: 2 });
  assert.equal(col.style.transform, parked, 'a plain hover never moves it');
  // the pointer capture was lost (the window lost the pointer): the same
  start(); head.fire('lostpointercapture', { pointerId: 2 });
  assert.equal(hot(), false, 'lostpointercapture ends it');
  assert.equal(dom.sent.filter((m) => m.type === 'home_pos').length, 2);
  // pointercancel ends it; an end with nothing dragging does nothing
  start(); head.fire('pointercancel', { pointerId: 2 });
  assert.equal(hot(), false);
  head.fire('lostpointercapture', { pointerId: 2 });
  assert.equal(dom.sent.filter((m) => m.type === 'home_pos').length, 3, 'once per drag');
  // dragged to an edge and let go there: clean end, spot kept in range
  start(); head.fire('pointermove', { clientX: -9000, clientY: 9000, buttons: 1, pointerId: 2 }); head.fire('pointerup', { pointerId: 2 });
  assert.equal(hot(), false); assert.ok(home.pos.dx >= -1128 + 12 - 12 && home.pos.dy >= 0);
}

// ---- (b) one state per mission: a failed attempt that is being retried is "retrying", never "failed" beside "working"
{
  const { dom, R, home } = load();
  const A = (o) => agent({ mission: 'm-1', step_id: 's1', ...o });
  const counts = () => dom.byClass('ah-count')[0].textContent;
  const states = () => dom.byClass('ah-row').filter((r) => r.parentElement).map((r) => r.dataset.state);
  // pure
  const none = new Set(), live = new Set(['m-1']);
  assert.deepEqual(J(R.agentCounts([A({ id: 'a' , state: 'failed' }), A({ id: 'b', state: 'working' })], none)), { working: 1, waiting: 0, retrying: 0, failed: 0 }, '1 working + 1 failed of ONE mission is one working mission');
  assert.deepEqual(J(R.agentCounts([A({ id: 'a', state: 'failed' })], live)), { working: 0, waiting: 0, retrying: 1, failed: 0 }, 'a failed attempt of a running mission is retrying');
  assert.deepEqual(J(R.agentCounts([A({ id: 'a', state: 'failed' })], none)), { working: 0, waiting: 0, retrying: 0, failed: 1 }, 'the mission is over: failed');
  assert.deepEqual(J(R.agentCounts([A({ id: 'a', state: 'working' }), A({ id: 'b', step_id: 's2', state: 'working' })], live)), { working: 1, waiting: 0, retrying: 0, failed: 0 }, 'two steps of one mission count once');
  assert.deepEqual(J(R.agentCounts([A({ id: 'a', state: 'working' }), agent({ id: 'p', state: 'failed' })], live)), { working: 1, waiting: 0, retrying: 0, failed: 1 }, 'a plain agent is its own unit');
  assert.deepEqual(J(R.agentCounts([A({ id: 'a', state: 'working' }), A({ id: 'b', step_id: 's2', state: 'waiting' })], live)), { working: 0, waiting: 1, retrying: 0, failed: 0 }, 'waiting for a yes wins');
  assert.equal(R.agentCountText({ working: 1, waiting: 0, retrying: 1, failed: 2 }), '1 working · 1 retrying · 2 failed');
  assert.equal(R.agentDisplayState(A({ state: 'failed' }), live), 'retrying');
  assert.equal(R.agentDisplayState(agent({ state: 'failed' }), live), 'failed', 'no mission: unchanged');

  // the scenario: the mission is running, step 1 attempt 1 fails, attempt 2 starts
  home.mission({ phase: 'start', mission: 'm-1' });
  home.event({ type: 'launch', agent: A({ id: 'a1' }) });
  assert.equal(counts(), '1 working');
  home.event({ type: 'fail', agent: A({ id: 'a1', state: 'failed', reason: LONG }) });
  assert.equal(counts(), '1 retrying', 'not "1 failed"');
  assert.deepEqual(states(), ['retrying']);
  assert.equal(dom.byClass('ah-status')[0].textContent, 'Retrying with another approach');
  home.event({ type: 'launch', agent: A({ id: 'a2' }) });
  assert.equal(counts(), '1 working', 'one mission, one state: never "1 working · 1 failed"');
  dom.flush(); dom.flush();
  assert.deepEqual(states(), ['working'], 'the superseded failed attempt is gone');
  assert.ok(dom.sent.some((m) => m.type === 'agent_dismiss' && m.id === 'a1'), 'and dismissed in the sidecar, so a restart does not bring it back');
  // a late update of the old attempt does not bring it back to life
  home.event({ type: 'update', agent: A({ id: 'a1', state: 'working' }) });
  dom.flush();
  assert.deepEqual(states(), ['working']);
  // the mission ends failed: the last failed attempt shows as failed, once
  home.event({ type: 'fail', agent: A({ id: 'a2', state: 'failed', reason: LONG }) });
  assert.equal(counts(), '1 retrying');
  home.mission({ phase: 'end', mission: 'm-1', status: 'failed' });
  assert.equal(counts(), '1 failed');
  assert.deepEqual(states(), ['failed']);
  // a failed row's state never goes back to working through an update
  home.event({ type: 'update', agent: A({ id: 'a2', state: 'working' }) });
  assert.deepEqual(states(), ['failed']);
  home.event({ type: 'launch', agent: A({ id: 'a1', state: 'working' }) });
  assert.deepEqual(states(), ['failed', 'working'], 'a retired id launched again is shown (it was not stuck in the retired set)');
  // the sidecar restarted: no mission runs any more, so nothing is "retrying" for ever (a reset clears every running mission)
  home.event({ type: 'fail', agent: A({ id: 'a9', step_id: 's9', state: 'failed', reason: LONG }) });
  home.mission({ phase: 'start', mission: 'm-7' });
  home.event({ type: 'fail', agent: A({ id: 'a10', mission: 'm-7', step_id: 's1', state: 'failed', reason: LONG }) });
  assert.ok(states().includes('retrying'));
  home.mission({ phase: 'reset' });
  assert.ok(!states().includes('retrying'), 'reset: retrying rows show what they are, failed');
}

const src = fs.readFileSync(new URL('../../../roamies/agent-home.js', import.meta.url), 'utf8');
assert.ok(/\.ah-row\.open \.ah-status \{[^}]*white-space: normal/.test(src), 'an open row wraps its status');
console.log('agenthomeui tests: passed');
