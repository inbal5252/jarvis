// The installer and its watchdog (scripts/jarvis-upgrade.sh), run for real on a throwaway folder with a stubbed build and a stubbed start.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.platform === 'win32') process.exit(0);
const script = fileURLToPath(new URL('../../scripts/jarvis-upgrade.sh', import.meta.url));
function run({ build = 'exit 0', starts = () => 'true', mode = 'install' } = {}) {
  const t = mkdtempSync(path.join(os.tmpdir(), 'upsh-')), src = path.join(t, 'src'), logs = path.join(t, 'logs'), point = path.join(t, 'root', 'restore-points', 'p1');
  const put = (f, text) => { mkdirSync(path.dirname(f), { recursive: true }); writeFileSync(f, text); };
  put(path.join(src, 'showcase/a.mjs'), mode === 'goback' ? 'new' : 'old');
  put(path.join(src, 'showcase/tauri/build.sh'), `#!/bin/bash\n${build}\n`); chmodSync(path.join(src, 'showcase/tauri/build.sh'), 0o755);
  put(path.join(point, 'old/showcase/a.mjs'), 'old'); put(path.join(point, 'new/showcase/a.mjs'), 'new'); put(path.join(point, 'new/showcase/added.mjs'), 'added');
  if (mode === 'goback') put(path.join(src, 'showcase/added.mjs'), 'added');
  put(path.join(point, 'files.txt'), 'showcase/a.mjs\nshowcase/added.mjs\n'); mkdirSync(logs);
  const log = `echo "2099-01-01T00:00:00.000Z start {}" >> "${logs}/2099-01-01.log"`;
  const r = spawnSync('bash', [script, point, mode], { encoding: 'utf8', timeout: 30_000, env: { ...process.env, HOME: t, ROAMIES_SRC_DIR: src, ROAMIES_LOGS: logs, UPGRADE_WAIT_S: '1', UPGRADE_SETTLE_S: '0', UPGRADE_START_CMD: starts(log, src), UPGRADE_ALIVE_CMD: 'true' } });
  const f = (x) => (existsSync(path.join(src, 'showcase', x)) ? readFileSync(path.join(src, 'showcase', x), 'utf8') : null);
  return { code: r.status, outcome: JSON.parse(readFileSync(path.join(t, 'root', 'result.json'), 'utf8')).outcome, a: f('a.mjs'), added: f('added.mjs'), mark: (m) => existsSync(path.join(point, m)) };
}
let r = run({ starts: (log) => log });
assert.deepEqual([r.code, r.outcome, r.a, r.added, r.mark('installed')], [0, 'installed', 'new', 'added', true]);
r = run({ build: 'grep -q old ../a.mjs' }); // only the old code builds
assert.deepEqual([r.outcome, r.a, r.added, r.mark('installed')], ['build_failed', 'old', null, false]);
r = run({ starts: (log, src) => `grep -q old "${src}/showcase/a.mjs" && ${log}` }); // the new one never writes its start line
assert.deepEqual([r.outcome, r.a, r.added, r.mark('installed')], ['rolled_back', 'old', null, false]);
r = run();
assert.equal(r.outcome, 'rollback_failed');
r = run({ mode: 'goback', starts: (log) => log });
assert.deepEqual([r.outcome, r.a, r.added, r.mark('reverted')], ['goback_done', 'old', null, true]);
console.log('upgrade script ok');
