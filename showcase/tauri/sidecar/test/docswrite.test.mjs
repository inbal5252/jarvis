// Fix D2: "write it in Google Docs" is never a Writer agent saving a .md. send_agent refuses on-screen destinations; write_in_docs opens Docs,
// waits for it, spots the sign-in page, clicks into the body, pastes once, reads back and says exactly what was verified.
// Against a fake hands helper and clipboard (the real Docs behaviour is listed as unverified in the report).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DOCS_CREATE, docsTarget, onScreenDestination } from '../docs.mjs';

// ---- the words that mean "on the screen" ----
for (const t of ['Write an essay about Titanic in Google Docs', 'open google docs and write me an essay', 'put it in a Google Doc', 'write it into Pages', 'type this in Microsoft Word', 'write that in Word', 'write it in the Notes app', 'Put the summary into Google Docs please', 'write it in TextEdit', 'https://docs.google.com/document/d/abc/edit add a summary'])
  assert.ok(onScreenDestination(t), `on screen: ${t}`);
for (const t of ['Research which Google Docs add-ons are best and write a report', 'Make me a cover letter as a Microsoft Word document', 'Draft my resume, I will paste it into Word later', 'save the summary to Notes folder', 'open Google Docs, and send an agent to research Titanic facts', 'Write an essay about Titanic', 'research the Docs API changelog and summarise', 'in a word, yes', 'write 500 words about dogs', 'make a landing page', 'organise my downloads', 'Take notes on the research', ''])
  assert.ok(!onScreenDestination(t), `not on screen: ${t}`);
assert.equal(docsTarget(), DOCS_CREATE);
assert.equal(docsTarget('https://docs.google.com/document/d/1AbC_d-e/edit'), 'https://docs.google.com/document/d/1AbC_d-e/edit');
assert.equal(docsTarget('https://evil.example/document/d/1'), null);
assert.equal(docsTarget('https://docs.google.com.evil.example/document/d/1'), null);
assert.equal(docsTarget('javascript:alert(1)'), null);
assert.equal(docsTarget('https://docs.google.com/spreadsheets/d/1'), null);

// ---- the fake Mac ----
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'docswrite-test-'));
const SF = path.join(dir, 'state.json'), LOG = path.join(dir, 'calls.jsonl'), CLIP = path.join(dir, 'clip.txt'), fake = path.join(dir, 'hands.mjs');
fs.writeFileSync(fake, `import fs from 'node:fs';
const a = process.argv.slice(2), SF = ${JSON.stringify(SF)}, LOG = ${JSON.stringify(LOG)}, CLIP = ${JSON.stringify(CLIP)};
fs.appendFileSync(LOG, JSON.stringify(a) + '\\n');
const st = JSON.parse(fs.readFileSync(SF, 'utf8'));
const save = () => fs.writeFileSync(SF, JSON.stringify(st));
const win = { id: 7, app: 'Google Chrome', title: st.title ?? 'Mail', bounds: [0, 0, 1000, 800] };
if (a[0] === 'locate') { console.log(JSON.stringify({ ok: true, window: win })); process.exit(0); }
if (a[0] === 'ui') { console.log(JSON.stringify({ ok: true, window: win, controls: [], texts: st.pasted && st.readable ? [st.pasted] : [] })); process.exit(0); }
if (a[0] === 'act') {
  const plan = JSON.parse(a[1]);
  for (const s of plan.steps) { if (s.do === 'key' && s.key === 'cmd+v') { st.pasted = fs.existsSync(CLIP) ? fs.readFileSync(CLIP, 'utf8') : ''; } if (s.do === 'click_at') st.clicked = (st.clicked ?? 0) + 1; }
  save(); console.log(JSON.stringify({ ok: true, done: plan.steps.map((s) => s.do), window: win })); process.exit(0);
}
console.log(JSON.stringify({ ok: true, window: win }));
`);
process.env.ROAMIES_HANDS = fake;
process.env.HYPRLAND_INSTANCE_SIGNATURE ||= 'test';
const { createTools } = await import('../tools.mjs');
const A = await import('../actions.mjs');
Object.assign(A.timing, { settle: 0, docsLoadMs: 400, docsEvery: 20, docsAfterClick: 0 });
A.appctl.supported = () => true;
A.clipboard.info = async () => ''; A.clipboard.read = async () => null; A.clipboard.write = async (t) => { fs.writeFileSync(CLIP, t); return true; };

