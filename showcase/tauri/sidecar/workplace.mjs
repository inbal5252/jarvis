// One place where long jobs run. Without a server: this Mac, as always. With "Jarvis's computer" (a Linux server he reaches over Tailscale and SSH):
// helpers whose work needs no Mac app run there. The Mac stays the brain: it starts the helper, answers its questions and takes the results back.
// The server does not answer within 10 seconds → the same job runs on the Mac, said once.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { existsSync, readFileSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const SECRET_NAME = 'jarvis-computer';
const WAIT = 10_000;
const HOST = /^[A-Za-z0-9][A-Za-z0-9._-]{0,100}$/, USER = /^[a-z_][a-z0-9_-]{0,31}$/i;
/** Work that only this Mac can do. Better on the Mac once too often than a job that fails on the server. */
export const NEEDS_MAC = /\b(?:my mac|this mac|the mac|on the screen|my screen|screenshot|finder|keynote|pages document|numbers spreadsheet|imovie|garageband|final cut|xcode|safari|google chrome|apple notes|reminders app|my calendar|imessage|whatsapp|my desktop|my downloads|my documents|photos app)\b/i;

/** "ubuntu@jarvis-server" or "100.64.1.2" + key path → { host, user, key } or { error } */
export function readSettings(address, key, { home = os.homedir(), exists = existsSync } = {}) {
  const [a, b] = String(address ?? '').trim().split('@'), user = b === undefined ? 'ubuntu' : a, host = b === undefined ? a : b;
  if (!HOST.test(host ?? '') || !USER.test(user)) return { error: 'That is not an address I can use. Type the Tailscale name or number, like jarvis-server or 100.64.1.2.' };
  const file = String(key ?? '').trim().replace(/^["']|["']$/g, '').replace(/^~(?=\/)/, home);
  if (!path.isAbsolute(file) || !exists(file)) return { error: 'I found no key file there. Type where it is, like ~/.ssh/jarvis.' };
  if (file.endsWith('.pub')) return { error: 'That is the public half. Give me the file without .pub at the end.' };
  return { host, user, key: file };
}

/** May this helper run on the server? m: the start message agents.mjs sends. */
export function canRunThere(m) {
  const a = m?.agent, md = m?.model; if (!a || !md) return false;
  if (!['researcher', 'maker'].includes(a.type) || a.screen) return false;
  if (md.route === 'claude-code' || /\/\/(?:localhost|127\.|0\.0\.0\.0|\[::1\])/.test(md.baseUrl ?? '')) return false;
  const text = typeof m.content === 'string' ? m.content : (m.content ?? []).map((p) => p?.text ?? '').join(' ');
  return !text.includes('What it is about:') && !NEEDS_MAC.test(text); // "about": a folder on this Mac that was not copied
}

const swap = (o, from, to) => JSON.parse(JSON.stringify(o).split(JSON.stringify(from).slice(1, -1)).join(JSON.stringify(to).slice(1, -1)));
const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

/**
 * load() → { host, user, key } | null (from the key store), save(o | null), localFork: node's fork, appDir: the folder with agentrun.mjs, node_modules and remote-bridge.mjs.
 */
export function createWorkplace({ load, save, localFork, appDir, spawnIt = spawn, ssh = 'ssh', tar = 'tar', tell = () => {}, log = () => {}, changed = () => {}, wait = WAIT }) {
  let set = null, state = 'unset', home = null, saidDown = false, version = null;
  const ready = Promise.resolve().then(load).then((s) => { set = s?.host ? s : null; if (set) state = 'unknown'; }).catch(() => {});
  const args = (s, cmd) => ['-i', s.key, '-o', 'BatchMode=yes', '-o', `ConnectTimeout=${Math.ceil(wait / 1000)}`, '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=4', `${s.user}@${s.host}`, cmd];
  const done = (p, ms) => new Promise((res) => {
    let out = '', err = ''; const t = ms ? setTimeout(() => { p.kill('SIGKILL'); res({ ok: false, out, err: 'no answer' }); }, ms) : null;
    p.stdout?.on('data', (d) => { out += d; }); p.stderr?.on('data', (d) => { err += d; });
    p.on('error', (e) => { clearTimeout(t); res({ ok: false, out, err: String(e.message) }); });
    p.on('close', (code) => { clearTimeout(t); res({ ok: code === 0, out, err }); });
  });
  const run = (cmd, ms) => done(spawnIt(ssh, args(set, cmd), { stdio: ['ignore', 'pipe', 'pipe'] }), ms);
  /** → 'unset' | 'ok' | 'down' | 'nonode' */
  async function test() {
    await ready; if (!set) return (state = 'unset');
    const r = await run('echo "$HOME"; command -v node >/dev/null && echo NODE', wait), lines = r.out.trim().split('\n');
    state = !r.ok && !r.out ? 'down' : lines.includes('NODE') ? 'ok' : 'nonode';
    home = lines[0] || null; if (state === 'ok') saidDown = false;
    log('computer', { event: state, ...(state === 'down' ? { error: r.err.slice(0, 160) } : {}) }); changed(); return state;
  }
  const down = () => { if (saidDown) return; saidDown = true; tell('Jarvis’s computer is not answering, so I am doing the work on this Mac.'); };
  /** tar here | tar there (or the other way round). */
  async function pipe(from, to) {
    from.stdout.pipe(to.stdin); to.stdin.on('error', () => {}); const [a, b] = await Promise.all([done(from, 0), done(to, 180_000)]);
    if (!a.ok || !b.ok) throw new Error(`copy failed: ${(a.err || b.err).slice(0, 160)}`);
  }
  // (done() also reads stdout; on the sending side the pipe takes the same bytes, which is fine for a stream in flowing mode.)
  const send = (dir, names, remote) => pipe(spawnIt(tar, ['-C', dir, '-cf', '-', ...names], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, COPYFILE_DISABLE: '1' } }), spawnIt(ssh, args(set, `mkdir -p ${q(remote)} && tar -C ${q(remote)} -xf -`), { stdio: ['pipe', 'pipe', 'pipe'] }));
  const take = (remote, names, dir) => pipe(spawnIt(ssh, args(set, `cd ${q(remote)} && tar --exclude=.agent.json --exclude=history.md -cf - ${names.join(' ')}`), { stdio: ['ignore', 'pipe', 'pipe'] }), spawnIt(tar, ['-C', dir, '-xf', '-'], { stdio: ['pipe', 'pipe', 'pipe'] }));
  async function putApp() {
    version ??= createHash('sha256').update(readFileSync(path.join(appDir, 'agentrun.mjs'))).update(readFileSync(path.join(appDir, 'remote-bridge.mjs'))).digest('hex').slice(0, 12);
    const at = `${home}/jarvis/app/${version}`;
    if (!(await run(`test -f ${q(`${at}/.ok`)}`, wait)).ok) {
      const names = ['agentrun.mjs', 'remote-bridge.mjs', 'node_modules', 'package.json'].filter((n) => existsSync(path.join(appDir, n)));
      await send(appDir, names, at); await run(`touch ${q(`${at}/.ok`)}`, wait);
    }
    return at;
  }
  /** What agents.mjs gets instead of node's fork: the same shape of child, wherever the helper really runs. */
  function fork(runner, argv, opts) {
    if (!set) return localFork(runner, argv, opts);
    const child = new EventEmitter(), queue = []; let target = null, killed = false, started = false, closed = false;
    child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); child.connected = true;
    const close = (code, signal = null) => { if (closed) return; closed = true; child.connected = false; child.emit('close', code, signal); };
    const local = (first) => {
      if (killed) return close(null, 'SIGTERM');
      const c = localFork(runner, argv, opts);
      c.stdout?.on('data', (d) => child.stdout.emit('data', d)); c.stderr?.on('data', (d) => child.stderr.emit('data', d));
      c.on('message', (m) => child.emit('message', m)); c.on('error', (e) => child.emit('error', e)); c.on('close', close);
      target = { send: (m) => { if (c.connected) c.send(m); }, kill: (s) => c.kill(s) };
      target.send(first); for (const m of queue.splice(0)) target.send(m);
    };
    async function start(msg) {
      const dir = msg.agent?.dir; let remote;
      try {
        if (!dir || !statSync(dir).isDirectory() || !canRunThere(msg)) return local(msg);
        if ((await test()) !== 'ok') { down(); return local(msg); }
        const app = await putApp(); remote = `${home}/jarvis/jobs/${createHash('sha256').update(dir).digest('hex').slice(0, 16)}`;
        await send(dir, ['.'], remote);
        if (killed) return close(null, 'SIGTERM');
        const p = spawnIt(ssh, args(set, `cd ${q(app)} && exec node remote-bridge.mjs`), { stdio: ['pipe', 'pipe', 'pipe'] });
        let buf = '';
        p.stdin.on('error', () => {}); p.stdout.setEncoding?.('utf8');
        p.stdout.on('data', (d) => {
          buf += d; for (let i; (i = buf.indexOf('\n')) >= 0;) {
            const line = buf.slice(0, i); buf = buf.slice(i + 1); if (!line.startsWith('@J')) continue;
            let m; try { m = swap(JSON.parse(line.slice(2)), remote, dir); } catch { continue; } child.emit('message', m);
          }
        });
        p.stderr.on('data', (d) => child.stderr.emit('data', d));
        p.on('error', (e) => child.emit('error', e));
        p.on('close', async (code, signal) => { // the results come back first (also the part of a stopped job)
          try { await take(remote, ['files', 'work'], dir); } catch (e) { log('computer', { event: 'copy_back_failed', error: String(e.message).slice(0, 160) }); code = code || 1; }
          close(code, signal);
        });
        const put = (m) => p.stdin.write(`${JSON.stringify(m)}\n`);
        put({ msg: swap(msg, dir, remote), env: { ROAMIES_AGENT: opts?.env?.ROAMIES_AGENT ?? '', ...(opts?.env?.ROAMIES_FAKE_AGENT && process.env.JARVIS_TEST ? { ROAMIES_FAKE_AGENT: opts.env.ROAMIES_FAKE_AGENT, FAKE_LOG: opts.env.FAKE_LOG ?? '' } : {}) } });
        target = { send: (m) => put(swap(m, dir, remote)), kill: (s) => p.kill(s) };
        for (const m of queue.splice(0)) target.send(m);
        log('computer', { event: 'job_there' });
      } catch (e) { log('computer', { event: 'fell_back', error: String(e?.message ?? e).slice(0, 160) }); down(); local(msg); }
    }
    child.send = (m, cb) => { if (!started) { started = true; void start(m); } else if (target) target.send(m); else queue.push(m); cb?.(); return true; };
    child.kill = (signal = 'SIGTERM') => { killed = true; if (target) target.kill(signal); else close(null, signal); return true; };
    return child;
  }
  return {
    ready, fork, test,
    async configure(address, key) {
      if (/^(?:off|none|remove)$/i.test(String(address ?? '').trim())) { await save(null); set = null; state = 'unset'; changed(); return 'Removed. Long jobs run on this Mac again.'; }
      const s = readSettings(address, key); if (s.error) return s.error;
      await ready; await save(s); set = s; state = 'unknown'; saidDown = false; home = null;
      return say(await test());
    },
    say: async () => say(await test()),
    view: () => ({ state: set ? state : 'unset', host: set?.host ?? null }),
  };
  function say(s) { return { unset: 'Jarvis’s computer is not set up. Long jobs run on this Mac.', ok: 'Jarvis’s computer answers. Long jobs that need no Mac apps run there now.', down: 'It does not answer. Check that it is on and that Tailscale is connected on both.', nonode: 'It answers, but it is not ready. Run the server setup on it once.' }[s]; }
}
