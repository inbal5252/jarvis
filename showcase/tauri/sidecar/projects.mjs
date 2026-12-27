// His projects: found on disk (a folder with a git history or a project file), read without running anything in them. What he wants from one
// (its goal, its next step) is kept in Data/projects.json. Everything here is facts and arithmetic: no model, nothing sent anywhere.
import fs from 'node:fs/promises';
import path from 'node:path';
import { clip } from './phrases.mjs';

export const ROOTS = ['Developer', 'Projects', 'Code', 'Sites', 'dev'];
const MARK = { 'package.json': 'JavaScript', 'Cargo.toml': 'Rust', 'pyproject.toml': 'Python', 'requirements.txt': 'Python', 'go.mod': 'Go', 'Package.swift': 'Swift', 'pom.xml': 'Java', 'Gemfile': 'Ruby', 'index.html': 'Web page', ProjectSettings: 'Unity', 'project.godot': 'Godot' };
const SKIP = new Set(['node_modules', 'Library', 'Applications', 'Movies', 'Music', 'Pictures', 'Public', 'Desktop', 'Documents', 'Downloads', 'Roamies', 'target', 'dist', 'build', 'Pods', 'venv', '__pycache__', 'vendor']);
const CODE = /\.(?:m?[jt]sx?|py|rs|go|swift|cs|java|rb|html|css|vue|svelte|c|cpp|h|md)$/i, DAY = 864e5, MAX = 120, FRESH = 5 * 60_000;
const words = (s) => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** run(cmd, args) → { ok, out }; files: { load(name), save(name, v) } */
export function createProjects({ home, run, files, now = Date.now, log = () => {} }) {
  let list = [], at = 0, scanning = null;
  const kept = () => files.load('projects') ?? {}, keep = (p, v) => { const all = kept(); all[p] = { ...all[p], ...v }; return files.save('projects', all); };
  // fsmonitor off: a repository can name a program there, and looking at one must never start it.
  const git = async (dir, ...a) => { const r = await run('git', ['-c', 'core.fsmonitor=false', '-C', dir, ...a]); return r.ok ? r.out.trim() : ''; };
  async function read(dir, names) {
    const isGit = names.includes('.git'), kind = Object.keys(MARK).filter((m) => names.includes(m)).map((m) => MARK[m])[0] ?? (names.some((n) => n.endsWith('.xcodeproj')) ? 'Xcode' : null);
    if (!isGit && !kind) return null;
    if (isGit && !(await fs.stat(path.join(dir, '.git')).catch(() => null))?.isDirectory()) return null; // a worktree: the same project a second time
    const p = { name: path.basename(dir), path: dir, kind: kind ?? 'Files', git: isGit, tests: names.some((n) => /^(?:tests?|spec|__tests__)$/i.test(n)), readme: names.find((n) => /^readme(?:\.\w+)?$/i.test(n)) ?? null };
    if (isGit) {
      const [last, dirty, week] = await Promise.all([git(dir, 'log', '-1', '--format=%ct%x09%s'), git(dir, 'status', '--porcelain'), git(dir, 'rev-list', '--count', '--since=7.days', 'HEAD')]);
      const [t, msg] = last.split('\t'); Object.assign(p, { touched: Number(t) * 1000 || 0, last: clip(msg ?? '', 90), dirty: dirty ? dirty.split('\n').length : 0, week: Number(week) || 0 });
    }
    if (!p.touched) p.touched = (await fs.stat(dir).catch(() => null))?.mtimeMs ?? 0;
    return p;
  }
  async function scan() {
    const out = [], seen = new Set();
    const look = async (dir, deep) => {
      if (out.length >= MAX || seen.has(dir)) return; seen.add(dir);
      const items = await fs.readdir(dir, { withFileTypes: true }).catch(() => []), names = items.map((x) => x.name), p = dir === home ? null : await read(dir, names).catch(() => null);
      if (p) return void out.push(p);
      if (deep > 0) for (const x of items) if (x.isDirectory() && !x.name.startsWith('.') && !SKIP.has(x.name)) await look(path.join(dir, x.name), deep - 1);
    };
    for (const r of ROOTS) await look(path.join(home, r), 2);
    await look(home, 1);
    list = out.sort((a, b) => b.touched - a.touched); at = now(); log('projects', { found: list.length }); return list;
  }
  const all = async (force = false) => { if (!force && now() - at < FRESH) return view(); scanning ??= scan().finally(() => { scanning = null; }); await scanning; return view(); };
  const view = () => { const k = kept(); return list.map((p) => ({ ...p, goal: k[p.path]?.goal ?? '', next: k[p.path]?.next ?? '', done: !!k[p.path]?.done, days: Math.floor((now() - p.touched) / DAY) })); };
  /** The project he means: its name, or most of its words. */
  async function find(name) {
    const l = await all(), q = words(name).replace(/^(?:my|the) | (?:project|app|game|site|repo)$/g, ''); if (!q) return null;
    return l.find((p) => words(p.name) === q) ?? l.find((p) => words(p.name).includes(q)) ?? l.find((p) => q.split(' ').every((w) => words(p.name).includes(w))) ?? null;
  }
  /** What is unfinished in the code itself: TODO and FIXME lines, at most 300 files read. */
  async function todos(dir, max = 40) {
    const out = []; let files_ = 0;
    const walk = async (d, deep) => {
      for (const x of await fs.readdir(d, { withFileTypes: true }).catch(() => [])) {
        if (out.length >= max || files_ >= 300) return; if (x.name.startsWith('.') || SKIP.has(x.name)) continue; const f = path.join(d, x.name);
        if (x.isDirectory()) { if (deep > 0) await walk(f, deep - 1); continue; }
        if (!CODE.test(x.name) || ((await fs.stat(f).catch(() => null))?.size ?? 1e9) > 400_000) continue; files_++;
        (await fs.readFile(f, 'utf8').catch(() => '')).split('\n').forEach((t, i) => { const m = /\b(TODO|FIXME|HACK)\b[:( ]*(.{3,140})/.exec(t); if (m && out.length < max) out.push({ file: path.relative(dir, f), line: i + 1, text: clip(m[2].trim(), 100) }); });
      }
    };
    await walk(dir, 6); return out;
  }
  /** The first plain lines of the README. */
  const about = async (p) => (p.readme ? clip((await fs.readFile(path.join(p.path, p.readme), 'utf8').catch(() => '')).split('\n').filter((l) => l.trim() && !/^[#!\[<|`>-]/.test(l.trim())).slice(0, 3).join(' '), 400) : '');
  /** What to work on, best first: a next step he wrote, work in progress, his goals' words; long quiet and "done" count against. minutes: the time he has. */
  function rank(l, { minutes = null, goals = [] } = {}) {
    const g = goals.flatMap((x) => words(x).split(' ')).filter((w) => w.length > 3);
    return l.filter((p) => !p.done).map((p) => {
      let s = Math.max(0, 14 - p.days) / 2; const why = [];
      if (p.next) { s += 6; why.push('you wrote down the next step'); } if (p.dirty) { s += 4; why.push(`${p.dirty} unsaved change${p.dirty === 1 ? '' : 's'}`); } if (p.week) { s += Math.min(4, p.week / 3); why.push(`${p.week} commit${p.week === 1 ? '' : 's'} this week`); }
      if (g.some((w) => words(`${p.name} ${p.goal}`).includes(w))) { s += 3; why.push('it matches a goal'); } if (minutes && minutes <= 30 && p.dirty && p.dirty < 15) s += 3;
      return { ...p, score: s, why };
    }).sort((a, b) => b.score - a.score);
  }
  /** Known holes and old packages, for a JavaScript project: npm looks, nothing is installed or changed. */
  async function deps(p) {
    if (!(await fs.stat(path.join(p.path, 'package.json')).catch(() => null))) return { ok: false, why: `${p.name} has no package.json, and JavaScript is the only kind I can check by myself.` };
    const js = async (...a) => { const r = await run('npm', [...a, '--json', '--prefix', p.path], { cwd: p.path, timeout: 90_000 }); try { return JSON.parse(r.out); } catch { return null; } };
    const [audit, old] = await Promise.all([js('audit'), js('outdated')]), v = audit?.metadata?.vulnerabilities;
    return { ok: !!v || !!old, holes: v ? { high: (v.high ?? 0) + (v.critical ?? 0), total: v.total ?? 0 } : null, worst: Object.values(audit?.vulnerabilities ?? {}).filter((x) => ['high', 'critical'].includes(x.severity)).map((x) => x.name).slice(0, 5),
      old: Object.entries(old ?? {}).filter(([, x]) => x?.latest).map(([n, x]) => ({ name: n, from: x.current ?? x.wanted, to: x.latest, major: String(x.latest).split('.')[0] !== String(x.current ?? x.wanted ?? '').split('.')[0] })), why: v || old ? '' : 'npm gave no answer. It needs the internet and an npm lock file.' };
  }
  return { all, view, find, todos, about, rank, deps, set: (p, v) => keep(p.path, v), git };
}
export const agoDays = (d) => (d <= 0 ? 'today' : d === 1 ? 'yesterday' : d < 60 ? `${d} days ago` : `${Math.round(d / 30)} months ago`);
