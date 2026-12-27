// The dashboard draws with full, partial and missing data, and the ask box is always the first thing on the page (typing depends on it).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { parseHTML } from 'linkedom';
import { bad } from '../checkup.mjs'; import { moreCards } from '../moretabs.mjs';

const read = (n) => readFileSync(new URL(n, import.meta.url), 'utf8');
const html = read('../../../panel/index.html');
assert.ok(html.indexOf('dash.js') < html.indexOf('"panel.js"'), 'dash.js loads before panel.js');
const { window, document } = parseHTML(html);
window.HTMLElement.prototype.focus = function () { document.activeElement = this; };
window.Element.prototype.getClientRects = () => []; window.Element.prototype.scrollIntoView = () => {};
const errors = [], timers = [];
const ctx = { window, document, console: { error: (...a) => errors.push(a.map(String).join(' ')), log() {} }, CSS: { escape: (s) => String(s).replace(/[^\w-]/g, '\\$&') }, navigator: { platform: 'MacIntel' }, Intl, URLSearchParams, location: { search: '' }, addEventListener() {}, requestAnimationFrame() {}, matchMedia: () => ({ matches: true }),
  fetch: async () => ({ json: async () => ({ updates: [] }) }), getComputedStyle: () => ({ fontSize: '14px' }), setInterval() {}, clearTimeout() {}, setTimeout: (fn, d) => timers.push({ fn, d }) };
vm.createContext(ctx); vm.runInContext(read('../../../panel/dash.js'), ctx);
let state; vm.runInContext(read('../../../panel/panel.js'), ctx);
const deliver = window.__panel; window.__panel = (m) => { if (m.kind === 'state') state = m.state; deliver(m); };
timers.splice(timers.findIndex((t) => t.d === 0), 1)[0].fn();

const now = Date.now(), D = 864e5, ok = (value, source = 'X') => ({ state: 'ok', at: now, source, value }), no = { state: 'not_connected' };
const goals = { goals: [{ id: 'a', title: 'Read 12 books', target: 12, done: 5 }], habits: [{ id: 'h', title: 'Stretch', today: false, week: Array(7).fill(true), streak: 7 }], reading: { today: 5, any: true, days: [] }, savings: { title: 'x', target: 10, saved: 2 }, countdown: { title: 'Exam', date: now + 3 * D }, travel: { trips: 1, places: 1, nights: 2, next: { place: 'Rome', from: now + D } } };
const none = { goals: [], habits: [], reading: { today: 0, any: false, days: [] }, savings: null, countdown: null, travel: { trips: 0, places: 0, nights: 0, next: null } };
const metric = (key) => ({ key, title: key, unit: '', series: Array(365).fill(7), last: 7, day: '2026-12-21', avg30: 7 });
const FULL = { home: { calendar: ok([{ title: 'Gym', start: now + 1e6, end: now + 2e6 }]), music: ok({ state: 'playing', track: 'T', artist: 'A' }) }, content: { channel: ok({ name: 'C', subs: 1012, views: 61234, videos: 4, week: { subs: -2, views: 40 }, latest: [{ id: 'a', title: 'What if', at: now - D, views: 1500 }, { id: 'b', title: 'New', at: null, views: null }] }), mail: ok({ unread: 2, more: false, senders: [{ name: 'D', n: 2 }], latest: [{ from: 'D', subject: 'S' }] }), files: ok([{ name: 'f', at: now }]), notes: ok([{ text: 'n', at: now }]) },
  life: { life: ok({ metrics: ['sleep', 'hrv', 'rhr', 'steps'].map(metric), workouts: { week: 1, minutes: 5, month: 2, gym: 1, recent: [] } }), problems: ['x.csv is odd'] }, money: { money: ok({ currency: 'ILS', others: [], month: '2026-12', months: [{ month: '2026-11', out: 1, in: 0 }, { month: '2026-12', out: 5, in: 1 }], recent: [{ day: '2026-12-21', name: 'S', amount: -5 }], recurring: [], upTo: '2026-12-21' }) }, goals: {} };
