// The Update Jarvis script itself, against a throwaway git repo with a stub build.sh and a stub cargo: checks
// that it builds new work already in the folder without downloading over it, refuses the wrong branch, stops plainly when the build fails, and on success
// preserves committed/uncommitted local work, builds offline and starts the app after the old one is gone. No real build. Run: npm test
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.platform === 'win32') { console.log('jarvisupdate-script skipped on Windows'); process.exit(0); }
const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'scripts', 'jarvis-update.sh');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-upd-'));
const env = { ...process.env, HOME: tmp, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
const git = (cwd, ...a) => execFileSync('git', a, { cwd, env, encoding: 'utf8' });
const B = 'jarvis/integration';
const origin = path.join(tmp, 'origin.git'), src = path.join(tmp, 'Developer', 'roamies-src'), work = path.join(tmp, 'work');
fs.mkdirSync(path.join(tmp, 'Developer'), { recursive: true });
git(tmp, 'init', '-q', '--bare', '-b', B, origin);
git(tmp, 'clone', '-q', origin, work);
git(work, 'checkout', '-q', '-b', B);
// A stub build.sh: "builds" a fake app that records that it ran, unless told to fail.
fs.mkdirSync(path.join(work, 'showcase/tauri'), { recursive: true });
fs.writeFileSync(path.join(work, 'showcase/tauri/build.sh'), `#!/bin/bash
echo "compiling stub"
[ -f "$HOME/break-build" ] && { echo "error: boom"; exit 3; }
mkdir -p src-tauri/target/debug
printf '#!/bin/bash\\necho started > "$HOME/started"\\n' > src-tauri/target/debug/roamies
chmod +x src-tauri/target/debug/roamies
`, { mode: 0o755 });
fs.writeFileSync(path.join(work, 'v.txt'), '1\n');
git(work, 'add', '-A'); git(work, 'commit', '-qm', 'one'); git(work, 'push', '-q', 'origin', B);
git(tmp, 'clone', '-q', '-b', B, origin, src);
fs.mkdirSync(path.join(tmp, '.cargo/bin'), { recursive: true });
fs.writeFileSync(path.join(tmp, '.cargo/bin/cargo'), '#!/bin/bash\nexit 0\n', { mode: 0o755 });

const run = (extra = {}) => { const r = spawnSync('/bin/bash', [SCRIPT], { env: { ...env, ...extra }, encoding: 'utf8', timeout: 60_000 }); return { code: r.status, out: r.stdout + r.stderr, fail: (r.stdout.match(/^FAIL (.*)$/m) ?? [])[1] }; };
const head = (d) => git(d, 'rev-parse', 'HEAD').trim();

// Missing checkout.
let r = run({ ROAMIES_SRC_DIR: path.join(tmp, 'nope') });
assert.equal(r.code, 1); assert.match(r.fail, /can't find the Jarvis source folder/);

// New work already in the folder: built as it is, nothing downloaded over it, the edit kept.
fs.appendFileSync(path.join(src, 'v.txt'), 'local edit\n');
const before = head(src);
r = run({ ROAMIES_APP_PID: '' });
assert.equal(r.code, 0, r.out); assert.match(r.out, /STEP Using the version already on this Mac/); assert.ok(!r.out.includes('Downloading'));
assert.ok(r.out.includes('compiling stub')); assert.equal(head(src), before); assert.match(fs.readFileSync(path.join(src, 'v.txt'), 'utf8'), /local edit/);
for (let i = 0; i < 40 && !fs.existsSync(path.join(tmp, 'started')); i++) await new Promise((res) => setTimeout(res, 250));
fs.rmSync(path.join(tmp, 'started'), { force: true });
git(src, 'checkout', '--', 'v.txt');
fs.writeFileSync(path.join(src, 'untracked.txt'), 'x'); // new files alone don't block

// Almost no space left: stops before building (a fake df on the PATH the script uses).
fs.writeFileSync(path.join(tmp, '.cargo/bin/df'), '#!/bin/bash\necho "Filesystem 1024-blocks Used Available Capacity Mounted"\necho "/dev/x 100 99 1200000 99% /"\n', { mode: 0o755 });
r = run(); assert.equal(r.code, 1); assert.match(r.fail, /only 1 GB free.*about 3 GB/); assert.ok(!r.out.includes('compiling stub'));
fs.rmSync(path.join(tmp, '.cargo/bin/df'));

// Wrong branch.
git(src, 'checkout', '-q', '-b', 'other');
r = run(); assert.equal(r.code, 1); assert.match(r.fail, /isn't on the jarvis\/integration branch/);
git(src, 'checkout', '-q', B);

// New upstream commit; a failing build leaves no launched app, and the message is plain.
fs.writeFileSync(path.join(work, 'v.txt'), '2\n'); git(work, 'commit', '-qam', 'two'); git(work, 'push', '-q', 'origin', B);
fs.writeFileSync(path.join(tmp, 'break-build'), '');
r = run({ ROAMIES_APP_PID: '' });
assert.equal(r.code, 1); assert.match(r.fail, /build didn't work, so I kept your current Jarvis running/);
assert.ok(!r.out.includes('DONE'));
await new Promise((res) => setTimeout(res, 1500));
assert.ok(!fs.existsSync(path.join(tmp, 'started')), 'a failed build starts nothing');

// Success: keeps this Mac’s exact source, builds, and starts the app once the old pid is gone.
fs.rmSync(path.join(tmp, 'break-build'));
const old = spawnSync('/bin/bash', ['-c', 'sleep 0.2 & echo $!'], { encoding: 'utf8' }).stdout.trim(); // a pid that is soon gone
r = run({ ROAMIES_APP_PID: old });
assert.equal(r.code, 0, r.out); assert.match(r.out, /^DONE$/m); assert.equal(head(src), before);
for (let i = 0; i < 40 && !fs.existsSync(path.join(tmp, 'started')); i++) await new Promise((res) => setTimeout(res, 250));
assert.ok(fs.existsSync(path.join(tmp, 'started')), 'the new app was started');

// Divergent local commits and an offline origin must still rebuild without touching history.
fs.writeFileSync(path.join(src, 'mine.txt'), 'm'); git(src, 'add', 'mine.txt'); git(src, 'commit', '-qm', 'mine');
fs.writeFileSync(path.join(work, 'v.txt'), '3\n'); git(work, 'commit', '-qam', 'three'); git(work, 'push', '-q', 'origin', B);
const localHead=head(src);git(src,'remote','set-url','origin',path.join(tmp,'offline-origin'));
r = run({ROAMIES_UPDATE_RESTART:'0'}); assert.equal(r.code,0,r.out); assert.equal(head(src),localHead);assert.match(r.out,/^DONE$/m);assert.doesNotMatch(r.out,/Downloading|Restarting Jarvis/);
assert.match(fs.readFileSync(path.join(src,'mine.txt'),'utf8'),/^m$/);

fs.rmSync(tmp, { recursive: true, force: true });
console.log('jarvisupdate-script ok');
