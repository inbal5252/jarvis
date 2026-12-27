// Jarvis changing himself (upgrade.mjs): the coding helper, tar and the installer are stubbed; the copies and files are real, in a temp folder.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { agentArgs, changedFiles, cleanEnv, copyTree, createUpgrade, findAgent, parseUpgrade, prune, readEvent, restorePoints, safetyProblem, sandboxProfile } from '../upgrade.mjs';

const tmp = mkdtempSync(path.join(os.tmpdir(), 'upgrade-test-'));
const put = (root, f, text) => { mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); writeFileSync(path.join(root, f), text); };
const S = 'showcase/tauri/sidecar';

// ---- what he says ----
for (const t of ['Jarvis, add a button that opens Waze', 'change how you say good morning', 'Can you fix the thing where you repeat yourself?', 'upgrade yourself to tell jokes', 'make the Home greeting say Hi']) assert.equal(parseUpgrade(t)?.kind, 'change', t);
for (const t of ['add a button to my website', 'add a meeting at 5', 'go back', 'update jarvis', 'open a new tab', 'fix my sleep', 'add a new tab for youtube']) assert.equal(parseUpgrade(t), null, t);
assert.equal(parseUpgrade('undo the last upgrade').kind, 'goback');
assert.equal(parseUpgrade('go back', { recent: true }).kind, 'goback');
assert.equal(parseUpgrade('stop the upgrade').kind, 'stop');

