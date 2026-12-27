import assert from 'node:assert/strict';
import { createLeaveNow, createRouter, goable, parseLeave, wazeUrl } from '../leavenow.mjs';
import { parseEvents } from '../proactive.mjs';
import { createCallMe, RING } from '../callme.mjs';

const at = (h, m = 0) => new Date(2026, 11, 27, h, m).getTime();
let t = at(12); const now = () => t;
const home = { lat: 32.08, lon: 34.78 };
const ev = [{ id: 'a', title: 'Dentist', start: at(15), location: 'Weizmann 6, Tel Aviv' }, { id: 'b', title: 'Sync', start: at(16), location: 'https://zoom.us/j/1' }, { id: 'c', title: 'Coffee', start: at(17), location: 'Dizengoff 50' }];
let here = null; const sent = [], rung = [], logs = [];
const leave = createLeaveNow({ now, events: async () => ({ state: 'ok', events: ev }), where: () => ({ here, home }), route: async ({ to, mode }) => ({ minutes: mode === 'bus' ? 48 : 30, traffic: false, metres: to === 'Dizengoff 50' && here ? 100 : 5000 }),
  notify: (x) => sent.push(x), ring: (x) => (rung.push(x), true), away: () => true, log: (...a) => logs.push(a) });

assert.ok(goable(ev[0]) && !goable(ev[1]) && !goable({ title: 'x' }));
assert.equal(parseLeave('When should I leave for the dentist?').what, 'dentist');
assert.equal(parseLeave('I’m taking the bus').mode, 'bus');
assert.equal(parseLeave('leave me alone'), null);
assert.ok(wazeUrl('רחוב ויצמן 6 תל אביב '.repeat(5)).length <= 200);
assert.equal(parseEvents({ items: [{ id: '1', summary: 'x', start: { dateTime: '2026-12-27T15:00:00Z' }, location: 'Here 1', description: 'bring card' }] })[0].location, 'Here 1');

assert.match(await leave.answer(parseLeave('when should I leave for the dentist')), /^Leave at 14:20 for Dentist at 15:00: about 30 min driving, without live traffic, from home/);
await leave.tick(); assert.equal(sent.length, 0); // too early
t = at(14, 20); await leave.tick(); await leave.tick();
assert.equal(sent.length, 1); assert.match(sent[0].title, /^Leave now for Dentist — about 30 min$/); assert.match(sent[0].url, /^https:\/\/waze\.com\/ul\?q=Weizmann.*navigate=yes$/);
assert.equal(rung.length, 1); // first of the day, away
assert.ok(!JSON.stringify(logs).includes('Weizmann'));
here = { lat: 32.1, lon: 34.8, at: at(16, 15) }; t = at(16, 30); await leave.tick(); assert.equal(sent.length, 1); // already there
here = null; await leave.tick(); assert.equal(sent.length, 2); assert.equal(rung.length, 1); // not important: no call
assert.match(await leave.answer({ kind: 'mode', mode: 'bus' }), /by bus/);
t = at(12); assert.match(await leave.answer({ kind: 'when', what: 'dentist', day: null }), /rough guess/);

// Free services: no connection → OpenStreetMap, 20% plus 5 minutes; cached; Google when connected.
let calls = 0;
const fetchImpl = async (u) => { calls++; return { ok: true, json: async () => (u.includes('nominatim') ? [{ lat: '32.10', lon: '34.80' }] : { routes: [{ duration: 1000 }] }) }; };
const free = createRouter({ fetchImpl, now });
assert.deepEqual({ ...(await free({ from: home, to: 'x', mode: 'drive' })), metres: 0 }, { minutes: 25, traffic: false, metres: 0 });
await free({ from: home, to: 'x', mode: 'drive' }); assert.equal(calls, 2);
const mcp = { status: () => [{ name: 'composio', enabled: true }], tool: async () => ({ execute: async () => JSON.stringify({ data: { results: [{ response: { data: { routes: [{ duration: '1200s', distanceMeters: 8000 }] } } }] } }) }) };
assert.deepEqual(await createRouter({ mcp, fetchImpl, now })({ from: home, to: 'y' }), { minutes: 20, traffic: true, metres: 8000 });

// The call keeps the call rules: quiet time, night, the day's limit.
t = at(14); let still = null; const config = {}; const pushes = [];
const callMe = createCallMe({ config, push: async (x) => (pushes.push(x), 1), speak: async () => {}, idle: async () => 0, away: () => true, still0: () => still, now });
still = { until: at(15) }; assert.equal(await callMe.urgent({ why: 'w', line: 'l' }), false);
still = null; t = at(23); assert.equal(await callMe.urgent({ why: 'w', line: 'l' }), false);
t = at(14); config.callDay = { day: 'x', n: 0 }; assert.equal(await callMe.urgent({ why: 'w', line: 'l' }), true); await callMe.act({ id: callMe.view().ring.id, do: 'decline' });
t = at(14, 1); assert.equal(await callMe.urgent({ why: 'w', line: 'l' }), false); // too soon after the last
assert.ok(RING.perDay);
console.log('leavenow ok'); process.exit(0);
