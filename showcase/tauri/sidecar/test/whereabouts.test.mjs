// His location from Jarvis Companion (whereabouts.mjs): the key, presence, place reminders, and no location in any log.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createPresence, parsePresence } from '../presence.mjs';
import { createMobile } from '../mobile.mjs';
import { todaysWeather } from '../weather.mjs';

const dir = mkdtempSync(path.join(os.tmpdir(), 'where-')), config = {}, logs = [], reminded = [];
let t = new Date('2026-12-25T10:00:00').getTime();
const p = createPresence({ config, dir, now: () => t, log: (k, d) => logs.push([k, d]), remind: async (x) => { reminded.push(x); } });
const HOME = { lat: 32.0853, lon: 34.7818 }, FAR = { lat: 32.794, lon: 34.989 };
const post0 = (event, at = HOME, extra = {}) => p.where.receive({ ...at, accuracy: 30, at: new Date(t).toISOString(), event, home: HOME, ...extra });

assert.deepEqual(parsePresence('Jarvis, remind me to buy milk when I leave home'), { kind: 'placeRemind', text: 'buy milk', on: 'leave' });
assert.deepEqual(parsePresence('when I get home, remind me to feed the cat'), { kind: 'placeRemind', text: 'feed the cat', on: 'arrive' });
assert.deepEqual(parsePresence('remind me when I come home to water the plants'), { kind: 'placeRemind', text: 'water the plants', on: 'arrive' });
assert.equal(parsePresence('remind me to buy milk at 5'), null);
assert.match(p.run(parsePresence('where am i')), /don’t have your location/);
p.run(parsePresence('remind me to buy milk when i leave home')); p.run(parsePresence('remind me to feed the cat when i get home'));

assert.equal(post0('left_home', FAR, { area: 'Haifa' }).ok, true);
assert.equal(p.away(), true); assert.equal(config.away.by, 'location'); assert.deepEqual(reminded, ['buy milk']);
assert.match(p.run(parsePresence('where am I')), /You are in Haifa/);
assert.match(p.run(parsePresence('how far am I from home')), /About \d+ kilometres from home/);
assert.deepEqual(p.where.awaySpot(), { lat: 32.8, lon: 35 });
let asked = ''; await todaysWeather('32.08,34.78', { fetchImpl: async (u) => { asked = u; return { ok: false }; } });
assert.match(asked, /latitude=32\.8&longitude=35&/);
t += 60000; post0('arrived_home');
assert.equal(p.away(), false); assert.deepEqual(reminded, ['buy milk', 'feed the cat']); assert.equal(p.where.awaySpot(), null);
assert.equal(p.where.events().length, 2);
p.run(parsePresence('remind me to sleep when i get home')); t += 1000; post0('arrived_home'); assert.equal(reminded.length, 2, 'already home: nothing fires');
assert.equal(p.where.receive({ lat: 999, lon: 0, at: t, event: 'moved' }).ok, false);
assert.equal(p.where.receive({ ...HOME, at: t, event: 'other' }).ok, false);

// only the latest place is kept
const kept = JSON.parse(readFileSync(path.join(dir, 'whereabouts.json'), 'utf8'));
assert.equal(kept.latest.lat, HOME.lat); assert.ok(!JSON.stringify(kept).includes(String(FAR.lat)));
t += 864e5; post0('moved'); assert.equal(p.where.events().length, 0);

// the route: the health key, or nothing
const cfg = {}, m = createMobile({ getConfig: () => cfg, setConfig: (x) => Object.assign(cfg, x), pages: { '/': ['text/html', 'x'] }, port: 0, health: { allowed: (h) => h === 'Bearer good' }, log: (...a) => logs.push(a), channel: () => ({}),
  tailscale: { host: async () => ({ state: 'ok', name: 'm.ts.net' }), serve: async () => ({ ok: true, https: 443 }), stop: async () => ({ ok: true }) } });
await m.start();
const send = async (auth, body) => (await fetch(`http://127.0.0.1:${m.port}/api/whereabouts`, { method: 'POST', headers: { authorization: auth }, body })).status;
const good = JSON.stringify({ lat: 31.771, lon: 35.213, at: new Date(t).toISOString(), event: 'moved' });
assert.equal(await send('Bearer bad', good), 401); assert.equal(await send('Bearer good', '{'), 400); assert.equal(await send('Bearer good', good), 200);
await m.stop();

const seen = JSON.stringify(logs);
for (const secret of ['32.0', '32.7', '31.77', '35.2', '34.7', 'Haifa', 'milk']) assert.ok(!seen.includes(secret), `no ${secret} in the log`);
rmSync(dir, { recursive: true, force: true });
console.log('whereabouts: ok');
