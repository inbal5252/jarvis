// 1 Jan, through the real tools against a fake helper: "click it" after a circle, a checked play/pause, a Docs rename, focus by bundle id.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ring-test-'));
const SF = path.join(dir, 'state.json'), LOG = path.join(dir, 'calls.jsonl'), fake = path.join(dir, 'hands.mjs');
fs.writeFileSync(fake, `import fs from 'node:fs';
const a = process.argv.slice(2), SF = ${JSON.stringify(SF)}, LOG = ${JSON.stringify(LOG)};
fs.appendFileSync(LOG, JSON.stringify(a) + '\\n');
const st = JSON.parse(fs.readFileSync(SF, 'utf8'));
const save = () => fs.writeFileSync(SF, JSON.stringify(st));
const win = { id: 7, app: st.app, title: st.title, bounds: [0, 0, 1000, 800] };
const controls = [{ id: 1, role: 'button', label: st.button, bounds: [100, 500, 60, 40] }, { id: 2, role: 'text', label: 'Display', value: String(st.clicks ?? 0), bounds: [0, 0, 100, 40] }];
const out = (o) => console.log(JSON.stringify({ ok: true, window: win, ...o }));
if (a[0] === 'find-text') out({ matches: [{ text: st.button, bounds: [100, 500, 60, 40] }] });
else if (a[0] === 'ui') out({ controls });
else if (a[0] === 'act') { const p = JSON.parse(a[1]); if (p.steps.some((s) => s.do === 'click_at')) st.clicks = (st.clicks ?? 0) + 1; if (p.steps.some((s) => s.key === 'alt+/')) st.title = st.renamed; save(); out({ done: p.steps.map((s) => s.do) }); }
else out({});
`);
process.env.ROAMIES_HANDS = fake;
process.env.HYPRLAND_INSTANCE_SIGNATURE ||= 'test';
const { createTools } = await import('../tools.mjs');
const A = await import('../actions.mjs');
Object.assign(A.timing, { settle: 0, focusMs: 100, focusEvery: 10 });
const state = (o) => fs.writeFileSync(SF, JSON.stringify(o));
const acts = () => fs.readFileSync(LOG, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((c) => c[0] === 'act').map((c) => JSON.parse(c[1]));
let said = '', made;
const asked = [];
made = createTools({ allowActions: () => true, words: () => said, ui: (m) => { if (m?.e?.type === 'draw') setTimeout(() => made.ink.started(m.e.id, m.e.seg), 1); }, ask: async (q) => { asked.push(q); return 'Allow'; }, openUrl: async () => {}, onCommitments: async () => {}, showList: async () => {}, fmtWhen: String, commitmentsText: () => '', userName: 'Inbal' });
const tool = (n) => made.tools.find((t) => t.name === n);

// circle, then "click it": one real click at the circled centre
state({ app: 'Calculator', title: 'Calculator', button: 'AC' });
said = 'Circle the AC button';
await tool('draw').execute({ beats: [{ say: 'Here it is.', marks: [{ kind: 'ring', at: { text: 'AC' } }] }] }, { toolCallId: 'd1' });
said = 'click on it';
const r = await tool('act_in_app').execute({ target: 'Calculator', steps: [{ do: 'click_text', text: 'that button' }] }, {});
assert.match(r, /pressed the circled "AC" with the real mouse/);
assert.deepEqual(acts().at(-1).steps.at(-1), { do: 'click_at', x: 130, y: 520, global: true });

// play/pause: the page still says playing after both presses, so it is never called paused
let media = 'playing';
A.appctl.supported = () => true;
A.appctl.osascript = async () => media;
state({ app: 'Google Chrome', title: 'Video - YouTube', button: 'Pause (k)' });
said = 'press pause on the video';
const p = await tool('act_in_app').execute({ target: 'Google Chrome', steps: [{ do: 'key', key: 'k' }] }, {});
assert.match(p, /not confirmed: the video is still playing/);
assert.equal(acts().at(-1).steps.at(-1).do, 'click_at', 'a real click was tried');
media = 'paused';
assert.match(await tool('act_in_app').execute({ target: 'Google Chrome', steps: [{ do: 'key', key: 'k' }] }, {}), /already paused/);

// rename: through the menu, checked by the title, nothing typed into the body and nothing asked
state({ app: 'Google Chrome', title: 'Untitled document - Google Docs', button: 'x', renamed: 'jarvis rename test - Google Docs' });
said = 'rename the untitled document to jarvis rename test';
asked.length = 0;
assert.match(await tool('act_in_app').execute({ target: 'Google Chrome', steps: [{ do: 'type', text: 'jarvis rename test' }] }, {}), /Renamed the document to "jarvis rename test" \(checked/);
assert.equal(asked.length, 0);
assert.ok(!acts().at(-1).steps.some((s) => s.do === 'paste'));
assert.match(await tool('write_in_docs').execute({ text: 'jarvis rename test' }, {}), /Nothing was written: renaming/);

// focus_app when the name is lost
const scripts = [];
A.appctl.front = async () => ({ app: 'Google Chrome', bundle: 'com.google.Chrome' });
A.appctl.osascript = async (s) => { scripts.push(s); if (/application "Google Chrome"/.test(s) && /activate/.test(s)) throw new Error('36:44: execution error: Can’t get application "Google Chrome". (-1728)'); return 'true'; };
assert.match(await tool('focus_app').execute({ app: 'Google Chrome' }, {}), /in front now: checked/);
assert.ok(scripts.includes('tell application id "com.google.Chrome" to activate'));
console.log('ok');
process.exit(0);
