// Jarvis's computer: what may run there, the fallback, and a whole helper run "over SSH" (a fake ssh that runs the command in another home folder).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { canRunThere, createWorkplace, readSettings } from '../workplace.mjs';

process.env.JARVIS_TEST = '1';
const dist = fileURLToPath(new URL('../dist/', import.meta.url)), root = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-'));
const msg = (dir, more = {}) => ({ t: 'start', agent: { id: 'a1', type: 'maker', dir, userName: 'Sam', allow: true, returns: 'files', ...more.agent }, model: { provider: 'x', model: 'm', route: 'api', ...more.model }, content: more.content ?? 'Make a page' });

test('settings and what may run there', () => {
  assert.deepEqual(readSettings('jarvis-server', '~/k', { home: '/h', exists: () => true }), { host: 'jarvis-server', user: 'ubuntu', key: '/h/k' });
  assert.equal(readSettings('me@100.64.1.2', '/k', { exists: () => true }).user, 'me');
  for (const bad of ['-oProxyCommand=x', 'a b', 'x;rm', '']) assert.ok(readSettings(bad, '/k', { exists: () => true }).error, bad);
  assert.ok(readSettings('h', '/k.pub', { exists: () => true }).error); assert.ok(readSettings('h', '/k', { exists: () => false }).error);
  assert.equal(canRunThere(msg('/d')), true);
  assert.equal(canRunThere(msg('/d', { agent: { type: 'organizer' } })), false);
  assert.equal(canRunThere(msg('/d', { content: 'Read the screenshot on my Mac' })), false);
  assert.equal(canRunThere(msg('/d', { model: { route: 'claude-code' } })), false);
  assert.equal(canRunThere(msg('/d', { model: { baseUrl: 'http://localhost:1234/v1' } })), false);
});

// fake ssh: the last argument is the command; it runs with HOME set to the "server".
const server = path.join(root, 'server'); fs.mkdirSync(server);
const fakeSsh = path.join(root, 'ssh'); fs.writeFileSync(fakeSsh, `#!/bin/sh\nfor a; do c="$a"; done\nHOME=${server} exec sh -c "$c"\n`, { mode: 0o755 });
const app = path.join(root, 'app'); fs.mkdirSync(app);
for (const f of ['agentrun.mjs', 'package.json', 'node_modules']) if (fs.existsSync(dist + f)) fs.symlinkSync(dist + f, path.join(app, f));
fs.copyFileSync(new URL('../remote-bridge.mjs', import.meta.url), path.join(app, 'remote-bridge.mjs'));

function helper(wp, dir, env = {}) {
  const c = wp.fork(path.join(app, 'agentrun.mjs'), [], { stdio: ['ignore', 'pipe', 'pipe', 'ipc'], serialization: 'advanced', env: { ...process.env, ...env } });
  const got = []; let err = ''; c.stderr?.on('data', (d) => { err += d; });
  const over = new Promise((res) => c.on('close', (code) => res(code)));
  c.on('message', (m) => { got.push(m); if (m.t === 'ask') c.send({ t: 'reply', id: m.id, value: true }); if (m.t === 'creds') c.send({ t: 'reply', id: m.id, value: { apiKey: 'k' } }); });
  c.send(msg(dir)); return { got, over, err: () => err };
}

test('a server that does not answer: the job runs on the Mac and that is said once', async () => {
  const dead = path.join(root, 'dead'); fs.writeFileSync(dead, '#!/bin/sh\nexit 255\n', { mode: 0o755 });
  const said = [], started = [];
  const localFork = () => { const c = { connected: true, on(e, f) { if (e === 'close') setTimeout(f, 10, 0); }, send: (m) => started.push(m), kill() {} }; return c; };
  const wp = createWorkplace({ load: () => ({ host: 'h', user: 'u', key: '/k' }), save() {}, localFork, appDir: app, ssh: dead, tell: (x) => said.push(x), wait: 2000 }); await wp.ready;
  for (let i = 0; i < 2; i++) { const dir = fs.mkdtempSync(path.join(root, 'job')); await helper(wp, dir).over; }
  assert.equal(started.length, 2); assert.equal(said.length, 1); assert.equal(wp.view().state, 'down');
});

test('a whole helper on the server: files come back, paths are the Mac’s', { skip: !fs.existsSync(dist + 'agentrun.mjs') && 'run bundle.sh first', timeout: 90_000 }, async () => {
  const wp = createWorkplace({ load: () => ({ host: 'h', user: 'u', key: '/k' }), save() {}, localFork: () => assert.fail('it ran on the Mac'), appDir: app, ssh: fakeSsh });
  await wp.ready; assert.equal(await wp.test(), 'ok');
  const dir = fs.mkdtempSync(path.join(root, 'job')); for (const s of ['files', 'work', 'inputs']) fs.mkdirSync(path.join(dir, s));
  const h = helper(wp, dir, { ROAMIES_FAKE_AGENT: fileURLToPath(new URL('./fakeagent.mjs', import.meta.url)), FAKE_LOG: path.join(root, 'fake.log') });
  assert.equal(await h.over, 0, h.err());
  assert.equal(fs.readFileSync(path.join(dir, 'files/index.html'), 'utf8'), '<h1>Woof Co</h1>');
  const fin = h.got.find((m) => m.t === 'finish'); assert.ok(fin, JSON.stringify(h.got.slice(-3)) + h.err());
  assert.ok(!JSON.stringify(h.got).includes(server), 'no server path reaches the Mac'); assert.ok(h.got.find((m) => m.t === 'end' && m.ok));
});
