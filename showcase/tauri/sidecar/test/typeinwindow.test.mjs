// type_in_window: fills one named field in another app, after an always-ask yes, never submits. Run against a fake hands helper
// (the real window typing needs the Mac). Covers: no yes, password-like fields and private apps, submit, not found, ambiguous,
// unattended hold, and one yes covering one fill.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'typein-test-'));
const log = path.join(dir, 'calls.jsonl'), fake = path.join(dir, 'hands.mjs');
fs.writeFileSync(fake, `import fs from 'node:fs'; const a = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(a) + '\\n');
const win = { id: 7, app: 'Notes', title: 'x', bounds: [0, 0, 800, 600] };
let o = { ok: true, window: win };
const app = a[0] === 'act' ? ({ 55: 'Crowded', 56: 'Pwd', 57: 'Opaque' })[JSON.parse(a[1]).window] ?? JSON.parse(a[1]).app : String(a[1] ?? '').replace(/^app:/, '');
const C = (role, label) => ({ id: 1, role, label });
const qf = ${JSON.stringify(path.join(dir, 'queue.json'))};
if (a[0] === 'ui' && fs.existsSync(qf)) { const q = JSON.parse(fs.readFileSync(qf, 'utf8')); if (q.length) { const r = q.length > 1 ? q.shift() : q[0]; fs.writeFileSync(qf, JSON.stringify(q)); console.log(JSON.stringify({ ok: true, texts: [], ...r })); process.exit(0); } }
if (a[0] === 'ui') o = { ok: true, window: win, texts: [], controls: app === 'Opaque' || app === 'Crowded' ? [] : [C('text field', 'Subject'), C('text field', 'Email address'), C('text field', 'Email subject line'), C('password field', 'Password'), C('button', 'Send'), C('text field', 'Search')] };
if (a[0] === 'act') o = app === 'Opaque' ? { ok: false, error: 'Step 1: field "Nope" not found.' } : app === 'Pwd' ? { ok: false, error: 'Step 1: "Subject" is a password field, and this fill never types into those.' } : app === 'Crowded' ? { ok: false, error: 'Step 1: more than one field matches "Name".' } : { ok: true, done: JSON.parse(a[1]).steps.map((s) => s.do), window: win };
console.log(JSON.stringify(o));
`);
process.env.ROAMIES_HANDS = fake;
process.env.HYPRLAND_INSTANCE_SIGNATURE ||= 'test';
const { createTools } = await import('../tools.mjs');
const noop = async () => {};
const calls = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const acts = () => calls().filter((c) => c[0] === 'act');
function make(o = {}) {
  const { unattended = false, skipAllow = false } = o, answer = 'answer' in o ? o.answer : 'Allow';
  const asked = [];
  const { tools } = createTools({ allowActions: () => true, ui: () => {}, ask: async (o) => { asked.push(o); return answer; }, openUrl: noop, onCommitments: noop, showList: noop, fmtWhen: String, commitmentsText: () => '', userName: 'Test', skipAllow: () => skipAllow, instinctCtx: () => ({ missionId: 'chat', unattended }) });
  return { tool: tools.find((t) => t.name === 'type_in_window'), asked };
}
assert.ok(make().tool, 'type_in_window is a tool');
const go = (m, args) => m.tool.execute({ app: 'Mail', field: 'Subject', text: 'Hello there', ...args }, {});

