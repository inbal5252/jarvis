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
const app = a[0] === 'act' ? JSON.parse(a[1]).app : String(a[1] ?? '').replace(/^app:/, '');
const C = (role, label) => ({ id: 1, role, label });
if (a[0] === 'ui') o = { ok: true, window: win, texts: [], controls: app === 'Opaque' || app === 'Crowded' ? [] : [C('text field', 'Subject'), C('text field', 'Email address'), C('text field', 'Email subject line'), C('password field', 'Password'), C('button', 'Send'), C('text field', 'Search')] };
if (a[0] === 'act') o = app === 'Opaque' ? { ok: false, error: 'Step 1: field "Nope" not found.' } : app === 'Crowded' ? { ok: false, error: 'Step 1: more than one field matches "Name".' } : { ok: true, done: JSON.parse(a[1]).steps.map((s) => s.do), window: win };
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
  assert.deepEqual(plan.steps, [{ do: 'fill', field: 'Subject', text: 'Hello there' }]);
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
// An app whose fields can't be listed: the helper's own not-found / ambiguous errors are turned into plain answers (after the yes).
{ const m = make(); assert.match(await go(m, { app: 'Opaque', field: 'Nope' }), /can't find a field called "Nope" in Opaque/); }
{ const m = make(); assert.match(await go(m, { app: 'Crowded', field: 'Name' }), /More than one field/); }
// Unattended: held, never asked, never run.
{ const m = make({ unattended: true }); fs.writeFileSync(log, ''); const r = await go(m, {}); assert.match(r, /Nobody is here to say yes, so I held this/); assert.equal(m.asked.length, 0); assert.equal(calls().length, 0, 'the helper is not even looked at'); }
// The tool never offers a submit action: its description says so and the schema's only extra is the refused flag.
{ const m = make(); assert.match(m.tool.description, /never submits/); }
fs.rmSync(dir, { recursive: true, force: true });
console.log('typeinwindow: ok');