const state = (o = {}) => { fs.writeFileSync(SF, JSON.stringify(o)); fs.writeFileSync(LOG, ''); if (fs.existsSync(CLIP)) fs.unlinkSync(CLIP); };
const calls = () => fs.readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
const acts = () => calls().filter((c) => c[0] === 'act').map((c) => JSON.parse(c[1]));
function make({ afterOpen = {}, mission = false, answer = 'Allow' } = {}) {
  const opened = [], asked = [];
  const { tools } = createTools({ allowActions: () => true, ui: () => {}, ask: async (q) => { asked.push(q); return answer; }, openUrl: async (u) => { opened.push(u); fs.writeFileSync(SF, JSON.stringify({ ...JSON.parse(fs.readFileSync(SF, 'utf8')), ...afterOpen })); }, onCommitments: async () => {}, showList: async () => {}, fmtWhen: String, commitmentsText: () => '', userName: 'Inbal', focus: {}, jobs: {}, skills: {},
    instinctCtx: () => ({ missionId: mission ? 'm-1' : 'chat', unattended: false }) });
  return { tools, opened, asked, tool: (n) => tools.find((t) => t.name === n) };
}
const ESSAY = 'The Titanic sank on its maiden voyage in April 1912 after striking an iceberg in the North Atlantic.';
const DOC = 'Untitled document - Google Docs - Google Chrome';

{ // signed in and readable: typed and verified; clicked into the body once, pasted once, nothing saved as a file
  state({ title: 'Mail' }); const m = make({ afterOpen: { title: DOC, readable: true } });
  assert.ok(m.tool('write_in_docs'), 'the tool exists');
  const r = await m.tool('write_in_docs').execute({ text: ESSAY }, {});
  assert.match(r, /typed and verified/i); assert.deepEqual(m.opened, [DOCS_CREATE]);
  const steps = acts().flatMap((p) => p.steps);
  assert.equal(steps.filter((s) => s.do === 'click_at').length, 1); assert.equal(steps.filter((s) => s.do === 'key' && s.key === 'cmd+v').length, 1);
  assert.ok(steps.findIndex((s) => s.do === 'click_at') < steps.findIndex((s) => s.do === 'key'), 'body first, then paste');
  assert.equal(m.asked.length, 0, 'in the chat he just asked for it');
}
{ // Docs draws on a canvas: nothing to read back -> "typed, not verified", never "verified"
  state({ title: 'Mail' }); const r = await make({ afterOpen: { title: DOC, readable: false } }).tool('write_in_docs').execute({ text: ESSAY }, {});
  assert.match(r, /typed, not verified/i); assert.doesNotMatch(r, /typed and verified/i);
}
{ // the sign-in page: says so, writes nothing, no file
  state({ title: 'Mail' }); const m = make({ afterOpen: { title: 'Sign in - Google Accounts - Google Chrome' } });
  const r = await m.tool('write_in_docs').execute({ text: ESSAY }, {});
  assert.match(r, /not signed in/i); assert.match(r, /wrote nothing/i); assert.equal(fs.existsSync(CLIP), false, 'the clipboard was never touched');
  assert.ok(!acts().flatMap((p) => p.steps).some((s) => s.do === 'key'), 'no keys sent');
}
{ // it never loads: honest, nothing pasted
  state({ title: 'Mail' }); const r = await make({ afterOpen: { title: 'Mail' } }).tool('write_in_docs').execute({ text: ESSAY }, {});
  assert.match(r, /did not (?:finish )?load/i); assert.match(r, /wrote nothing/i); assert.equal(fs.existsSync(CLIP), false);
}
{ // I2: a different Google Doc is already in front and the title never changes: never pasted into it
  const THESIS = 'My thesis - Google Docs - Google Chrome';
  state({ title: THESIS }); const r = await make({ afterOpen: {} }).tool('write_in_docs').execute({ text: ESSAY }, {});
  assert.match(r, /could not confirm a new document/i); assert.match(r, /wrote nothing/i); assert.equal(fs.existsSync(CLIP), false); assert.ok(!acts().flatMap((p) => p.steps).some((s) => s.do === 'key' || s.do === 'click_at'));
  // the title changed, but not to a NEW document: still not pasted
  state({ title: THESIS }); const r2 = await make({ afterOpen: { title: 'Other doc - Google Docs - Google Chrome' } }).tool('write_in_docs').execute({ text: ESSAY }, {});
  assert.match(r2, /could not confirm a new document/i); assert.equal(fs.existsSync(CLIP), false);
  // a new document appears after the old one: pasted
  state({ title: THESIS }); const r3 = await make({ afterOpen: { title: DOC, readable: true } }).tool('write_in_docs').execute({ text: ESSAY }, {});
  assert.match(r3, /typed and verified/i);
}
{ // M5: a document called "Sign in sheet" is not the sign-in page
  state({ title: 'Mail' }); const r = await make({ afterOpen: { title: 'Untitled document - Sign in sheet - Google Docs - Google Chrome', readable: true } }).tool('write_in_docs').execute({ text: ESSAY }, {});
  assert.doesNotMatch(r, /not signed in/i);
}
{ // a link that is not a Google Doc is refused, nothing opened
  state({}); const m = make(); const r = await m.tool('write_in_docs').execute({ text: ESSAY, doc_url: 'https://evil.example/document/d/1' }, {});
  assert.match(r, /docs\.google\.com/); assert.deepEqual(m.opened, []);
}
{ // a named doc opens that doc
  state({ title: 'Mail' }); const m = make({ afterOpen: { title: 'Essay - Google Docs - Google Chrome', readable: true } });
  await m.tool('write_in_docs').execute({ text: ESSAY, doc_url: 'https://docs.google.com/document/d/1AbC/edit' }, {});
  assert.deepEqual(m.opened, ['https://docs.google.com/document/d/1AbC/edit']);
}
{ // a mission asks once for this fill, and a no pastes nothing
  state({}); const m = make({ afterOpen: { title: DOC, readable: true }, mission: true, answer: null });
  const r = await m.tool('write_in_docs').execute({ text: ESSAY }, {});
  assert.equal(m.asked.length, 1); assert.match(r, /said no/); assert.equal(fs.existsSync(CLIP), false);
}
{ // a card number is never pasted
  state({}); const r = await make({ afterOpen: { title: DOC, readable: true } }).tool('write_in_docs').execute({ text: 'my card is 4242 4242 4242 4242' }, {});
  assert.match(r, /card|ID number/i); assert.equal(fs.existsSync(CLIP), false);
}

