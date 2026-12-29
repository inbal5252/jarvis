// Fix A (actions reliability), items 1, 2, 3 and 7: a cancelled tool really stops and says it may have run; the same text is never typed blindly twice
// (the double-typing scenario: cancelled tool, then the model retries); Google Docs gets its body, not its title, through a verified paste; a text from
// an earlier failed request is not typed for a different request; a missed text box lists the real fields. Against a fake hands helper.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'actrel-test-'));
const SF = path.join(dir, 'state.json'), LOG = path.join(dir, 'calls.jsonl'), fake = path.join(dir, 'hands.mjs');
fs.writeFileSync(fake, `import fs from 'node:fs';
const a = process.argv.slice(2), SF = ${JSON.stringify(SF)}, LOG = ${JSON.stringify(LOG)};
fs.appendFileSync(LOG, JSON.stringify(a) + '\\n');
const st = JSON.parse(fs.readFileSync(SF, 'utf8'));
const save = () => fs.writeFileSync(SF, JSON.stringify(st));
const win = { id: 7, app: st.app ?? 'Notes', title: st.title ?? 'x', bounds: [0, 0, 1000, 800] };
if (a[0] === 'locate') { console.log(JSON.stringify({ ok: true, window: win })); process.exit(0); }
if (a[0] === 'ui') { console.log(JSON.stringify({ ok: true, window: win, texts: [...(st.toolbar ? ['File Edit View Insert Format Tools'] : []), ...(st.doc && !st.hideDoc ? [st.doc] : [])], controls: st.noControls ? [] : [{ id: 1, role: 'text field', label: 'Message', value: st.field ?? '', focused: !st.noFocus }, { id: 2, role: 'search field', label: '', value: '' }] })); process.exit(0); }
if (a[0] === 'act') {
  const plan = JSON.parse(a[1]), done = [];
  const apply = (st) => {
    for (const s of plan.steps) {
      if (s.do === 'fill') { if (st.missField) return { ok: false, error: 'Step 1: no text field called "' + s.field + '" here. Check its label with read_window.' }; st.field = s.text; done.push('filled'); }
      else if (s.do === 'type') { if (st.focusMiss) return { ok: false, error: "Step 2: the cursor isn't in a text field, so nothing was typed." }; st.field = (st.field ?? '') + s.text; done.push('typed'); }
      else if (s.do === 'key' && /cmd\\+v/.test(s.key)) { if (st.dropPaste > 0) st.dropPaste--; else { st.doc = (st.doc ?? '') + st.clip; if (st.dup) st.doc += st.clip; } done.push('pressed cmd+v'); }
      else done.push(s.do);
    }
    return null;
  };
  // late: the effect happens only AFTER the delay (a killed helper never gets there); otherwise it is saved first and then lingers.
  if (st.late) await new Promise((r) => setTimeout(r, st.delay ?? 0));
  const cur = st.late ? JSON.parse(fs.readFileSync(SF, 'utf8')) : st;
  const bad = apply(cur);
  if (bad) { console.log(JSON.stringify(bad)); process.exit(0); }
  fs.writeFileSync(SF, JSON.stringify(cur));
  if (!st.late && st.delay) await new Promise((r) => setTimeout(r, st.delay));
  console.log(JSON.stringify({ ok: true, done, window: win }));
  process.exit(0);
}
console.log(JSON.stringify({ ok: true, window: win }));
`);
process.env.ROAMIES_HANDS = fake;
process.env.HYPRLAND_INSTANCE_SIGNATURE ||= 'test';
const { createTools } = await import('../tools.mjs');
const { runLiveTool } = await import('../livetools.mjs');
const A = await import('../actions.mjs');

