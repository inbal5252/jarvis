// Fix A items 5, 6, 8, 9: quit_app and focus_app say "done" only after checking; the act_in_app search step finds the search field (or Cmd+F with a
// focused field) and reads the result back, with an honest failure; open can reveal a file; a blank capture is retried once and reported.
// Against fake osascript and a fake hands helper (the real Mac behaviour is listed as unverified in the report).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'actapps-test-'));
const SF = path.join(dir, 'state.json'), LOG = path.join(dir, 'calls.jsonl'), fake = path.join(dir, 'hands.mjs');
fs.writeFileSync(fake, `import fs from 'node:fs';
const a = process.argv.slice(2), SF = ${JSON.stringify(SF)}, LOG = ${JSON.stringify(LOG)};
fs.appendFileSync(LOG, JSON.stringify(a) + '\\n');
const st = JSON.parse(fs.readFileSync(SF, 'utf8'));
const save = () => fs.writeFileSync(SF, JSON.stringify(st));
const win = { id: 7, app: 'Dictionary', title: st.title ?? 'Dictionary', bounds: [0, 0, 1000, 800] };
const ctl = () => { const c = []; if (st.searchField) c.push({ id: 3, role: 'search field', label: '', value: st.query ?? '' }); if (st.cmdfFocus && st.cmdfPressed) c.push({ id: 4, role: 'text field', label: st.cmdfLabel ?? 'Find', value: st.query ?? '', focused: true }); return c; };
if (a[0] === 'locate') { console.log(JSON.stringify({ ok: true, window: win })); process.exit(0); }
if (a[0] === 'ui') { console.log(JSON.stringify({ ok: true, window: win, controls: ctl(), texts: st.query && !st.noResult ? ['human: a person', st.query] : [] })); process.exit(0); }
if (a[0] === 'capture') {
  st.captures = (st.captures ?? 0) + 1; save();
  fs.writeFileSync(a[1], Buffer.alloc(st.captures <= (st.blankFor ?? 0) ? 400 : 80000, 1));
  console.log(JSON.stringify({ ok: true, window: win, pixels: [1568, 980], bounds: win.bounds })); process.exit(0);
}
if (a[0] === 'act') {
  const plan = JSON.parse(a[1]);
  for (const s of plan.steps) {
    if (s.do === 'key' && s.key === 'cmd+f') st.cmdfPressed = true;
    if (s.do === 'fill') st.query = s.text;
  }
  save(); console.log(JSON.stringify({ ok: true, done: plan.steps.map((s) => s.do), window: win })); process.exit(0);
}
console.log(JSON.stringify({ ok: true, window: win }));
`);
process.env.ROAMIES_HANDS = fake;
process.env.HYPRLAND_INSTANCE_SIGNATURE ||= 'test';
const { createTools } = await import('../tools.mjs');
const A = await import('../actions.mjs');
Object.assign(A.timing, { settle: 0, quitMs: 200, focusMs: 200, launchMs: 200, every: 10, focusEvery: 10, shotSettle: 5, blankRetry: 5, confirmMs: 10 });

