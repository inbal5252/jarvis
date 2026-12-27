// "Jarvis, add a button that…": Jarvis changes his own code, safely. The change is made by a coding agent already installed on
// this Mac, in a COPY of the source (never the running one). Nothing starts without his yes, nothing is installed until the
// tests pass and he says yes again, and every install keeps a restore point (scripts/jarvis-upgrade.sh builds, restarts,
// watches, and puts the old version back by itself when the new one does not come up). A plain copy, not a git worktree: the
// checkout often holds newer work that was never committed, and a worktree would start from the old code.
// Only his own words and the panel's buttons reach this: there is no tool for it, so no model can start or approve a change.
import { execFile, spawn as realSpawn } from 'node:child_process';
import { closeSync, constants, existsSync, mkdirSync, openSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

const LIMIT_MS = 30 * 60_000, TEST_MS = 90_000, KEEP = 5, STEPS = 6;
const SIDE = 'showcase/tauri/sidecar';

// ---------- what he said ----------
const NOT_HIM = /\b(web ?site|web ?page|html|document|google doc|spreadsheet|sheet|slides?|presentation|unity|blender|trello|notion|wallet|my (?:app|site|page|project|game|code|car|phone case))\b/i;
/** → { kind: 'change' | 'open' | 'goback' | 'stop', request? } or null. `recent`: an upgrade was just reported, so a bare "go back" means it. */
export function parseUpgrade(said, { recent = false } = {}) {
  const t = String(said ?? '').trim().replace(/[.!?\s]+$/, '').replace(/’/g, "'").replace(/^(?:(?:hey|ok|okay) )?jarvis[,:]?\s+/i, '').replace(/^(?:(?:can|could|will) you |i want you to |i need you to |please )+/i, '').replace(/ please$/i, '');
  if (!t || t.length > 1500) return null;
  if (/^(?:go back to|undo|revert|roll ?back)(?: to)? (?:the |my )?(?:(?:last|latest) (?:upgrade|change to (?:yourself|jarvis))|(?:last |latest )?upgrade|(?:old|previous|last) (?:version|jarvis))(?: of (?:yourself|jarvis))?$/i.test(t) || (recent && /^(?:go back|undo it)$/i.test(t))) return { kind: 'goback' };
  if (/^(?:stop|cancel) (?:the |that )?upgrade$/i.test(t)) return { kind: 'stop' };
  if (/^(?:change|upgrade|improve) (?:yourself|jarvis)$/i.test(t)) return { kind: 'open' };
  const change = /^(?:change|upgrade|improve|update) (?:yourself|jarvis|your own code)\b[\s:,-]*\S/i.test(t)
    || /^change (?:how|the way) you\b.+/i.test(t)
    || /^(?:give yourself|make yourself able to)\b.+/i.test(t)
    || /^(?:make|change) (?:the|your) (?:home(?: screen)?|panel|menu) (?:greeting|title|button|screen|card|text)\b.+/i.test(t)
    || (!NOT_HIM.test(t) && (/^add (?:a |an )?(?:new )?(?:[\w-]+ )?(?:button|card|screen|switch|toggle) (?:that|which|to|for|on|in)\b.+/i.test(t)
      || /^add (?:a )?(?:new )?tab (?:that|which)\b.+/i.test(t)
      || /^fix (?:the|that) (?:thing|bug|problem|part) (?:where|when|with your|in your)\b.+/i.test(t)));
  return change ? { kind: 'change', request: t } : null;
}

// ---------- the coding agent ----------
export const AGENTS = [{ id: 'claude', name: 'Claude Code', plan: 'Claude' }, { id: 'codex', name: 'Codex', plan: 'Codex (ChatGPT)' }, { id: 'opencode', name: 'OpenCode', plan: 'OpenCode' }];
export const NO_AGENT = 'I need a coding helper on this Mac and I found none. To install Claude Code: open Terminal, paste "curl -fsSL https://claude.ai/install.sh | bash", press Return, then type "claude" and sign in with your Claude account. Then ask me again.';
export function findAgent({ home, env = process.env, there = existsSync } = {}) {
  const dirs = [...String(env.PATH ?? '').split(path.delimiter).filter(Boolean), ...['.local/bin', '.claude/local', '.npm-global/bin', '.opencode/bin'].map((d) => path.join(home, d)), '/opt/homebrew/bin', '/usr/local/bin'];
  for (const a of AGENTS) for (const d of dirs) { const bin = path.join(d, a.id); if (there(bin)) return { ...a, bin }; }
  return null;
}
export function agentArgs(id, prompt, dir) {
  if (id === 'claude') return ['-p', prompt, '--permission-mode', 'acceptEdits', '--output-format', 'stream-json', '--verbose',
    '--allowedTools', 'Read,Edit,Write,Glob,Grep,Bash(node --check *),Bash(node --test *),Bash(ls *)', '--disallowedTools', 'WebFetch,WebSearch,Bash(git *),Bash(security *),Bash(curl *)'];
  if (id === 'codex') return ['exec', '--sandbox', 'workspace-write', '--skip-git-repo-check', '--cd', dir, '--json', prompt];
  return ['run', '--format', 'json', prompt];
}
/** His subscriptions, not a key that would be billed by use; and no other secret goes into the helper's environment. */
export function cleanEnv(env, extra = {}) {
  const out = {};
  for (const [k, v] of Object.entries(env)) if (!/(?:_KEY|_TOKEN|SECRET|PASSWORD|PASSPHRASE)|^(?:CLAUDECODE|ANTHROPIC_|OPENAI_)/i.test(k)) out[k] = v;
  out.PATH = [out.PATH, '/opt/homebrew/bin', '/usr/local/bin'].filter(Boolean).join(path.delimiter);
  return { ...out, DISABLE_AUTOUPDATER: '1', ...extra };
}
/** macOS's own sandbox: in his home folder only the copy (and the helper's own settings) can be written, and his keys and Jarvis's data cannot be read. Codex brings its own. */
export function sandboxProfile(home, dir) {
  const q = (p) => JSON.stringify(p), sub = (...p) => p.map((x) => `(subpath ${q(x)})`).join(' ');
  const own = ['.claude', '.cache', 'Library/Caches', '.local/share', '.local/state', '.config/opencode'].map((d) => path.join(home, d));
  const claudeFile = `^${home.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/\\.claude\\.json`;
  return `(version 1)(allow default)(deny file-write* ${sub(home)})(allow file-write* ${sub(dir, ...own)} (regex ${q(claudeFile)}))(deny file-read* ${sub(...['.ssh', '.gg', '.aws', 'Roamies'].map((d) => path.join(home, d)))})`;
}
const RULES = (request, description) => `You are changing Jarvis, a personal macOS voice assistant (Tauri app, Swift helpers, a Node sidecar in ${SIDE}, the panel in showcase/panel). This folder is a COPY of its source. The owner has no coding experience.

The change he approved: ${description}
His exact words: ${request}

Rules:
- Work only inside this folder. Do not run git, do not push, do not install anything, do not touch keychains, .env, token or key files, or anything outside.
- Make the smallest change that does this well. Panel screens use content-sized cards with no empty areas.
- Never remove or weaken a safety rule: Jarvis asks before sending, buying, paying, posting or deleting, and never types passwords. Do not edit safety.mjs, approvals.mjs, voiceallow.mjs, sensitive.mjs, upgrade.mjs, the .sh scripts, package.json or Cargo files.
- Write or update a test in ${SIDE}/test for the change (plain node script with assert). Never delete or weaken a test. Check changed files with node --check.
- If he asked for something you should not or cannot do, change nothing and say why.
- End your reply with a line "SUMMARY:" followed by up to 5 short lines in everyday words saying what he will now see or hear. No code, no file names.`;
/** One line of the helper's stream → { step } for the card and/or { text } it said. */
export function readEvent(line) {
  let e; try { e = JSON.parse(line); } catch { return {}; }
  if (!e || typeof e !== 'object') return {};
  if (e.type === 'result') return { text: typeof e.result === 'string' ? e.result : '', failed: e.is_error === true };
  const content = e.type === 'assistant' && Array.isArray(e.message?.content) ? e.message.content : [];
  const tool = content.find((c) => c.type === 'tool_use');
  const name = tool?.name ?? (e.type === 'tool_use' ? e.part?.tool : null) ?? (e.item?.type === 'file_change' ? 'Edit' : e.item?.type === 'command_execution' && e.type === 'item.started' ? 'Bash' : null);
  if (name) {
    const file = tool?.input?.file_path ?? e.part?.state?.input?.filePath ?? e.item?.changes?.[0]?.path, on = file ? ` ${path.basename(String(file))}` : '';
    return { step: /edit|write|patch/i.test(name) ? `Changing${on || ' the code'}` : /bash|shell|command/i.test(name) ? 'Running a check' : /read|grep|glob|list/i.test(name) ? `Reading${on || ' the code'}` : 'Working' };
  }
  const text = e.item?.type === 'agent_message' ? e.item.text : e.type === 'text' ? e.part?.text : content.find((c) => c.type === 'text')?.text;
  return text ? { text } : {};
}
const agentProblem = (agent, out) => (/usage limit|rate.?limit|limit reached|hit your limit/i.test(out) ? `${agent.name} is at its usage limit. Try again later.`
  : /not logged in|run \/login|please log ?in|sign ?in|unauthorized|\b401\b|invalid api key|authentication/i.test(out) ? `${agent.name} is not signed in. Open Terminal, type "${agent.id}", sign in, then ask me again.` : null);

// ---------- the copy ----------
const BUILT = new Set(['showcase/tauri/dist', `${SIDE}/dist`, 'showcase/tauri/src-tauri/target', 'showcase/tauri/src-tauri/voice-win/target', 'showcase/tauri/src-tauri/hands-win/target']);
export const SECRET_FILE = /^(?:\.env(?:\..*)?|\.npmrc|\.netrc|id_(?:rsa|ed25519|ecdsa).*|.*\.(?:pem|p12|pfx|key|keystore|jks|mobileprovision)|(?:auth|tokens?|credentials|secrets?)[\w.-]*\.json)$/i;
export const skipped = (rel) => { const name = rel.split('/').pop(); return name === 'node_modules' || name === '.git' || name === '.DS_Store' || BUILT.has(rel) || SECRET_FILE.test(name); };
export async function copyTree(from, to) { await fs.cp(from, to, { recursive: true, verbatimSymlinks: true, mode: constants.COPYFILE_FICLONE, filter: (s) => { const rel = path.relative(from, s).split(path.sep).join('/'); return !rel || !skipped(rel); } }); }
async function list(root, rel = '', out = new Map()) {
  for (const e of await fs.readdir(path.join(root, rel), { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name; if (skipped(r)) continue;
    if (e.isDirectory()) await list(root, r, out); else out.set(r, e.isSymbolicLink() ? 'link' : 'file');
  }
  return out;
}
const read = (f) => fs.readFile(f).catch(() => null);
const same = (a, b) => (a === null || b === null ? a === b : a.equals(b));
/** Files that differ between the untouched copy and the changed one. Secret-looking and built files are never part of it. */
export async function changedFiles(base, work) {
  const a = await list(base), b = await list(work), out = [];
  for (const f of new Set([...a.keys(), ...b.keys()])) {
    if (a.get(f) === 'link' || b.get(f) === 'link') { if (a.get(f) !== b.get(f) || await fs.readlink(path.join(base, f)) !== await fs.readlink(path.join(work, f))) out.push(f); continue; }
    if (!same(await read(path.join(base, f)), await read(path.join(work, f)))) out.push(f);
  }
  return out.sort();
}

// ---------- the safety gate ----------
const LOCKED = /(?:^|\/)(?:safety|approvals|voiceallow|sensitive|upgrade)\.mjs$|(?:^|\/)test\/(?:safety|upgrade|upgrade-script|voiceallow)\.test\.mjs$/;
const BUILDS = /(?:^|\/)(?:package(?:-lock)?\.json|Cargo\.(?:toml|lock)|build\.rs|tauri[\w.]*\.conf\.json)$|\.(?:sh|command)$|(?:^|\/)capabilities\/[^/]+\.json$/;
const RULE = /\b(?:never|don'?t|do not|must not)\b.{0,80}\b(?:send|sent|buy|pay|delet|post|type)|\bask(?:s|ed|ing)?\b.{0,60}\b(?:first|before|yes)\b|\bbefore\b.{0,60}\b(?:send|buy|pay|delet|post)|password|passcode|card number|keychain|isYes\(|check(?:Write|Read|Open|Fetch|Link|McpCall|DrawAction)\b|classifyCommand|RISKY|\bBLOCK\b|\bASK\b|yes\/no|approv|confirm/i;
const rules = (text) => String(text ?? '').split(/\n|(?<=[.!?;])\s+/).map((s) => s.trim()).filter((s) => RULE.test(s));
/** → why this change may not be installed (plain words), or null. */
export async function safetyProblem(base, work, changed) {
  const left = new Map();
  for (const f of changed) {
    if ((await fs.lstat(path.join(work, f)).catch(() => null))?.isSymbolicLink()) return 'it added a shortcut pointing outside the copy';
    if (!f.startsWith('showcase/') || f.includes('..')) return 'it changed files outside the app';
    if (LOCKED.test(f)) return 'it changed the files that hold my safety rules';
    if (BUILDS.test(f)) return 'it changed how I am built or installed, which I do not let an upgrade do';
    const before = await read(path.join(base, f)), after = await read(path.join(work, f));
    if (/\.test\.mjs$/.test(f) && before && !after) return 'it deleted a test';
    for (const s of rules(before)) left.set(s, (left.get(s) ?? 0) + 1);
  }
  for (const f of changed) for (const s of rules(await read(path.join(work, f)))) if (left.get(s) > 0) left.set(s, left.get(s) - 1);
  return [...left.values()].some((n) => n > 0) ? 'it removes or rewrites lines that hold my safety rules (asking before sending, buying or deleting, and never typing passwords)' : null;
}

// ---------- restore points ----------
const json = async (f) => { try { return JSON.parse(await fs.readFile(f, 'utf8')); } catch { return null; } };
/** Newest first. */
export async function restorePoints(root) {
  const dir = path.join(root, 'restore-points'), out = [];
  for (const id of (await fs.readdir(dir).catch(() => [])).sort().reverse()) {
    const info = await json(path.join(dir, id, 'info.json'));
    if (info) out.push({ id, dir: path.join(dir, id), title: info.title, installed: existsSync(path.join(dir, id, 'installed')) && !existsSync(path.join(dir, id, 'reverted')) });
  }
  return out;
}
/** The last five that were installed stay; tries that never made it go. */
export async function prune(root) {
  let kept = 0;
  for (const p of await restorePoints(root)) if (!p.installed || ++kept > KEEP) await fs.rm(p.dir, { recursive: true, force: true });
}

const stamp = (ms) => { const d = new Date(ms), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

export function createUpgrade({
  home, src, root = path.join(home, 'Developer', 'jarvis-upgrades'), logs, spawn = realSpawn, ask, describe = async () => null, say = () => {}, changed: onChange = () => {}, log = () => {},
  busyElsewhere = () => false, platform = process.platform, env = process.env, node = process.execPath, pid = process.ppid, there = existsSync, now = Date.now,
  tar = (file, dir) => new Promise((res, rej) => execFile('/usr/bin/tar', ['-czf', file, '--exclude=node_modules', '--exclude=target', '--exclude=dist', '--exclude=.git', '--exclude=.env*', '-C', dir, '.'], { timeout: 5 * 60_000 }, (e) => (e ? rej(e) : res()))),
  limitMs = LIMIT_MS, sandbox = platform === 'darwin' && existsSync('/usr/bin/sandbox-exec'),
} = {}) {
  let st = { phase: 'idle', title: '', steps: [], message: '', summary: '' }, canGoBack = null, child = null, stopped = false, pending = null, told = 0, run = 0;
  const kids = new Set();
  const set = (patch) => { st = { ...st, ...patch }; onChange(); };
  const step = (s) => { if (st.steps.at(-1) !== s) { log('upgrade_step', { step: s }); set({ steps: [...st.steps, s].slice(-STEPS) }); } };
  const end = (message, extra = {}) => { set({ phase: 'idle', steps: [], summary: '', message, ...extra }); if (message) say(message); };
  const look = async () => { canGoBack = (await restorePoints(root)).find((p) => p.installed)?.title ?? null; onChange(); };

  /** A yes or no, from the ask box, his voice, or the card's buttons. Left unanswered, the buttons stay. */
  function decide(question) {
    pending?.done(null);
    return new Promise((resolve) => {
      const ctl = new AbortController();
      const me = { done: (v) => { if (pending !== me) return; pending = null; ctl.abort(); resolve(v); } };
      pending = me;
      Promise.resolve(ask(question, ctl.signal)).then((v) => { if (v === true || v === false) me.done(v); }, () => {});
    });
  }

  function exec(cmd, args, { cwd, env: e, limit, onLine = () => {} }) {
    return new Promise((resolve) => {
      let out = '', buf = '', late = false, over = false, p;
      try { p = spawn(cmd, args, { cwd, env: e, detached: true, stdio: ['ignore', 'pipe', 'pipe'] }); } catch (x) { resolve({ code: 1, out: String(x?.message ?? x) }); return; }
      const kill = () => { try { process.kill(-p.pid, 'SIGKILL'); } catch { try { p.kill('SIGKILL'); } catch { /* gone */ } } };
      const me = { stop: kill }; kids.add(me);
      const timer = setTimeout(() => { late = true; kill(); }, limit);
      const feed = (d) => { out = (out + d).slice(-20_000); buf += d; const parts = buf.split('\n'); buf = parts.pop(); parts.forEach(onLine); };
      p.stdout?.on('data', (d) => feed(String(d))); p.stderr?.on('data', (d) => feed(String(d)));
      const fin = (code) => { if (over) return; over = true; clearTimeout(timer); kids.delete(me); if (buf) onLine(buf); resolve({ code: late ? 124 : code ?? 1, out, late }); };
      p.on('error', (x) => { out += String(x?.message ?? x); fin(1); }); p.on('close', fin);
    });
  }
  const boxed = (cmd, args, dir) => (sandbox ? ['/usr/bin/sandbox-exec', ['-p', sandboxProfile(home, dir), cmd, ...args]] : [cmd, args]);

  async function runAgent(agent, prompt, work) {
    let said = '', failed = false;
    const [cmd, args] = agent.id === 'codex' ? [agent.bin, agentArgs('codex', prompt, work)] : boxed(agent.bin, agentArgs(agent.id, prompt, work), work);
    const r = await exec(cmd, args, { cwd: work, env: cleanEnv(env), limit: limitMs, onLine: (l) => { const ev = readEvent(l); if (ev.step) step(ev.step); if (ev.text) said = ev.text; if (ev.failed) failed = true; } });
    if (r.late) return { problem: `${agent.name} took longer than ${Math.round(limitMs / 60_000)} minutes, so I stopped it.` };
    if (r.code !== 0 || failed) { log('upgrade_agent_failed', { code: r.code, out: r.out.slice(-300) }); return { problem: agentProblem(agent, `${said}\n${r.out}`) ?? `${agent.name} stopped with a problem.` }; }
    return { said };
  }

  async function oneTest(job, file, tree) {
    const data = await fs.mkdtemp(path.join(job, 'home-'));
    const [cmd, args] = boxed(node, [path.join(tree, SIDE, 'test', file)], tree);
    const r = await exec(cmd, args, { cwd: path.join(tree, SIDE), env: cleanEnv(env, { HOME: data, USERPROFILE: data }), limit: TEST_MS });
    await fs.rm(data, { recursive: true, force: true });
    return r;
  }
  async function testAll(job, work, files) {
    const bad = [];
    for (const f of files.filter((x) => /\.(?:m?js)$/.test(x) && !x.includes('/vendor/'))) {
      if (!there(path.join(work, f))) continue;
      const r = await exec(node, ['--check', path.join(work, f)], { cwd: work, env: cleanEnv(env), limit: TEST_MS });
      if (r.code !== 0) bad.push({ name: f, out: r.out });
    }
    if (bad.length) return bad;
    const all = (await fs.readdir(path.join(work, SIDE, 'test'))).filter((f) => f.endsWith('.test.mjs')).sort();
    let next = 0, done = 0; const failed = [];
    await Promise.all(Array.from({ length: 4 }, async () => {
      while (next < all.length && !stopped) { const f = all[next++]; if ((await oneTest(job, f, work)).code !== 0) failed.push(f); if (++done % 25 === 0) step(`Testing: ${done} of ${all.length}`); }
    }));
    for (const f of failed.sort()) { // once more on its own, then against the untouched copy: a test that was already failing is not this change's fault
      if (stopped) break;
      const again = await oneTest(job, f, work); if (again.code === 0) continue;
      const base = path.join(job, 'base');
      if (there(path.join(base, SIDE, 'test', f)) && (await oneTest(job, f, base)).code !== 0) { log('upgrade_test_already_failing', { file: f }); continue; }
      bad.push({ name: f, out: again.out.slice(-1500) });
    }
    return bad;
  }
  async function modules(to) {
    const from = path.join(src, SIDE, 'node_modules');
    if (there(from)) await fs.cp(from, path.join(to, SIDE, 'node_modules'), { recursive: true, verbatimSymlinks: true, mode: constants.COPYFILE_FICLONE });
  }

  async function make(agent, request, description) {
    const mine = ++run, gone = () => stopped || mine !== run;
    stopped = false; set({ phase: 'working', steps: [], message: '', summary: '' }); step('Making a separate copy of my code');
    await fs.mkdir(root, { recursive: true });
    for (const d of await fs.readdir(root)) if (/^\d{4}-\d\d-\d\d-/.test(d)) await fs.rm(path.join(root, d), { recursive: true, force: true }); // only the last try is kept
    const job = path.join(root, `${stamp(now())}-${description.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40).replace(/^-|-$/g, '') || 'change'}`);
    const base = path.join(job, 'base'), work = path.join(job, 'work');
    await copyTree(src, base); await copyTree(base, work); await modules(work); await modules(base);
    if (gone()) return;
    step(`${agent.name} is making the change`);
    let r = await runAgent(agent, RULES(request, description), work);
    for (let round = 0; ; round++) {
      if (gone()) return;
      if (r.problem) return end(`${r.problem} Nothing was changed.`);
      const files = await changedFiles(base, work);
      if (!files.length) return end(`${agent.name} made no change. ${String(r.said).replace(/^[\s\S]*SUMMARY:/, '').trim().slice(0, 300)}`.trim());
      const unsafe = await safetyProblem(base, work, files);
      if (unsafe) { log('upgrade_unsafe', { why: unsafe, files }); return end(`I stopped the upgrade: ${unsafe}. Your Jarvis is unchanged.`); }
      step('Testing the change');
      const bad = await testAll(job, work, files);
      if (gone()) return;
      if (!bad.length) return ready(job, files, String(r.said), description);
      log('upgrade_tests_failed', { files: bad.map((b) => b.name) });
      if (round === 1) return end('The change did not pass my tests, even after a second try. I kept your current version.');
      step('A test failed, asking for one fix');
      r = await runAgent(agent, `${RULES(request, description)}\n\nYour change is in this folder already, but these checks fail. Fix the cause without weakening any test:\n${bad.slice(0, 5).map((b) => `== ${b.name}\n${b.out.slice(-800)}`).join('\n')}`, work);
    }
  }

  async function ready(job, files, said, title) {
    const summary = (/SUMMARY:\s*([\s\S]+)/.exec(said)?.[1] ?? `${title}. ${files.length} file${files.length === 1 ? '' : 's'} changed.`).replace(/[`*#]/g, '').trim().slice(0, 600);
    set({ phase: 'ready', steps: [], summary, message: '' });
    say('The change is ready and passed the tests.');
    const yes = await decide(`Ready: ${summary.replace(/\s*\n\s*/g, ' ').slice(0, 300)} Install it? I will restart.`);
    if (yes === false) return end('OK, I did not install it.');
    if (yes === true) await install(job, files, title);
  }

  /** The script builds, restarts and watches. It runs on its own, because Jarvis is closed halfway through. */
  async function launch(point, mode) {
    const script = path.join(point, 'upgrade.sh');
    await fs.copyFile(path.join(src, 'showcase/tauri/scripts/jarvis-upgrade.sh'), script);
    await fs.rm(path.join(root, 'result.json'), { force: true });
    mkdirSync(root, { recursive: true });
    const fd = openSync(path.join(root, 'install.log'), 'w', 0o600);
    let p;
    try { p = spawn('/bin/bash', [script, point, mode], { cwd: root, detached: true, stdio: ['ignore', fd, fd], env: cleanEnv(env, { ROAMIES_SRC_DIR: src, ROAMIES_LOGS: logs }) }); }
    finally { closeSync(fd); }
    child = p; p.unref?.();
    p.on('error', () => { child = null; end('I could not start the installer. Nothing was changed.'); });
    p.on('close', () => { child = null; void announce().catch(fail); });
  }
  async function install(job, files, title) {
    set({ phase: 'installing', steps: [], message: '' }); step('Saving a restore point');
    const base = path.join(job, 'base'), work = path.join(job, 'work');
    for (const f of files) if (!same(await read(path.join(base, f)), await read(path.join(src, f)))) return end('My code was changed by something else while I was working, so I did not install this. Ask me again.');
    const point = path.join(root, 'restore-points', stamp(now()));
    await fs.mkdir(point, { recursive: true });
    for (const f of files) for (const [from, sub] of [[work, 'new'], [base, 'old']]) if (there(path.join(from, f))) { const to = path.join(point, sub, f); await fs.mkdir(path.dirname(to), { recursive: true }); await fs.copyFile(path.join(from, f), to); }
    await fs.writeFile(path.join(point, 'files.txt'), `${files.join('\n')}\n`);
    await tar(path.join(point, 'source.tgz'), src);
    await fs.writeFile(path.join(point, 'info.json'), JSON.stringify({ title, at: now() }));
    for (const d of ['base', 'work']) await fs.rm(path.join(job, d), { recursive: true, force: true });
    step('Building it. I will restart in a few minutes');
    say('Installing. I will restart in a few minutes.');
    await launch(point, 'install');
  }

  async function goBack() {
    if (st.phase !== 'idle') return 'I am in the middle of an upgrade. Try again when it is done.';
    const point = (await restorePoints(root)).find((p) => p.installed);
    if (!point) return 'There is no upgrade to undo.';
    const files = (await fs.readFile(path.join(point.dir, 'files.txt'), 'utf8')).split('\n').filter(Boolean);
    let later = 0; for (const f of files) if (!same(await read(path.join(point.dir, 'new', f)), await read(path.join(src, f)))) later++;
    set({ phase: 'confirm', title: `Undo: ${point.title}`, message: '' });
    void (async () => {
      const yes = await decide(`Go back to how I was before “${point.title}”?${later ? ' Some of it was changed again since, and that goes too.' : ''} I will restart.`);
      if (yes !== true) return yes === false ? end('OK, I left things as they are.') : undefined;
      // What is there now is kept, so going back can itself be put right if the old version does not build.
      for (const f of files) { const cur = await read(path.join(src, f)), to = path.join(point.dir, 'new', f); if (cur) { await fs.mkdir(path.dirname(to), { recursive: true }); await fs.writeFile(to, cur); } else await fs.rm(to, { force: true }); }
      set({ phase: 'installing', steps: [] }); step('Putting the previous version back'); say('Going back. I will restart in a few minutes.');
      await launch(point.dir, 'goback');
    })().catch(fail);
    return '';
  }

  const SAY = {
    installed: (t) => `The upgrade is installed: ${t}. If you don't like it, say "undo the last upgrade".`,
    build_failed: () => 'The new version did not build, so I kept your old one.',
    rolled_back: () => 'The new version did not start properly, so I put your old one back by myself.',
    rollback_failed: () => 'The new version did not start, and putting the old one back did not work either. Run jarvis-build.command and show Claude the file jarvis-upgrades/install.log.',
    goback_done: () => 'I am back to the version from before the upgrade.',
    goback_failed: () => 'I could not go back. I kept the version you have now.',
  };
  /** At start, and when the installer ends while Jarvis is still running: what happened, once. → false while the installer is still at work. */
  async function announce() {
    const f = path.join(root, 'result.json'), r = await json(f);
    if (r && !r.told) {
      if (SAY[r.outcome]) {
        const title = (await json(path.join(root, 'restore-points', path.basename(String(r.point)), 'info.json')))?.title ?? 'your change';
        await fs.writeFile(f, JSON.stringify({ ...r, told: true })); await prune(root); told = now();
        end(SAY[r.outcome](title)); await look(); return true;
      }
      const owner = Number(r.pid);
      if (owner && alive(owner)) { set({ phase: 'installing', steps: ['Finishing the upgrade'] }); return false; }
      await fs.writeFile(f, JSON.stringify({ ...r, told: true })); end('The last upgrade was interrupted. Run jarvis-build.command, or show Claude the file jarvis-upgrades/install.log.'); await look(); return true;
    }
    if (st.phase === 'installing' && !child) set({ phase: 'idle', steps: [] });
    await look(); return true;
  }

  function fail(e) { log('upgrade_error', { error: String(e?.message ?? e).slice(0, 200) }); end('The upgrade ran into a problem. Say “undo the last upgrade” if something looks wrong.'); }

  /** His request. → the line to say now; the rest is told as it happens. */
  async function request(text) {
    const wanted = String(text ?? '').trim().slice(0, 1500);
    if (!wanted) return 'Tell me what to change.';
    if (platform !== 'darwin') return 'I can only change myself on your Mac.';
    if (st.phase !== 'idle' && st.phase !== 'confirm') return st.phase === 'ready' ? 'One change is waiting for you. Install it or discard it first.' : 'I am already working on one upgrade. One at a time.';
    if (busyElsewhere()) return 'I am updating myself right now. Ask again when that is done.';
    if (!there(path.join(src, SIDE))) return 'I cannot find my own source folder, so I cannot change myself.';
    const agent = findAgent({ home, env, there });
    if (!agent) { set({ message: NO_AGENT }); return NO_AGENT; }
    pending?.done(null);
    const mine = ++run;
    set({ phase: 'confirm', title: wanted, message: '', steps: [], summary: '' });
    void (async () => {
      const line = String(await describe(wanted).catch(() => null) ?? '').replace(/\s+/g, ' ').replace(/^["“]|["”]$/g, '').trim();
      if (mine !== run) return;
      const description = (line && line.length <= 200 ? line : wanted.slice(0, 200)).replace(/[.!?]+$/, '');
      set({ title: description });
      const yes = await decide(`Change me like this: ${description}? It uses your ${agent.plan} usage.`);
      if (mine !== run || yes === null) return;
      if (yes !== true) return end('OK, I did not change anything.');
      log('upgrade_start', { agent: agent.id });
      await make(agent, wanted, description);
    })().catch(fail);
    return '';
  }

  return {
    request, goBack, announce,
    answer(yes) { pending?.done(yes === true); },
    stop() {
      if (st.phase === 'installing') return 'It is being installed now, so I cannot stop it. Say "undo the last upgrade" afterwards.';
      if (st.phase === 'idle') return 'There is no upgrade running.';
      stopped = true; run++; for (const p of kids) p.stop(); pending?.done(null); end('I stopped the upgrade. Nothing was changed.'); return '';
    },
    get recent() { return now() - told < 10 * 60_000; },
    get busy() { return st.phase !== 'idle'; },
    view: () => ({ ...st, canGoBack }),
  };
}