// A yes: it asks once, naming app, field and the exact text, then fills (a fill step only: no key, no click, no submit).
{
  const m = make(); fs.writeFileSync(log, '');
  const r = await go(m, { field: 'Subject' });
  assert.match(r, /Typed it into "Subject" in Mail\. I did not submit it\./);
  assert.equal(m.asked.length, 1);
  assert.ok(m.asked[0].always, 'an always-ask');
  for (const part of ['Mail', '"Subject"', '"Hello there"']) assert.ok(m.asked[0].placeholder.includes(part), part);
  const plan = JSON.parse(acts()[0][1]);
  assert.deepEqual(plan.steps, [{ do: 'fill', field: 'Subject', text: 'Hello there', plain: true }], 'exact label, plain flag');
  assert.equal(plan.window, 7, 'filled in the window that was checked');
  // Per action: a second fill asks again.
  await go(m, { field: 'Search' });
  assert.equal(m.asked.length, 2);
}
// Skip Allow prompts does not skip this question.
{ const m = make({ skipAllow: true }); await go(m, {}); assert.equal(m.asked.length, 1); }
// No yes (or a no): nothing typed.
for (const answer of [null, false, "Don't allow", undefined]) {
  const m = make({ answer }); fs.writeFileSync(log, '');
  assert.match(await go(m, {}), /said no, so I typed nothing/);
  assert.equal(acts().length, 0, 'no act without a yes');
}
// Submit is never allowed: a submit flag changes nothing, and only the fill step is ever sent.
{ const m = make(); fs.writeFileSync(log, ''); await go(m, { submit: true }); assert.deepEqual(JSON.parse(acts()[0][1]).steps.map((s) => s.do), ['fill']); assert.ok(!JSON.stringify(calls()).match(/return|enter|click/i)); }
// Line breaks (could submit) are refused.
{ const m = make(); assert.match(await go(m, { text: 'a\nb' }), /line breaks/); assert.equal(m.asked.length, 0); }
// Too long: refused before any question.
{ const m = make(); assert.match(await go(m, { text: 'x'.repeat(501) }), /too long/); assert.equal(m.asked.length, 0); }
// Password-like fields and private apps: refused before any question or typing.
for (const args of [{ field: 'Password' }, { field: 'Enter your password' }, { field: 'API key' }, { field: 'Sign in' }, { app: '1Password', field: 'Subject' }, { app: 'Bitwarden', field: 'Search' }, { app: 'Keychain Access', field: 'Search' }]) {
  const m = make(); fs.writeFileSync(log, '');
  assert.match(await go(m, args), /won't type into|never type into/, JSON.stringify(args));
  assert.equal(m.asked.length, 0); assert.equal(acts().length, 0);
}
// A password field that the app shows under another name is caught from its role.
{ const m = make(); assert.match(await go(m, { field: 'Pass' }), /password field/); assert.equal(m.asked.length, 0); }
// Card numbers are never typed.
{ const m = make(); assert.match(await go(m, { text: '4242 4242 4242 4242' }), /card or ID number/); assert.equal(m.asked.length, 0); }
// Not found.
{ const m = make(); fs.writeFileSync(log, ''); assert.match(await go(m, { field: 'Recipient' }), /can't find a field called "Recipient" in Mail/); assert.equal(m.asked.length, 0); assert.equal(acts().length, 0); }
// A button is not a field.
{ const m = make(); assert.match(await go(m, { field: 'Send' }), /can't find a field/); }
// Ambiguous: two fields contain "Email"; an exact label wins when exactly one is exact.
{ const m = make(); fs.writeFileSync(log, ''); assert.match(await go(m, { field: 'Email' }), /More than one field in Mail match(es)? "Email"/); assert.equal(acts().length, 0); assert.equal(m.asked.length, 0); }
{ const m = make(); assert.match(await go(m, { field: 'Subject' }), /^Typed it/); }
// An app whose fields can't be listed: refused before any question (the helper could pick any field).
{ const m = make(); fs.writeFileSync(log, ''); assert.match(await go(m, { app: 'Opaque', field: 'Nope' }), /can't see the fields in Opaque/); assert.equal(m.asked.length, 0); assert.equal(acts().length, 0); }
// The helper's own refusals after the yes become plain answers.
{ const m = make(); const r = await go(m, { app: 'Crowded', field: 'Subject' }); assert.match(r, /can't see the fields/); }
// Sends the matched field's EXACT label, not the user's wording.
{ const m = make(); fs.writeFileSync(log, ''); await go(m, { field: 'search' }); assert.equal(JSON.parse(acts()[0][1]).steps[0].field, 'Search'); assert.match(m.asked[0].placeholder, /"Search" field/); }
// A password field with no label of its own (placeholder only, flagged password) next to a near match is refused.
const q = (reads) => fs.writeFileSync(path.join(dir, 'queue.json'), JSON.stringify(reads));
const win = (o = {}) => ({ id: 7, app: 'Mail', title: 'New message', bounds: [0, 0, 1, 1], ...o });
const T = (label, extra = {}) => ({ id: 1, role: 'text field', label, ...extra });
{ q([{ window: win(), controls: [T('Passport number'), { id: 2, role: 'text field', label: 'Pass', password: true }] }]); const m = make(); fs.writeFileSync(log, ''); assert.match(await go(m, { field: 'Pass' }), /password field/); assert.equal(m.asked.length, 0); assert.equal(acts().length, 0); fs.rmSync(path.join(dir, 'queue.json')); }
// The REAL window is checked, not just the words the model gave: a sign-in page in a browser, a secret address.
for (const w of [{ app: 'Safari', title: 'Sign in to your account' }, { app: 'Safari', title: 'Home', url: 'https://x.example/login?token=1&api_key=abc' }, { app: 'Safari', title: 'Vault', url: 'https://x.example/settings/api-key' }, { app: 'Mail', title: 'Notes', path: '/Users/x/.ssh/id_rsa' }]) {
  q([{ window: win(w), controls: [T('Search')] }]); const m = make(); fs.writeFileSync(log, '');
  assert.match(await go(m, { app: w.app, field: 'Search' }), /won't type into that/, JSON.stringify(w)); assert.equal(m.asked.length, 0); assert.equal(acts().length, 0);
  fs.rmSync(path.join(dir, 'queue.json'));
}
// After the yes the window is read again: a different window, a new title or a vanished field stops it.
for (const [what, second] of [['another window', { window: win({ id: 9 }), controls: [T('Subject')] }], ['a new title', { window: win({ title: 'Sign in' }), controls: [T('Subject')] }], ['a sign-in page', { window: win({ title: 'Password reset' }), controls: [T('Subject')] }], ['the field gone', { window: win(), controls: [T('Other')] }], ['a password field', { window: win(), controls: [{ id: 1, role: 'password field', label: 'Subject' }] }]]) {
  q([{ window: win(), controls: [T('Subject')] }, second]); const m = make(); fs.writeFileSync(log, '');
  const r = await go(m, {});
  assert.match(r, /changed while I was asking|won't type|password field|can't find/, what); assert.equal(m.asked.length, 1); assert.equal(acts().length, 0, `${what}: nothing typed`);
  fs.rmSync(path.join(dir, 'queue.json'));
}
// Same window both times: it types, into window 7.
{ q([{ window: win(), controls: [T('Subject')] }, { window: win(), controls: [T('Subject')] }]); const m = make(); fs.writeFileSync(log, ''); assert.match(await go(m, {}), /^Typed it/); assert.equal(JSON.parse(acts()[0][1]).window, 7); fs.rmSync(path.join(dir, 'queue.json')); }
// Control characters (a tab moves to the next control) are refused, like line breaks.
for (const bad of ['a\tb', 'a\u0000b', 'a\u007fb', 'a\u2028b']) { const m = make(); assert.match(await go(m, { text: bad }), /control characters/); assert.equal(m.asked.length, 0); }
// The helper's own refusals after the yes (a password field it found by other rules, an ambiguous or missing field) become plain answers.
for (const [id, re] of [[56, /password field/], [55, /More than one field/], [57, /can't find a field/]]) { q([{ window: win({ id }), controls: [T('Subject')] }]); const m = make(); assert.match(await go(m, {}), re, String(id)); fs.rmSync(path.join(dir, 'queue.json')); }
// Missions: a mission agent with screen control may use it, but ONLY with a fresh yes per fill (M6). The ask carries no action class, so
// the mission's approvals can never turn one yes into a reusable grant, even when the app is called "Mail" or "Messages".
{
  const { toolsFor, MISSION_SCREEN_TOOLS, SCREEN_TOOLS } = await import('../agents.mjs');
  const { createMissionApprovals, classify } = await import('../approvals.mjs');
  assert.ok(MISSION_SCREEN_TOOLS.includes('type_in_window') && !SCREEN_TOOLS.includes('type_in_window'));
  const { tools } = createTools({ allowActions: () => true, ui: () => {}, ask: async () => 'Allow', openUrl: noop, onCommitments: noop, showList: noop, fmtWhen: String, commitmentsText: () => '', userName: 'Test' });
  for (const type of ['maker', 'researcher', 'organizer']) {
    assert.ok(!toolsFor(type, tools, { screen: false }).some((t) => t.name === 'type_in_window'), `${type}: never without screen control`);
    assert.ok(toolsFor(type, tools, { screen: true }).some((t) => t.name === 'type_in_window'), `${type}: with screen control`);
  }
  for (const app of ['Mail', 'Messages', 'Notes', 'Slack']) {
    const q = `Type "hello" into the "Subject" field in ${app}? I will not press Return or submit.`;
    assert.equal(classify(q).cls, null, `${app}: no reusable class`);
    const asks = []; const ap = createMissionApprovals({ ask: async (o) => { asks.push(o); return 'Allow'; }, timeoutMs: 1000 });
    ap.begin('m-1');
    for (let i = 0; i < 3; i++) assert.equal(await ap.decide('m-1', { question: q, always: true, skipAllow: true }), true);
    assert.equal(asks.length, 3, `${app}: asked for every fill`); assert.deepEqual(ap.granted('m-1'), [], 'nothing granted');
  }
  // C-1: the guarantee does not depend on the question text: a quote in the label, or a long fill clipped at 300 characters, still asks every time.
  for (const q of ['Type "hi" into the "Message to "Bob"" field in Messages? I will not press Return or submit.', `Type "${'please send the invoice '.repeat(12)}`.slice(0, 300)]) {
    const asks = []; const ap = createMissionApprovals({ ask: async (o) => { asks.push(o); return 'Allow'; }, timeoutMs: 1000 });
    ap.begin('m-3');
    for (let i = 0; i < 3; i++) assert.equal(await ap.decide('m-3', { question: q, always: true, once: true, skipAllow: true }), true);
    assert.equal(asks.length, 3, 'three fills, three asks'); assert.deepEqual(ap.granted('m-3'), [], 'no class granted'); assert.ok(!/for the rest of this mission/.test(asks[0].placeholder));
  }
  // The tool marks its ask, and the worker and manager pass the mark on.
  { const { readFileSync } = await import('node:fs'); const t = readFileSync(new URL('../tools.mjs', import.meta.url), 'utf8'), r = readFileSync(new URL('../agentrun.mjs', import.meta.url), 'utf8'), a = readFileSync(new URL('../agents.mjs', import.meta.url), 'utf8');
    assert.match(t, /I will not press Return or submit\.`, choices: \['Allow', "Don't allow"\], always: true, once: true \}/); assert.match(r, /opts\?\.once/); assert.match(a, /m\.once \? \{ once: true \}/); }
  // Unattended missions never type (held).
  const ap = createMissionApprovals({ ask: async () => 'Allow', timeoutMs: 1000 }); ap.begin('m-2', { unattended: true });
  assert.equal(await ap.decide('m-2', { question: 'Type "x" into the "To" field in Mail? I will not press Return or submit.', always: true, skipAllow: true }), false);
}
// Unattended: held, never asked, never run.
{ const m = make({ unattended: true }); fs.writeFileSync(log, ''); const r = await go(m, {}); assert.match(r, /Nobody is here to say yes, so I held this/); assert.equal(m.asked.length, 0); assert.equal(calls().length, 0, 'the helper is not even looked at'); }
// The tool never offers a submit action: its description says so and the schema's only extra is the refused flag.
{ const m = make(); assert.match(m.tool.description, /never submits/); }
fs.rmSync(dir, { recursive: true, force: true });
console.log('typeinwindow: ok');