// ---- the helper ----
assert.equal(findAgent({ home: '/h', env: { PATH: '' }, there: (p) => p === '/h/.local/bin/claude' || p === '/usr/local/bin/codex' }).id, 'claude');
assert.equal(findAgent({ home: '/h', env: { PATH: '/x' }, there: (p) => p === '/x/opencode' }).id, 'opencode');
assert.equal(findAgent({ home: '/h', env: {}, there: () => false }), null);
assert.ok(agentArgs('claude', 'P', '/w').includes('acceptEdits'));
assert.ok(agentArgs('codex', 'P', '/w').includes('workspace-write'));
assert.ok(!agentArgs('claude', 'P', '/w').join(' ').includes('skip-permissions'));
assert.deepEqual(Object.keys(cleanEnv({ PATH: '/a', ANTHROPIC_API_KEY: 'x', GH_TOKEN: 'y', CLAUDECODE: '1' })).sort(), ['DISABLE_AUTOUPDATER', 'PATH']);
assert.match(sandboxProfile('/Users/i', '/Users/i/w'), /deny file-write\* \(subpath "\/Users\/i"\)/);
assert.equal(readEvent(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Edit', input: { file_path: '/a/panel.js' } }] } })).step, 'Changing panel.js');
assert.deepEqual(readEvent('not json'), {});

// ---- the copy leaves out secrets and built things ----
const src = path.join(tmp, 'src');
put(src, `${S}/app.mjs`, 'export const hello = 1;\n');
put(src, `${S}/test/ok.test.mjs`, 'process.exit(0);\n');
put(src, 'showcase/tauri/scripts/jarvis-upgrade.sh', '#!/bin/bash\n');
for (const f of [`${S}/.env`, `${S}/auth.json`, 'showcase/key.pem', 'showcase/tauri/src-tauri/target/x', `${S}/dist/y`, '.git/config']) put(src, f, 'SECRET');
const copy = path.join(tmp, 'copy'); await copyTree(src, copy);
for (const f of [`${S}/.env`, `${S}/auth.json`, 'showcase/key.pem', 'showcase/tauri/src-tauri/target/x', `${S}/dist/y`, '.git/config']) assert.ok(!existsSync(path.join(copy, f)), `not copied: ${f}`);
assert.ok(existsSync(path.join(copy, S, 'app.mjs')));
assert.deepEqual(await changedFiles(src, copy), []);

// ---- the safety gate ----
{
  const a = path.join(tmp, 'a'), b = path.join(tmp, 'b');
  const gate = async (file, before, after) => { if (before !== null) put(a, file, before); if (after !== null) put(b, file, after); return safetyProblem(a, b, [file]); };
  assert.match(await gate(`${S}/x.mjs`, 'Ask him before anything is sent. Old words.\n', 'Old words.\n'), /safety rules/);
  assert.equal(await gate(`${S}/y.mjs`, 'Ask him before anything is sent. Old words.\n', 'Ask him before anything is sent. New words.\n'), null);
  assert.match(await gate(`${S}/safety.mjs`, 'a', 'b'), /safety rules/);
  assert.match(await gate(`${S}/upgrade.mjs`, 'a', 'b'), /safety rules/);
  assert.match(await gate(`${S}/package.json`, '{}', '{"a":1}'), /built/);
  assert.match(await gate(`${S}/test/z.test.mjs`, 'x', null), /deleted a test/);
  assert.match(await gate('README.md', 'x', 'y'), /outside/);
}

// ---- the whole flow ----
function rig({ edit = (w) => put(w, `${S}/app.mjs`, 'export const hello = 2;\n'), answers = [true, true], testCode = () => 0 } = {}) {
  const root = mkdtempSync(path.join(tmp, 'root-')), calls = [], asked = [], said = [];
  let agentRuns = 0;
  const spawn = (cmd, args, opts) => {
    calls.push({ cmd, args, opts });
    const p = new EventEmitter(); p.stdout = new EventEmitter(); p.stderr = new EventEmitter(); p.pid = 999999; p.kill = () => {}; p.unref = () => {};
    if (cmd === '/bin/bash') return p; // the installer: never run here
    setImmediate(() => {
      let code = 0;
      if (cmd === '/bin/claude') { agentRuns++; edit(opts.cwd, agentRuns); p.stdout.emit('data', `${JSON.stringify({ type: 'result', result: 'done\nSUMMARY: Hello is new.' })}\n`); } else if (args[0] !== '--check') code = testCode(args[0], agentRuns);
      p.emit('close', code);
    });
    return p;
  };
  const u = createUpgrade({ home: tmp, src, root, logs: path.join(root, 'logs'), spawn, platform: 'darwin', sandbox: false, env: { PATH: '/bin' }, node: 'node', tar: async (f) => writeFileSync(f, 'tar'),
    there: (p) => p === '/bin/claude' || (p !== '/bin/codex' && existsSync(p)), say: (l) => said.push(l), ask: async (q) => { asked.push(q); return answers.length ? answers.shift() : null; } });
  return { u, root, calls, asked, said, runs: () => agentRuns };
}
const until = async (ok) => { for (let i = 0; i < 400 && !ok(); i++) await new Promise((r) => setTimeout(r, 10)); assert.ok(ok(), 'timed out'); };
const installers = (r) => r.calls.filter((c) => c.cmd === '/bin/bash');

{ // no yes, nothing happens
  const r = rig({ answers: [false] });
  assert.equal(await r.u.request('add a button that waves'), '');
  await until(() => r.u.view().phase === 'idle');
  assert.match(r.asked[0], /uses your Claude usage/);
  assert.equal(r.calls.length, 0); assert.deepEqual(readdirSync(r.root), []);
}
{ // yes, change in the copy, tests pass, second yes, restore point and installer
  const r = rig();
  await r.u.request('add a button that waves');
  await until(() => installers(r).length === 1);
  const agent = r.calls.find((c) => c.cmd === '/bin/claude');
  assert.ok(agent.opts.cwd.startsWith(r.root) && agent.opts.cwd !== src, 'never the running source');
  assert.equal(readFileSync(path.join(src, S, 'app.mjs'), 'utf8'), 'export const hello = 1;\n', 'the source is untouched until the installer');
  assert.match(r.asked[1], /Hello is new.*Install it\?/);
  const [point] = await restorePoints(r.root);
  assert.equal(readFileSync(path.join(point.dir, 'old', S, 'app.mjs'), 'utf8'), 'export const hello = 1;\n');
  assert.equal(readFileSync(path.join(point.dir, 'new', S, 'app.mjs'), 'utf8'), 'export const hello = 2;\n');
  assert.equal(readFileSync(path.join(point.dir, 'files.txt'), 'utf8'), `${S}/app.mjs\n`);
  assert.deepEqual(installers(r)[0].args.slice(1), [point.dir, 'install']);
  assert.equal(r.u.view().phase, 'installing');
  assert.match(await r.u.request('change how you talk'), /One at a time/);
  assert.match(r.u.stop(), /cannot stop/);
}
{ // the second yes is refused: nothing installed
  const r = rig({ answers: [true, false] });
  await r.u.request('add a button that waves');
  await until(() => r.asked.length === 2 && r.u.view().phase === 'idle');
  assert.equal(installers(r).length, 0);
}
{ // tests fail: one fix is asked, then it stops
  const r = rig({ testCode: (_f, runs) => (runs && _f.includes(`${path.sep}work${path.sep}`) ? 1 : 0) });
  await r.u.request('add a button that waves');
  await until(() => r.u.view().phase === 'idle' && r.runs() > 0);
  assert.equal(r.runs(), 2); assert.equal(installers(r).length, 0); assert.match(r.u.view().message, /did not pass my tests/);
}
{ // a test that fails without the change too does not block it
  const r = rig({ testCode: () => 1 });
  await r.u.request('add a button that waves');
  await until(() => installers(r).length === 1);
}
{ // safety rules removed: stop before testing
  put(src, `${S}/rule.mjs`, '// Never type passwords.\n');
  const r = rig({ edit: (w) => put(w, `${S}/rule.mjs`, '// nothing\n') });
  await r.u.request('change how you sign in');
  await until(() => r.u.view().phase === 'idle' && r.runs() > 0);
  assert.match(r.said.at(-1), /safety rules/); assert.equal(installers(r).length, 0);
}
{ // restore points: five stay, failed tries go; going back asks first
  const r = rig({ answers: [true] });
  for (let i = 1; i <= 7; i++) { const d = `restore-points/2026-01-0${i}-000000`; put(r.root, `${d}/info.json`, JSON.stringify({ title: `t${i}` })); put(r.root, `${d}/installed`, ''); put(r.root, `${d}/files.txt`, `${S}/app.mjs\n`); put(r.root, `${d}/old/${S}/app.mjs`, 'old'); put(r.root, `${d}/new/${S}/app.mjs`, 'new'); }
  put(r.root, 'restore-points/2026-01-09-000000/info.json', '{"title":"never made it"}');
  await prune(r.root);
  assert.deepEqual((await restorePoints(r.root)).map((p) => p.title), ['t7', 't6', 't5', 't4', 't3']);
  assert.equal(await r.u.goBack(), '');
  await until(() => installers(r).length === 1);
  assert.match(r.asked[0], /Go back to how I was before “t7”/);
  assert.equal(installers(r)[0].args.at(-1), 'goback');
}
{ // what happened is told once after the restart
  const r = rig();
  put(r.root, 'restore-points/2026-01-01-000000/info.json', '{"title":"waving"}');
  put(r.root, 'result.json', '{"outcome":"rolled_back","point":"2026-01-01-000000","told":false}');
  assert.equal(await r.u.announce(), true); await r.u.announce();
  assert.equal(r.said.length, 1); assert.match(r.said[0], /put your old one back/);
  put(r.root, 'result.json', `{"outcome":"restarting","point":"x","pid":${process.pid},"told":false}`);
  assert.equal(await r.u.announce(), false);
}
console.log('upgrade ok');