const NONE = { home: { calendar: no, music: no }, content: { channel: no, mail: no, files: no, notes: ok([]) }, life: { life: no, problems: [] }, money: { money: { state: 'error', note: 'odd' }, problems: [] }, goals: {} };
const push = (area, set, o = {}) => window.__panel({ kind: 'state', state: { ...state, panelTheme: 'glass', dash: { area, full: false, user: 'Inbal', weather: null, agents: 0, needs: 1, focus: null, deadlines: [{ id: '1', title: 'Rent', due: now }], goals, ...set[area], ...o } } });
const pane = () => document.getElementById('pane-home');
for (const area of ['home', 'life', 'money', 'goals']) for (const [name, set] of [['full', FULL], ['none', NONE], ['loading', {}]]) test(`${area}, ${name}`, () => {
  errors.length = 0; push(area, set, name === 'full' ? { focus: { startedAt: now - 1e5, until: now + 1e5, task: '' } } : { goals: none });
  assert.deepEqual(errors, []); assert.ok(pane().firstElementChild.classList.contains('composer')); assert.ok(pane().querySelector('.d-tile'), 'has tiles');
  assert.doesNotMatch(pane().textContent, /undefined|NaN|\[object|null/);
});
test('typing survives an update, on a screen with no quick buttons too', () => {
  push('life', FULL); const i = document.getElementById('question'); i.focus(); i.value = 'my draft'; push('life', NONE);
  assert.equal(document.getElementById('question'), i); assert.equal(i.value, 'my draft'); assert.doesNotMatch(pane().textContent, /null|undefined/);
  document.activeElement = null;
});
test('Classic: no dashboard, no leftovers', () => {
  window.__panel({ kind: 'state', state: { ...state, panelTheme: 'classic', dash: null } });
  assert.equal(document.getElementById('frame').classList.contains('glass'), false); assert.equal(document.getElementById('areas').hidden, true); assert.ok(document.getElementById('activity'));
});

test('Life: one next step at a time to connect Apple Health; Money: receipts first, the file second', () => {
  const life = (health, set = NONE) => { push('life', set, { health }); return pane().textContent; };
  assert.match(life({ made: null, at: null, phone: 'off', phones: 0 }), /Set up the phone app/); assert.doesNotMatch(life({ made: null, at: null, phone: 'on', phones: 0 }), /Make my shortcut/);
  assert.match(life({ made: null, at: null, phone: 'on', phones: 1 }), /Make my shortcut/); assert.match(life({ made: now, at: null, phone: 'on', phones: 1 }), /Add Shortcut.*run Jarvis Health.*Waiting for the first run/s);
  assert.match(life({ made: now, at: now, phone: 'on', phones: 1 }, FULL), /Your iPhone last sent its days just now/); assert.match(life({ made: null, at: null, phone: 'off', phones: 0 }, FULL), /Keep it up to date from my iPhone/);
  push('money', { money: { money: no, problems: [], receipts: 'not_connected' } }); assert.match(pane().textContent, /Read my PayPal receipts in Gmail.*Or add a file/s);
  push('money', { money: { money: no, problems: [], receipts: 'ok' } }); assert.match(pane().textContent, /No PayPal receipts/);
  push('money', { money: { money: no, problems: [], receipts: 'ok', receiptMails: 3 } }); assert.match(pane().textContent, /found 3 PayPal mails.*could not read the amounts.*Or add a file/s); assert.doesNotMatch(pane().textContent, /No PayPal receipts/);
});
test('Activity: tasks, one task, and the health check; the window setting', () => {
  errors.length = 0;
  const v = { at: now, tasks: [{ id: 't1', text: 'Find a mic', status: 'failed', source: 'schedule', at: now - 6e5, took: 95000, steps: 2 }], open: { id: 't1', result: 'Half of it.', events: [{ at: now, kind: 'error', text: 'page did not load' }] }, health: { ok: false, items: [{ status: 'warn', detail: 'Composio needs you to sign in.', fix: 'Open Connections.' }] } };
  window.__panel({ kind: 'state', state: { ...state, panelTheme: 'glass', panelGlass: 'clear', activityLog: v, dash: { area: 'home', goals: none, ...FULL.home } } });
  document.getElementById('nav-activity').click(); const p = document.getElementById('pane-activity'), press = (k, root = p) => [...root.querySelectorAll('button')].find((b) => b.dataset.k === k).click();
  assert.match(p.textContent, /Find a mic.*Did not finish, 10m ago, on a schedule/s); press('task:t1');
  assert.match(p.textContent, /took 2 min.*Half of it.*page did not load/s); press('task-back'); press('tab-check');
  assert.match(p.textContent, /1 thing needs you.*Composio needs you to sign in/s);
  document.getElementById('nav-appearance').click(); press('tab-theme', document); assert.match(document.getElementById('pane-appearance').textContent, /Frosted.*Clear.*Solid/s);
  assert.ok(document.getElementById('frame').classList.contains('native')); assert.deepEqual(errors, []);
});

test('nothing he is told floats loose: every word on a screen is in a bubble, a header or a control', () => {
  document.getElementById('nav-home').click();
  const goals2 = { ...none, savings: null };
  for (const area of ['home', 'life', 'money', 'goals']) for (const set of [FULL, NONE]) for (const extra of [{}, { goals: goals2, deadlines: [], health: { made: null, at: null, phone: 'off', phones: 0 } }]) {
    push(area, set, extra);
    const loose = []; const walk = (n) => { for (const c of n.childNodes) { if (c.nodeType === 3) { if (c.textContent.trim() && !c.parentElement.closest('.d-tile, .d-bub, .d-line, .d-tips, .d-folds, .d-warn, .usage-group, .group, h2, .d-clock, button, form')) loose.push(c.textContent); } else if (c.nodeType === 1) walk(c); } };
    assert.equal(document.getElementById('frame').dataset.area, area, 'this screen is really drawn'); walk(pane()); assert.deepEqual(loose, [], area);
  }
});
test('Home: what needs him now, each in its own bubble', () => {
  const bubs = () => [...pane().querySelectorAll('.d-bub')].map((b) => b.textContent), at = (o) => ({ ...FULL.home, calendar: ok([]), deadlines: [], ...o });
  const show = (o, commitments = []) => { window.__panel({ kind: 'state', state: { ...state, commitments, panelTheme: 'glass', dash: { area: 'home', full: false, user: 'Inbal', weather: null, agents: 0, needs: 0, focus: null, goals: none, ...at(o) } } }); return bubs(); };
  assert.deepEqual(show({}), ['Nothing due, and a clear calendar']);
  assert.deepEqual(show({ deadlines: [{ id: '1', title: 'Rent', due: now - 2 * D }] }, [{ id: 'c', text: 'Call Dana', due: now - 1e6, overdue: true }]), ['Call Danalate']);
  assert.match(show({ calendar: ok([{ title: 'Gym', start: now - 1e6, end: now + 1e6 }]) })[0], /^Gymuntil \d\d:\d\d$/);
});

test('the bar is on the left with icons only; screens he turns off leave it, and Connect shows what needs him first', () => {
  document.getElementById('nav-home').click(); push('home', FULL); const nav = document.getElementById('areas'), names = () => [...nav.querySelectorAll('button')].map((b) => b.getAttribute('aria-label')); assert.deepEqual(names(), ['Home', 'Command', 'Studio', 'Life', 'Goals', 'People', 'Calls', 'Recall', 'Brain', 'Connect', 'Chat', 'Choose screens', 'Settings']); assert.equal(nav.textContent.trim(), '');
  assert.ok(document.getElementById('frame').classList.contains('railed')); assert.equal(pane().querySelectorAll('.d-quick button').length, 4); assert.match(pane().textContent, /Just now/); assert.ok(![...pane().querySelectorAll('button')].some((b) => b.textContent === 'Show more'), 'Home shows every card at once');
  nav.querySelector('[aria-label="Choose screens"]').click(); assert.match(pane().textContent, /Your screens/); [...pane().querySelectorAll('button')].find((b) => b.textContent === 'Done').click(); assert.doesNotMatch(pane().textContent, /Your screens/);
  push('connect', { connect: { more: { cards: moreCards('connect', { checkup: { at: now, ok: 1, bad: 1, off: 0, rows: [{ id: 'g', group: 'Your apps', name: 'Gmail', state: 'ok' }, { id: 'h', group: 'Your iPhone', name: 'Hey Jarvis', ...bad('Old copy.', 'Add it again.', { label: 'Make it again', act: 'hey' }) }] } }) } } }); assert.match(pane().textContent, /Needs you.*Hey Jarvis.*Old copy.*Make it again/s); assert.match(pane().textContent, /Working.*Gmail/s);
  for (const area of ['calls', 'people', 'connect']) { push(area, { [area]: { more: { cards: moreCards(area, {}) } } }); assert.ok(pane().firstElementChild.classList.contains('composer'), area); const loose = [], walk = (n) => { for (const c of n.childNodes) { if (c.nodeType === 3) { if (c.textContent.trim() && !c.parentElement.closest('.d-tile, button, form')) loose.push(c.textContent); } else if (c.nodeType === 1) walk(c); } }; walk(pane()); assert.deepEqual(loose, [], area); }
  push('home', FULL); assert.equal(errors.length, 0, errors[0]);
});