// ---- send_agent refuses an on-screen destination ----
{
  const { createAgents } = await import('../agents.mjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'docsag-'));
  let words = '';
  const agents = createAgents({ root, userName: 'Inbal', config: { allowActions: () => true, userWords: () => words, model: async () => { throw new Error('model-called'); }, subagent: () => null }, ui: () => {} });
  const send = agents.tools.find((t) => t.name === 'send_agent');
  await assert.rejects(() => send.execute({ type: 'maker', title: 'Essay', brief: 'Write an essay about the Titanic in Google Docs.' }), /write_in_docs/);
  words = 'open google docs and write an essay';
  await assert.rejects(() => send.execute({ type: 'maker', title: 'Write essay', brief: 'Write an essay about a general topic.' }), /write_in_docs/, 'his own words count too');
  words = 'make me a landing page';
  await assert.rejects(() => send.execute({ type: 'maker', title: 'Landing page', brief: 'Build a one page site.' }), (e) => !/write_in_docs/.test(e.message), 'a normal agent request is not blocked');
}
console.log('docswrite ok');

// E4: a refused on-screen request is not allowed back as a file job naming the same app (the dodge), but it never traps unrelated work.
{
  const { screenBlock, resetScreenBlock, SCREEN_TELL } = await import('../docs.mjs');
  resetScreenBlock();
  const t0 = 1_000_000;
  assert.equal(screenBlock(['Write a short essay about the Titanic.', 'write an essay about the Titanic'], t0), null, 'nothing asked for the screen yet: a file job is fine');
  assert.equal(screenBlock(['Write a short essay in Google Docs.', ''], t0), SCREEN_TELL, 'the on-screen request is refused');
  assert.equal(screenBlock(['Compose the Titanic essay for the Google Docs page, three paragraphs.', 'the Titanic one please'], t0 + 60_000), SCREEN_TELL, 'a retry that still names the same app is refused');
  // one refusal clears it: the next job passes
  assert.equal(screenBlock(['Compose the Titanic essay for the Google Docs page.', ''], t0 + 61_000), null, 'cleared after one follow-up refusal');
  // unrelated jobs and "just save it" turns are never trapped
  screenBlock(['Write a short essay in Google Docs.', ''], t0 + 70_000);
  assert.equal(screenBlock(['Write a report on solar panels.', 'write me a report on solar panels'], t0 + 80_000), null, 'an unrelated report passes');
  assert.equal(screenBlock(['Write a summary of the news.', 'research the news and write me a summary'], t0 + 81_000), null, 'an unrelated summary passes');
  screenBlock(['Write a short essay in Google Docs.', ''], t0 + 90_000);
  assert.equal(screenBlock(['Write the essay for Google Docs.', 'ok just write it and save it'], t0 + 91_000), null, '"save it" clears it');
  screenBlock(['Write a short essay in Google Docs.', ''], t0 + 100_000);
  assert.equal(screenBlock(['Write the essay for Google Docs.', 'write it as a note'], t0 + 101_000), null, '"as a note" clears it');
  screenBlock(['Write a short essay in Google Docs.', ''], t0 + 110_000);
  assert.equal(screenBlock(['Write the essay for Google Docs.', 'put it in a folder'], t0 + 111_000), null, '"folder" clears it');
  screenBlock(['Write a short essay in Google Docs.', ''], t0 + 120_000);
  assert.equal(screenBlock(['Write the essay for Google Docs page.', ''], t0 + 120_000 + 6 * 60_000), null, 'it wears off after five minutes');
  // Word is not Google Docs: a different app's name does not match the refused one
  resetScreenBlock(); screenBlock(['Write a letter in Google Docs.', ''], t0);
  assert.equal(screenBlock(['Draft the letter for Microsoft Word later.', ''], t0 + 1000), null, 'a different app is not the same request');
  resetScreenBlock();
}
