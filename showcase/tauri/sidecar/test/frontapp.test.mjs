// From five days of logs: focus_app was never confirmed (System Events is refused on his Mac), and 42 of 66 opened links were "not verified".
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { appctl, focusApp, frontInfo, sameSite, siteOf, timing } from '../actions.mjs';
Object.assign(timing, { focusMs: 30, focusEvery: 5, launchMs: 20, every: 5, confirmMs: 1 });
const asked = []; let front = 'Google Chrome', opened = 0;
appctl.osascript = async (s) => { asked.push(s); if (/System Events/.test(s)) throw new Error('Not authorized to send Apple events to System Events. (-1743)'); if (/is running/.test(s)) return 'true'; if (/^id of/.test(s)) return 'com.apple.Notes'; if (/activate/.test(s)) { if (front !== 'stuck') front = 'Notes'; return ''; } return ''; };
appctl.open = async () => { opened++; front = 'Notes'; return true; };
appctl.front = async () => ({ app: front, bundle: front === 'Notes' ? 'com.apple.Notes' : 'x' });
assert.deepEqual(await frontInfo(), { name: 'Google Chrome', bundle: 'x', pid: null });
let r = await focusApp('Notes'); assert.equal(r.state, 'front'); assert.equal(r.front, 'Notes'); assert.equal(opened, 0); assert.ok(!asked.some((s) => /System Events/.test(s)), 'System Events is never asked');
front = 'stuck'; r = await focusApp('Notes'); assert.equal(r.state, 'front'); assert.equal(opened, 1, 'macOS ignored the request: opened as from the Dock');
front = 'stuck'; appctl.open = async () => false; r = await focusApp('Notes'); assert.equal(r.state, 'not_front'); assert.equal(r.front, 'stuck', 'an honest no, with what is in front');
assert.equal(siteOf('Google Docs'), 'https://docs.google.com'); assert.equal(siteOf('the YouTube app'), 'https://www.youtube.com'); assert.equal(siteOf('Notes'), null); assert.equal(siteOf(''), null);
assert.ok(sameSite('https://www.amazon.com/x', 'https://amazon.com/dp/1') && sameSite('https://docs.google.com/document/u/0/', 'https://docs.google.com') && !sameSite('https://accounts.google.com/x', 'https://docs.google.com') && !sameSite('', 'https://a.b'));
const src = fs.readFileSync(new URL('../integrations.mjs', import.meta.url), 'utf8'); assert.ok(!/System Events" to return \(exists process "Spotify"/.test(src));
console.log('frontapp ok');