const state = (o = {}) => fs.writeFileSync(SF, JSON.stringify(o));
const calls = () => (fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const acts = () => calls().filter((c) => c[0] === 'act').map((c) => JSON.parse(c[1]));
function make(answer = 'Allow', skipAllow = false) {
  const asked = [];
  const { tools } = createTools({ allowActions: () => true, ui: () => {}, ask: async (q) => { asked.push(q); return answer; }, openUrl: async () => {}, onCommitments: async () => {}, showList: async () => {}, fmtWhen: String, commitmentsText: () => '', userName: 'Test', skipAllow: () => skipAllow, instinctCtx: () => ({ missionId: 'chat', unattended: false }) });
  return { tools, asked, tool: (n) => tools.find((t) => t.name === n) };
}

// ---- a fake process table behind osascript ----
function fakeMac({ running = [], front = '', stubborn = [], frontAfter = 0, killable = true, bundles = {} } = {}) {
  const t = { running: new Set(running), front, stubborn: new Set(stubborn), polls: 0, log: [], activates: 0, bundles, frontPid: 4242 };
  const bundleOf = (n) => bundles[n] ?? `com.fake.${String(n).toLowerCase().replace(/[^a-z0-9]/g, '')}`;
  A.appctl.supported = () => true;
  A.appctl.osascript = async (script) => {
    t.log.push(script);
    let m;
    if ((m = /^application "(.+)" is running$/.exec(script))) return String(t.running.has(m[1]));
    if ((m = /^tell application "(.+)" to quit$/.exec(script))) { if (!t.stubborn.has(m[1])) t.running.delete(m[1]); return ''; }
    if ((m = /^tell application "(.+)" to activate$/.exec(script))) { t.activates++; t.running.add(m[1]); t.pending = m[1]; return ''; }
    if ((m = /^id of application "(.+)"$/.exec(script))) return bundleOf(m[1]);
    if (/first application process whose frontmost is true/.test(script)) { if (t.pending && ++t.polls > frontAfter) { t.front = t.pending; t.pending = null; } return [t.front, bundleOf(t.front), t.frontPid].join('\t'); }
    if ((m = /frontmost of application process "(.+)"/.exec(script))) return String(t.front === m[1]);
    throw new Error('unexpected script ' + script);
  };
  A.appctl.force = async (name) => { if (killable) t.running.delete(name); return killable; };
  return t;
}

// ---- quit_app ----
{
  const t = fakeMac({ running: ['System Settings'] }), m = make();
  const r = await m.tool('quit_app').execute({ app: 'System Settings' }, {});
  assert.match(r, /has quit: checked, it is no longer running/);
  assert.ok(!t.running.has('System Settings'));
  assert.equal(m.asked.length, 0, 'a plain quit asks nothing');
  assert.match(await m.tool('quit_app').execute({ app: 'System Settings' }, {}), /was not running/);
}
{ // the app ignores the quit: never "quit"; force quit asks first
  const t = fakeMac({ running: ['Stubborn'], stubborn: ['Stubborn'] }), m = make();
  const r = await m.tool('quit_app').execute({ app: 'Stubborn' }, {});
  assert.match(r, /still running after 0 seconds|still running after \d+ seconds/);
  assert.match(r, /Nothing was force quit/);
  assert.equal(m.asked.length, 0);
  const f = await m.tool('quit_app').execute({ app: 'Stubborn', force: true }, {});
  assert.equal(m.asked.length, 1);
  assert.match(m.asked[0].placeholder, /^Force quit Stubborn\?/);
  assert.match(f, /Force quit Stubborn: checked, it is no longer running/);
  const no = make(null);
  fakeMac({ running: ['Stubborn'], stubborn: ['Stubborn'] });
  assert.match(await no.tool('quit_app').execute({ app: 'Stubborn', force: true }, {}), /said no, so Stubborn was not force quit/);
  fakeMac({ running: ['Zombie'], stubborn: ['Zombie'], killable: false });
  assert.match(await make().tool('quit_app').execute({ app: 'Zombie', force: true }, {}), /STILL running after a force quit/);
}
{ // names that are not plain app names, and Jarvis himself
  fakeMac({ running: [] }); const m = make();
  assert.match(await m.tool('quit_app').execute({ app: 'X" to quit\n do shell script "rm' }, {}), /not an app name I can quit/);
  assert.match(await m.tool('quit_app').execute({ app: 'Roamies' }, {}), /won't quit Roamies/);
  assert.match(await m.tool('quit_app').execute({ app: '../../etc' }, {}), /not an app name/);
}
{ // I7: system processes are refused (no osascript, no kill); force quit asks even when Allow prompts are skipped
  const t = fakeMac({ running: ['loginwindow', 'Stubborn'], stubborn: ['Stubborn'] }), m = make('Allow', true);
  for (const force of [false, true]) {
    t.log.length = 0;
    assert.match(await m.tool('quit_app').execute({ app: 'loginwindow', force }, {}), /won't quit loginwindow/);
    assert.equal(t.log.length, 0, 'nothing was even asked of the system');
  }
  assert.match(await m.tool('quit_app').execute({ app: 'Finder', force: true }, {}), /won't quit Finder/);
  m.asked.length = 0;
  const f = await m.tool('quit_app').execute({ app: 'Stubborn', force: true }, {});
  assert.equal(m.asked.length, 1, 'a force quit asks even with Skip Allow prompts on');
  assert.ok(m.asked[0].always);
  assert.match(f, /Force quit Stubborn: checked/);
}
// ---- focus_app ----
{
  const t = fakeMac({ running: ['Spotify', 'Notes'], front: 'Notes', frontAfter: 2 }), m = make();
  assert.match(await m.tool('focus_app').execute({ app: 'Spotify' }, {}), /Spotify is in front now: checked/);
}
{ // never in front within the wait: says what was checked and what is in front, never "failed", never "call again", never "monitoring"
  const t = fakeMac({ running: ['Notes'], front: 'Notes', frontAfter: 9999 });
  const r = await make().tool('focus_app').execute({ app: 'Spotify' }, {});
  assert.match(r, /could not confirm Spotify is in front \(front app: Notes\)/);
  assert.match(r, /cannot watch anything in the background/);
  assert.doesNotMatch(r, /is in front now|call focus_app again|wait a moment|still launching|initializing/i);
  assert.equal(t.activates, 1, 'one activate, no retry loop');
}
{ // D4: checked by bundle id: a helper process of the same app in front is the app in front
  fakeMac({ running: ['Spotify'], front: 'Notes', frontAfter: 0, bundles: { 'Spotify Helper': 'com.fake.spotify', Spotify: 'com.fake.spotify' } });
  A.appctl.osascript = ((orig) => async (script) => { const r = await orig(script); return /first application process whose frontmost/.test(script) && r.startsWith('Spotify\t') ? r.replace(/^Spotify/, 'Spotify Helper') : r; })(A.appctl.osascript);
  const r = await A.focusApp('Spotify');
  assert.equal(r.state, 'front'); assert.equal(r.front, 'Spotify Helper');
}
{ // D4: Roamies' own overlay in front is reported by name, not called a failure
  fakeMac({ running: ['Spotify', 'Roamies'], front: 'Roamies', frontAfter: 9999 });
  const r = await make().tool('focus_app').execute({ app: 'Spotify' }, {});
  assert.match(r, /front app: Roamies/);
}
{ // D4: the poll is short: a never-front app returns within about focusMs plus a poll, with one activate
  const t = fakeMac({ running: ['Spotify'], front: 'Notes', frontAfter: 9999 });
  const t0 = Date.now(); await A.focusApp('Spotify');
  assert.ok(Date.now() - t0 < A.timing.focusMs + 3000, 'bounded by timing.focusMs'); assert.equal(t.activates, 1);
}
{ // D5: waitRunning wants two positive checks apart; the process dying between them re-issues open once
  let seq = [true, false, true, true], reopened = 0, checks = 0, def = true;
  A.appctl.osascript = async (script) => { if (/is running$/.test(script)) { checks++; return String(seq.length ? seq.shift() : def); } throw new Error('x'); };
  assert.equal(await A.waitRunning('Spotify', { reopen: async () => { reopened++; } }), true);
  assert.equal(reopened, 1, 'open was issued again once');
  seq = [true, true]; reopened = 0; checks = 0;
  assert.equal(await A.waitRunning('Spotify', { reopen: async () => { reopened++; } }), true);
  assert.equal(reopened, 0); assert.equal(checks, 2, 'two positive checks');
  seq = [true, false]; def = false; reopened = 0;
  assert.equal(await A.waitRunning('Spotify', { reopen: async () => { reopened++; } }), false, 'a process that keeps dying is not "opened"');
  assert.equal(reopened, 1, 'only once');
  // M4: a cold start (the app was not running when open was called) needs one look, no second wait, no reopen
  seq = [true]; def = true; reopened = 0; checks = 0;
  assert.equal(await A.waitRunning('Spotify', { reopen: async () => { reopened++; }, confirm: false }), true);
  assert.equal(checks, 1); assert.equal(reopened, 0);
}
assert.deepEqual(A.macOpenArgs({ isUrl: false, isPath: true, reveal: false, target: '-x.md', expanded: '-x.md' }), ['-a', 'TextEdit', './-x.md'], 'a path starting with a dash is never read as an option');

{ // M1: exact name only: "Notes" is not "Sticky Notes"; the near match is reported and he is asked
  fakeMac({ running: ['Notes', 'Sticky Notes'], front: 'Sticky Notes', frontAfter: 9999 });
  const r = await make().tool('focus_app').execute({ app: 'Notes' }, {});
  assert.doesNotMatch(r, /is in front now/);
  assert.match(r, /"Sticky Notes" is in front, not "Notes"[\s\S]*Which one/);
  fakeMac({ running: ['Notes'], front: 'Notes' });
  assert.match(await make().tool('focus_app').execute({ app: 'notes' }, {}), /in front now: checked/, 'case-insensitive exact');
}
// ---- open: a Finder reveal and "running" waits ----
assert.deepEqual(A.macOpenArgs({ isUrl: false, isPath: true, reveal: true, target: '~/Desktop/hi.txt', expanded: '/Users/x/Desktop/hi.txt' }), ['-R', '/Users/x/Desktop/hi.txt']);
assert.deepEqual(A.macOpenArgs({ isUrl: false, isPath: true, reveal: false, target: 'p', expanded: '/p' }), ['/p']);
assert.deepEqual(A.macOpenArgs({ isUrl: true, isPath: false, app: 'Safari', target: 'https://x.y' }), ['-a', 'Safari', 'https://x.y']);
assert.deepEqual(A.macOpenArgs({ isUrl: false, isPath: false, target: 'Spotify' }), ['-a', 'Spotify']);
{
  fakeMac({ running: [] });
  assert.equal(await A.waitRunning('Ghost'), false, 'an app that never starts is not "opened"');
  const t = fakeMac({ running: [] }); setTimeout(() => t.running.add('Late'), 60);
  assert.equal(await A.waitRunning('Late'), true);
}

// ---- the search step ----
{ // the app's search field, with no label at all
  state({ searchField: true }); fs.writeFileSync(LOG, '');
  const m = make();
  const r = await m.tool('act_in_app').execute({ target: 'Dictionary', steps: [{ do: 'search', text: 'human' }] }, {});
  const plan = acts()[0];
  assert.deepEqual(plan.steps, [{ do: 'fill', id: 3, text: 'human' }, { do: 'key', key: 'return' }]);
  assert.match(r, /Searched Dictionary for "human" \(via its search field\)\. The window now shows the query/);
  assert.match(r, /What the window shows: human: a person/);
}
{ // no search field: Cmd+F, and it types only into the field that took the focus
  state({ cmdfFocus: true }); fs.writeFileSync(LOG, '');
  const r = await make().tool('act_in_app').execute({ target: 'Dictionary', steps: [{ do: 'search', text: 'tree' }] }, {});
  const p = acts();
  assert.equal(p[0].steps[0].key, 'cmd+f');
  assert.deepEqual(p[1].steps, [{ do: 'fill', id: 4, text: 'tree' }, { do: 'key', key: 'return' }]);
  assert.match(r, /via Cmd\+F/);
}
{ // nothing takes the focus: honest failure, no typing, no Return
  state({}); fs.writeFileSync(LOG, '');
  const r = await make().tool('act_in_app').execute({ target: 'Dictionary', steps: [{ do: 'search', text: 'tree' }] }, {});
  assert.match(r, /I could not search Dictionary for "tree"\. I tried: Cmd\+F\. What failed: no search field took the focus after Cmd\+F/);
  assert.ok(!acts().some((p) => p.steps.some((s) => s.do === 'fill' || s.key === 'return')), 'nothing typed, nothing submitted');
}
{ // I6: Cmd+F leaves a compose field focused (a chat box): it is not a search field, so nothing is typed and Return is never pressed
  state({ cmdfFocus: true, cmdfLabel: 'Message' }); fs.writeFileSync(LOG, '');
  const r = await make().tool('act_in_app').execute({ target: 'Dictionary', steps: [{ do: 'search', text: 'tree' }] }, {});
  assert.match(r, /no search field took the focus after Cmd\+F/);
  assert.ok(!acts().some((p) => p.steps.some((s) => s.do === 'fill' || s.key === 'return')), 'no typing, no Return');
}
{ // the field was filled but the window does not show the result: not claimed
  state({ searchField: true, noResult: true });
  const r = await make().tool('act_in_app').execute({ target: 'Dictionary', steps: [{ do: 'search', text: 'zzz' }] }, {});
  assert.match(r, /\bThe window now shows the query|have not confirmed the search ran/);
}
{ // private apps and card numbers are refused
  state({ searchField: true });
  const m = make();
  assert.match(await m.tool('act_in_app').execute({ target: '1Password', steps: [{ do: 'search', text: 'bank' }] }, {}), /won't search in/);
  assert.match(await m.tool('act_in_app').execute({ target: 'Dictionary', steps: [{ do: 'search', text: '4242 4242 4242 4242' }] }, {}), /card or ID number/);
}

// ---- screenshots: a flat capture is retried once, then reported ----
{
  state({ blankFor: 1 }); fs.writeFileSync(LOG, '');
  const r = await make().tool('take_screenshot').execute({ target: 'front' }, {});
  assert.equal(calls().filter((c) => c[0] === 'capture').length, 2, 'retried once');
  assert.doesNotMatch(r.content[0].text, /empty or flat/);
}
{
  state({ blankFor: 5 }); fs.writeFileSync(LOG, '');
  const r = await make().tool('take_screenshot').execute({ target: 'front' }, {});
  assert.equal(calls().filter((c) => c[0] === 'capture').length, 2, 'only once more');
  assert.match(r.content[0].text, /empty or flat even after a second try[\s\S]*never describe contents/);
}
{ // a normal capture: one capture, no note; the window is read twice to see it has settled
  state({}); fs.writeFileSync(LOG, '');
  const r = await make().tool('take_screenshot').execute({ target: 'front' }, {});
  assert.equal(calls().filter((c) => c[0] === 'capture').length, 1);
  assert.ok(calls().filter((c) => c[0] === 'locate').length >= 2);
  assert.doesNotMatch(r.content[0].text, /empty or flat/);
}
assert.equal(A.isBlankShot(400, [1568, 980]), true);
assert.equal(A.isBlankShot(80000, [1568, 980]), false);
assert.equal(A.isBlankShot(0, [1568, 980]), false, 'unknown size is never called blank');
console.log('actions apps tests: passed');
