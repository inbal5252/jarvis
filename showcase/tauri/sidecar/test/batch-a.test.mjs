// Fix batch A: Spotify state/launch/no-fallback, duplicate effect calls, click-point checks.
import assert from 'node:assert/strict';
process.env.ROAMIES_DATA_DIR ??= (await import('node:fs')).mkdtempSync((await import('node:os')).tmpdir() + '/batcha-');
const { createMusic } = await import('../integrations.mjs');
const { pointBoundsProblem, gridMixupProblem } = await import('../pointing.mjs');
const { runLiveTool } = await import('../livetools.mjs');
const { z } = await import('zod');

// ---- music: launch first, poll the state, never suggest keys
{
  let running = false, answersAfter = 3, polls = 0, state = 'paused', playWorks = true, stateWorks = true;
  const sent = [];
  const exec = async (cmd, args) => {
    if (cmd === 'open') { sent.push('open'); running = true; return { code: 0, stdout: '', stderr: '' }; }
    const script = args.filter((_, i) => args[i - 1] === '-e').join('\n');
    if (script.includes('"Spotify" is running) as text')) return { code: 0, stdout: `${running}\n`, stderr: '' };
    if (script.includes('name of current track')) {
      if (!stateWorks || (running && ++polls < answersAfter)) return { code: 1, stdout: '', stderr: 'not ready' };
      return { code: 0, stdout: `${state}|Song|Band|40\n`, stderr: '' };
    }
    sent.push(script);
    if (script.includes('to play') && playWorks) setTimeout(() => {}, 0), (state = 'playing');
    if (script.includes('to pause')) state = 'paused';
    return { code: 0, stdout: '', stderr: '' };
  };
  const mk = (extra = {}) => createMusic({ exec, platform: 'darwin', sleep: async () => {}, ...extra });
  assert.match(await mk()({ action: 'play' }), /Spotify reports: playing/);
  assert.equal(sent[0], 'open', 'Spotify was launched before playing');
  // never answers: honest, no key presses
  running = false; polls = -1e9; sent.length = 0;
  const never = await mk()({ action: 'play' });
  assert.match(never, /did not answer within 10 seconds/); assert.match(never, /Do NOT press keys/); assert.ok(!sent.some((x) => /to play/.test(x)), 'nothing was played');
  // state check cannot confirm: "could not check" + no keys, clicks or web pages
  running = true; polls = 0; answersAfter = 0; stateWorks = true;
  const flaky = createMusic({ exec: async (c, a) => { const s = a.filter((_, i) => a[i - 1] === '-e').join('\n'); return s.includes('name of current track') && playedOnce ? { code: 1, stdout: '', stderr: 'boom' } : exec(c, a); }, platform: 'darwin', sleep: async () => {} });
  var playedOnce = false; state = 'playing';
  const prev = exec; 
  const r = await createMusic({ exec: async (c, a) => { const s = a.filter((_, i) => a[i - 1] === '-e').join('\n'); if (s.includes('to pause')) playedOnce = true; return s.includes('name of current track') && playedOnce ? { code: 1, stdout: '', stderr: 'boom' } : prev(c, a); }, platform: 'darwin', sleep: async () => {} })({ action: 'pause' });
  assert.match(r, /could not check/); assert.match(r, /Do NOT press keys, click, or open web pages/);
  // state polling: a slow change is still seen as success
  playedOnce = false; state = 'playing'; let lag = 2;
  const slow = createMusic({ exec: async (c, a) => { const s = a.filter((_, i) => a[i - 1] === '-e').join('\n'); const out = await prev(c, a); if (s.includes('to pause')) { state = 'playing'; lag = 2; } if (s.includes('name of current track') && lag-- > 0) return { code: 0, stdout: 'playing|Song|Band|40\n', stderr: '' }; if (s.includes('name of current track')) return { code: 0, stdout: 'paused|Song|Band|40\n', stderr: '' }; return out; }, platform: 'darwin', sleep: async () => {} });
  assert.match(await slow({ action: 'pause' }), /Spotify reports: paused/);
}

// ---- duplicate effect calls in one take run once; read-only tools run every time
{
  let n = 0, reads = 0;
  const tools = [
    { name: 'play_music', parameters: z.object({ action: z.string() }), execute: async () => { n++; await new Promise((r) => setTimeout(r, 30)); return 'ok'; } },
    { name: 'read_file', parameters: z.object({}), execute: async () => { reads++; return 'x'; } },
  ];
  const [a, b] = await Promise.all([runLiveTool(tools, { name: 'play_music', args: { action: 'pause' } }), runLiveTool(tools, { name: 'play_music', args: { action: 'pause' } })]);
  assert.equal(n, 1); assert.match(b.text, /not run twice/); assert.equal(a.text.startsWith('ok'), true);
  await runLiveTool(tools, { name: 'play_music', args: { action: 'play' } }); assert.equal(n, 2, 'different args run');
  await runLiveTool(tools, { name: 'play_music', args: { action: 'pause' } }, { dedupeMs: 0 }); assert.equal(n, 3, 'outside the window runs again');
  await runLiveTool(tools, { name: 'read_file', args: {} }); await runLiveTool(tools, { name: 'read_file', args: {} }); assert.equal(reads, 2);
}

// ---- click points: bounds, and the 0–1000 grid mix-up
{
  const shot = { size: [1568, 980], scale: 'pixels' };
  assert.match(pointBoundsProblem(shot, 1700, 50), /outside the screenshot/);
  assert.match(pointBoundsProblem(shot, 50, -40), /outside/);
  assert.equal(pointBoundsProblem(shot, 1568, 980), null);
  // draw aimed at (1530, 87) px; the click (976, 56) is that point on a 0–1000 grid
  const msg = gridMixupProblem(shot, 976, 89, [[1530, 87]]);
  assert.match(msg, /click_at 1530, 87/);
  assert.equal(gridMixupProblem(shot, 976, 89, []), null, 'no draw, no judgement');
  assert.equal(gridMixupProblem(shot, 700, 500, [[1530, 87]]), null, 'unrelated point passes');
  assert.equal(gridMixupProblem(shot, 500, 500, [[500, 500]]), null, 'same place is not a mix-up');
  assert.equal(gridMixupProblem({ size: [800, 600], scale: 'pixels' }, 100, 100, [[130, 130]]), null, 'small screenshot: not applicable');
  assert.equal(gridMixupProblem({ size: [1000, 1000], scale: 'norm1000' }, 976, 89, [[1530, 87]]), null);
}
console.log('batch-a ok');

// ---- "type X into the text box" never routes to Docs
{
  const { namesDocs, DOCS_NOT_NAMED } = await import('../docs.mjs');
  for (const t of ['type hello into the text box', 'enter this in the field', 'write that in the box']) assert.equal(namesDocs(t), false, t);
  for (const t of ['write it in Google Docs', 'put it in a document', 'open docs and type it', 'save in docs.google.com/document/d/1']) assert.equal(namesDocs(t), true, t);
  assert.match(DOCS_NOT_NAMED, /focused text field of the front app/); assert.match(DOCS_NOT_NAMED, /do not open another app/);
}
