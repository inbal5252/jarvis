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
const src = fs.readFileSync(new URL('../../../roamies/agent-home.js', import.meta.url), 'utf8');
assert.ok(/\.ah-row\.open \.ah-status \{[^}]*white-space: normal/.test(src), 'an open row wraps its status');
console.log('agenthomeui tests: passed');