const state = (o = {}) => fs.writeFileSync(SF, JSON.stringify({ field: '', doc: '', clip: 'OLD CLIP', ...o }));
const readState = () => JSON.parse(fs.readFileSync(SF, 'utf8'));
const calls = () => (fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const acts = () => calls().filter((c) => c[0] === 'act').map((c) => JSON.parse(c[1]));
const reset = (o) => { state(o); fs.writeFileSync(LOG, ''); };
// A clipboard in the state file (the fake's cmd+v reads it).
A.timing.settle = 0;
A.clipboard.info = async () => '';
A.clipboard.read = async () => readState().clip;
A.clipboard.write = async (t) => { const s = readState(); s.clip = t; fs.writeFileSync(SF, JSON.stringify(s)); return true; };

function make(o = {}) {
  const asked = [];
  const { tools } = createTools({ allowActions: () => true, ui: () => {}, ask: async (q) => { asked.push(q); return 'Allow'; }, openUrl: async () => {}, onCommitments: async () => {}, showList: async () => {}, fmtWhen: String, commitmentsText: () => '', userName: 'Test', instinctCtx: () => o.ctx ?? ({ missionId: 'chat', unattended: false }) });
  return { tools, asked, act: tools.find((t) => t.name === 'act_in_app') };
}
const live = (m, args, signal) => runLiveTool(m.tools, { id: 'c', name: 'act_in_app', args }, { signal });

// ---- pure rules ----
assert.equal(A.textFromThisTurn('hello world', 'please type hello world into the note'), true);
assert.equal(A.textFromThisTurn('blue banana', 'type hello world'), false, 'a phrase he did not say this turn');
assert.equal(A.textFromThisTurn('x'.repeat(250), 'write an essay'), true, 'long generated text is content, not dictation');
assert.equal(A.textFromThisTurn('hello', ''), false);
assert.equal(A.unknownDo([{ do: 'write' }]).includes('is not an act_in_app step'), true);
assert.equal(A.unknownDo([{ do: 'fill' }, { do: 'paste' }]), null);
{
  let t = 0; const l = A.createTypedLedger({ now: () => t });
  l.note('app:Notes', 'Body', 'Hello there', 'uncertain');
  assert.equal(l.check('app:Notes', 'body', 'hello  there'), 'uncertain');
  t = 100_000; assert.equal(l.check('app:Notes', 'Body', 'Hello there'), null, 'forgotten after a while');
  l.note('app:Notes', '', 'abc', 'ok'); t += 3000; assert.equal(l.check('app:Notes', '', 'abc'), 'recent');
  t += 10_000; assert.equal(l.check('app:Notes', '', 'abc'), null);
}
assert.equal(A.judgeTyped({ before: '', after: 'Dear Sam, hello', text: 'Dear Sam' }), 'landed');
assert.equal(A.judgeTyped({ before: '', after: 'Dear Sam Dear Sam', text: 'Dear Sam' }), 'duplicated');
assert.equal(A.judgeTyped({ before: 'Untitled', after: 'Untitled', text: 'Dear Sam' }), 'missing');
assert.equal(A.judgeTyped({ before: '', after: '', text: 'Dear Sam' }), 'unknown');
assert.equal(A.judgeTyped({ before: '', after: '', text: 'Dear Sam', inTitle: true }), 'title');
assert.equal(A.clipboardIsText('«class utf8», 12, «class ut16», 24'), true);
assert.equal(A.clipboardIsText('«class PNGf», 5000'), false);

// ---- item 1: the double-typing scenario ----
// A barge-in cancels the tool while it types. The helper is really stopped (it was killed after writing), the model is told it MAY have run, and when it
// retries the same type, the text is read back first and not typed again.
{
  reset({ delay: 4000 });
  const m = make();
  const ac = new AbortController();
  const first = live(m, { target: 'Notes', steps: [{ do: 'type', text: 'hello world' }] }, ac.signal);
  for (const deadline=Date.now()+2500; !readState().field && Date.now()<deadline;) await new Promise(r=>setTimeout(r,20)); // wait for the actual write before interrupting the lingering helper
  ac.abort();
  const r1 = await first;
  assert.equal(r1.isError, true);
  assert.match(r1.text, /Stopped/);
  assert.match(r1.text, /may already have|do not repeat/i, 'the model is told the action may have run');
  assert.equal(readState().field, 'hello world', 'it did land once');
  await new Promise((r) => setTimeout(r, 300));
  // The model retries the very same type (it believes nothing happened).
  state({ field: 'hello world' }); const n0 = acts().length;
  const r2 = await live(m, { target: 'Notes', steps: [{ do: 'type', text: 'hello world' }] });
  assert.equal(acts().length, n0, 'no second type was sent');
  assert.match(r2.text, /Not typed again|already in/);
  assert.equal(readState().field, 'hello world', 'still typed once');
  // A different text is never blocked.
  const r3 = await live(m, { target: 'Notes', steps: [{ do: 'type', text: 'something else' }] });
  assert.equal(r3.isError, false);
  assert.equal(readState().field, 'hello worldsomething else');
}
// I2: the helper is really killed on abort: a helper whose effect comes only after its delay never lands anything.
{
  reset({ late: true, delay: 2500 });
  const m = make();
  const ac = new AbortController();
  const first = live(m, { target: 'Notes', steps: [{ do: 'type', text: 'never typed' }] }, ac.signal);
  await new Promise((r) => setTimeout(r, 600));
  ac.abort();
  const r = await first;
  assert.match(r.text, /Stopped/);
  await new Promise((r2) => setTimeout(r2, 3200));
  assert.equal(readState().field, '', 'the killed helper never typed');
}
// C1: the model follows the cancel message and reads the window first; the retry then resolves to window:7, not "Notes". The ledger must still know.
{
  reset({ delay: 4000 });
  const m = make();
  const ac = new AbortController();
  const first = live(m, { target: 'Notes', steps: [{ do: 'type', text: 'hello world' }] }, ac.signal);
  await new Promise((r) => setTimeout(r, 800));
  ac.abort(); await first;
  await new Promise((r) => setTimeout(r, 300));
  state({ field: 'hello world' });
  await m.tools.find((t) => t.name === 'read_window').execute({ target: 'Notes' }, {});
  const n0 = acts().length;
  const r = await live(m, { target: 'Notes', steps: [{ do: 'type', text: 'hello world' }] });
  assert.equal(acts().length, n0, 'no second type after read_window');
  assert.equal(readState().field, 'hello world', 'typed once, not "hello worldhello world"');
  assert.match(r.text, /Not typed again|already in/);
}
// Round 2: the first attempt addressed the app as "front" / "browser" with no read_window before it; after the cancel the model reads and retries.
for (const addr of ['front', 'browser']) {
  reset({ delay: 4000 });
  const m = make();
  const ac = new AbortController();
  const first = live(m, { target: addr, steps: [{ do: 'type', text: 'hello world' }] }, ac.signal);
  await new Promise((r) => setTimeout(r, 800));
  ac.abort(); await first;
  await new Promise((r) => setTimeout(r, 300));
  state({ field: 'hello world' });
  await m.tools.find((t) => t.name === 'read_window').execute({ target: addr }, {});
  const n0 = acts().length;
  await live(m, { target: addr, steps: [{ do: 'type', text: 'hello world' }] });
  assert.equal(acts().length, n0, `${addr}: no second type after read_window`);
  assert.equal(readState().field, 'hello world', `${addr}: typed once`);
}
// Cancelled, the field is readable and the text is NOT there (nothing landed): the retry types it.
{
  reset({ delay: 0 });
  const m = make();
  const ac = new AbortController(); ac.abort();
  const r1 = await live(m, { target: 'Notes', steps: [{ do: 'type', text: 'abc def' }] }, ac.signal);
  assert.equal(r1.isError, true);
  state({ field: '' });
  const r2 = await live(m, { target: 'Notes', steps: [{ do: 'type', text: 'abc def' }] });
  assert.equal(r2.isError, false);
  assert.equal(readState().field, 'abc def');
}
// An uncertain attempt in a window that shows no text: refuse to retype blindly (say so), never silently type again.
{
  reset({ delay: 0, noControls: true });
  const m = make();
  await m.act.execute({ target: 'Notes', steps: [{ do: 'type', text: 'qwe rty' }] }, {}).catch(() => {});
  const n0 = acts().length;
  const r = await m.act.execute({ target: 'Notes', steps: [{ do: 'type', text: 'qwe rty' }] }, {});
  assert.match(String(r), /cannot read the window/);
  assert.equal(acts().length, n0);
}
// A genuine second request for the same text after a clean success is allowed after the short window passes (ledger time): here it is within 6 s, so it checks the window first.
{
  reset({});
  const m = make();
  await m.act.execute({ target: 'Notes', steps: [{ do: 'fill', field: 'Message', text: 'same text here' }] }, {});
  state({ field: '' });
  const n0 = acts().length;
  const r = await m.act.execute({ target: 'Notes', steps: [{ do: 'fill', field: 'Message', text: 'same text here' }] }, {});
  assert.ok(acts().length > n0, 'the window shows it is not there, so it is typed');
  assert.ok(String(r).length > 0);
}

// ---- item 2: Google Docs body, verified paste, at most one retry after a verified miss ----
{
  reset({ app: 'Google Chrome', title: 'Essay - Google Docs', doc: 'Untitled' });
  const m = make();
  const text = 'Dear Sam, this is the whole essay about rivers.';
  const r = String(await m.act.execute({ target: 'Google Docs', steps: [{ do: 'fill', field: 'document', text }] }, {}));
  const plans = acts();
  const flat = plans.flatMap((p) => p.steps.map((s) => s.do));
  assert.deepEqual(flat, ['click_at', 'key'], 'clicks into the body, then one paste; never a fill into the title');
  assert.ok(!plans.some((p) => p.steps.some((s) => s.do === 'fill')));
  assert.match(r, /read it back: it is there/);
  assert.match(r, /document body/);
  assert.equal(readState().doc, `Untitled${text}`, 'pasted once');
  assert.equal(readState().clip, 'OLD CLIP', 'the clipboard is put back');
}
// The first paste is lost (the page shows its other text but not ours): one retry, then it is there.
{
  reset({ app: 'Google Chrome', title: 'Essay - Google Docs', doc: 'Untitled', dropPaste: 1 });
  const m = make();
  const r = String(await m.act.execute({ target: 'Google Docs', steps: [{ do: 'paste', text: 'Second try text lands' }] }, {}));
  assert.equal(acts().flatMap((p) => p.steps).filter((s) => s.do === 'key').length, 2);
  assert.match(r, /one retry/);
}
// Lost every time: exactly one retry, then an honest miss (never a loop of pastes).
{
  reset({ app: 'Google Chrome', title: 'Essay - Google Docs', doc: 'Untitled', dropPaste: 9 });
  const m = make();
  const r = String(await m.act.execute({ target: 'Google Docs', steps: [{ do: 'paste', text: 'Never arrives text' }] }, {}));
  assert.equal(acts().flatMap((p) => p.steps).filter((s) => s.do === 'key').length, 2);
  assert.match(r, /does not show it/);
}
// I3: a Docs canvas body: the window shows toolbar text but never the body, and nothing readable has the focus. A paste that landed must not be judged
// "missing" and pasted again: exactly one cmd+v, "could not read it back", and the ledger keeps the entry (a model retry is refused, not retyped).
{
  reset({ app: 'Google Chrome', title: 'Essay - Google Docs', doc: 'Untitled', noFocus: true, hideDoc: true, toolbar: true });
  const m = make();
  const text = 'Canvas body essay text that cannot be read back';
  const r = String(await m.act.execute({ target: 'Google Docs', steps: [{ do: 'paste', text }] }, {}));
  assert.equal(acts().flatMap((p) => p.steps).filter((s) => s.do === 'key').length, 1, 'one paste, never an automatic second');
  assert.match(r, /could not read it back/);
  const n0 = acts().length;
  const r2 = String(await m.act.execute({ target: 'Google Docs', steps: [{ do: 'paste', text }] }, {}));
  assert.equal(acts().length, n0, 'the model repeating it is refused: the body cannot be read, so it is not known to be missing');
  assert.match(r2, /cannot read the window/);
}
// The paste lands twice: it says so and does not paste again.
{
  reset({ app: 'Google Chrome', title: 'Essay - Google Docs', doc: 'Untitled', dup: true });
  const m = make();
  const r = String(await m.act.execute({ target: 'Google Docs', steps: [{ do: 'paste', text: 'Doubled text here' }] }, {}));
  assert.match(r, /more than once/);
  assert.equal(acts().flatMap((p) => p.steps).filter((s) => s.do === 'key').length, 1);
}
// An app that shows no text: pasted, honest "could not read it back".
{
  reset({ app: 'Notes', noControls: true, hideDoc: true });
  const m = make();
  const r = String(await m.act.execute({ target: 'Notes', steps: [{ do: 'paste', text: 'Cannot be read back' }] }, {}));
  assert.match(r, /could not read it back/);
}
// Pasting asks once in a mission and never in the chat; never into a private window; never a card number.
{
  reset({ app: 'Notes', doc: 'x' });
  const mm = make({ ctx: { missionId: 'm1', unattended: false } });
  await mm.act.execute({ target: 'Notes', steps: [{ do: 'paste', text: 'Hello from the mission agent' }] }, {});
  assert.equal(mm.asked.length, 1);
  assert.match(mm.asked[0].placeholder, /^Type "Hello from the mission agent" into the "document" field in Notes\?/);
  assert.ok(mm.asked[0].once && mm.asked[0].always);
  const un = make({ ctx: { missionId: 'm1', unattended: true } }); fs.writeFileSync(LOG, '');
  assert.match(String(await un.act.execute({ target: 'Notes', steps: [{ do: 'paste', text: 'Held text' }] }, {})), /Nobody is here to say yes/);
  assert.equal(acts().length, 0);
  // Asked on the phone (24 December, 16:52: "search for trucks shorts" was refused although he was on the line): a search is done, a paste asks on his phone's screen.
  const ph = make({ ctx: { missionId: 'chat', unattended: false, phone: true } }); assert.doesNotMatch(String(await ph.act.execute({ target: 'Notes', steps: [{ do: 'search', text: 'trucks shorts' }] }, {}).catch((e) => e.message)), /Nobody is here/); assert.equal(ph.asked.length, 0);
  reset({ app: 'Notes', doc: 'x' }); await ph.act.execute({ target: 'Notes', steps: [{ do: 'paste', text: 'Hello from the phone' }] }, {}); assert.equal(ph.asked.length, 1);
  const c = make();
  assert.match(String(await c.act.execute({ target: 'Notes', steps: [{ do: 'paste', text: '4242 4242 4242 4242' }] }, {})), /card or ID number/);
  assert.equal(c.asked.length, 0);
}

// ---- item 7: a click puts the focus on a web page, the typing helper sees no text field: pasted instead, once ----
{
  const m = make();
  reset({ app: 'Safari', title: 'Form', doc: 'Form', focusMiss: true });
  const r2 = String(await m.act.execute({ target: 'Safari', steps: [{ do: 'click_text', text: 'Name' }, { do: 'type', text: 'typed after click' }] }, {}));
  assert.match(r2, /pasted instead/);
  assert.equal(acts().flatMap((p) => p.steps).filter((s) => s.do === 'key').length, 1);
  assert.match(r2, /it is there/);
}
// A guessed placeholder: the error lists the fields that do exist (with ids), and never types somewhere else.
{
  reset({ app: 'Safari', title: 'Form', missField: true });
  const m = make();
  const r = await m.act.execute({ target: 'Safari', steps: [{ do: 'fill', field: 'type one answer...', text: 'abc xyz' }] }, {}).then(String, (e) => e.message);
  assert.match(r, /no text field called/);
  assert.match(r, /Text fields I can see there: 1 text field "Message", 2 search field/);
  assert.match(r, /not a placeholder guessed/);
  // and it is a definite miss, so a retry with the right field is not blocked by the ledger
  const ok = await m.act.execute({ target: 'Safari', steps: [{ do: 'fill', field: 'Message', text: 'abc xyz' }] }, {}).then(String, (e) => e.message);
  assert.doesNotMatch(ok, /Not typed again/);
}
console.log('actions reliability tests: passed');
