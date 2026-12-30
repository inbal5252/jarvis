// The self-test (30 Dec): each check typed as Inbal would, judged by what happened, and a report. Run: npm test
import assert from 'node:assert/strict';
import { createSelfTest, selfChecks, SELFTEST_START, SELFTEST_STOP } from '../selftest.mjs';

assert.ok(SELFTEST_START.test('Run the self-test')); assert.deepEqual(SELFTEST_START.exec('run the self test at 1 am').slice(1, 4), ['1', undefined, 'am']);
assert.ok(SELFTEST_STOP.test('stop the self-test')); assert.ok(!SELFTEST_START.test('run the tests on my project'));
assert.ok(selfChecks().length >= 12);
for (const c of selfChecks()) assert.ok(!/\b(?:send|email|buy|order|delete|post)\b/i.test(c.ask) || /delete me/.test(c.ask), `${c.id} must not send, buy or delete`);

// A pretend Mac where everything works except the YouTube tab, which never closes.
let st; const sent = [], files = new Map(); let report = null, told = null;
const d = {
  pollMs: 1, pauseMs: 1, scale: 0.001, now: (() => { let t = Date.now(); return () => (t += 1000); })(),
  send: async (t) => {
    sent.push(t); const ev = (k, v) => st.observe(k, v);
    if (/Circle the AC/.test(t)) ev('tool_done', { result: 'Drew p1 ring “All Clear”' });
    if (/Watch and act|Selfcheck$/.test(t)) setTimeout(() => ev('say_text', { text: 'Time to check your totals.' }), 5);
    if (/Go mode/.test(t)) ev('say_text', { text: 'Goal mode is on for 30 minutes.' });
    if (/Second opinion/.test(t)) files.set('Documents/Jarvis', { name: 'Second opinion.txt', mtimeMs: d.now(), size: 5000 });
    if (/3D model|rocket/.test(t)) files.set('Roamies/Models', { name: 'Saturn.usdz', mtimeMs: d.now(), size: 50000 });
    if (/motion/.test(t)) files.set('Roamies/Videos', { name: 'Look.mp4', mtimeMs: d.now(), size: 90000 });
    if (/stargazing/.test(t)) ev('big_job', { step: 'start' });
  },
  running: async () => true, quit: async () => {}, openApp: async () => {}, openUrl: async () => {},
  front: async () => ({ app: 'Google Chrome', title: 'Jarvis self-test delete me - Google Docs' }),
  files: async (dir) => (files.has(dir) ? [files.get(dir)] : []),
  config: () => ({ geminiBackupSaved: false }), writeReport: async (t) => { report = t; return '/tmp/r.txt'; }, tell: (l) => { told = l; }, log: () => {}, awake: () => {},
};
st = createSelfTest(d);
// The key check passes with no second key saved only if he says so.
const orig = d.send; d.send = async (t) => { await orig(t); if (/second Gemini key/.test(t)) st.observe('say_text', { text: 'You haven’t saved a second Gemini key yet.' }); };
assert.match(st.start(), /Starting the self-test now/);
for (let i = 0; i < 400 && !told; i++) await new Promise((r) => setTimeout(r, 50));
assert.ok(told, 'it finished'); assert.match(told, /passed/);
assert.match(report, /FAIL  Extreme focus closes YouTube/, 'the one that did not happen fails');
assert.match(report, /PASS  Open Calculator/); assert.match(report, /PASS  Rename a Google Doc/);
assert.match(report, /Not checked here \(needs you\)/);
assert.equal(st.running(), false);
console.log('selftest ok');
process.exit(0);
