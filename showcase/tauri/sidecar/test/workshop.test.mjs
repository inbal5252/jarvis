// The workshop end to end with a fake Mac: real files, real git and tar, invented helpers and models.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { createWorkshop, freeBlocks, friction, interests } from '../workshop.mjs';
import { PLAYBOOKS, parsePlay, sealPage } from '../playbooks.mjs';
import { FILL } from '../workshop.mjs';
import { readHealth, installApp } from '../macdoctor.mjs';
import { parseTrigger } from '../triggers.mjs';
import { parseSnap, safeTab } from '../snapshots.mjs';
import { createUndo, isUndo } from '../undo.mjs';
import { readVideo } from '../videoread.mjs';
import { moreCards, offered } from '../moretabs.mjs';

const home = await fs.mkdtemp(path.join(os.tmpdir(), 'shop-')), dir = path.join(home, 'Roamies'), DAY = 864e5;
const run = (cmd, args, o = {}) => new Promise((res) => execFile(cmd, args, { cwd: o.cwd }, (e, out, err) => res({ ok: !e, out: String(out), err: String(err) })));
const g = (d, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-C', d, ...a], { encoding: 'utf8' });
const app = path.join(home, 'Developer', 'space-cats'); await fs.mkdir(path.join(app, 'node_modules'), { recursive: true });
await fs.writeFile(path.join(app, 'package.json'), '{}'); await fs.writeFile(path.join(app, 'main.js'), 'let a = 1; // TODO: add sound\n'); await fs.writeFile(path.join(app, '.env'), 'KEY=secret'); await fs.writeFile(path.join(app, 'README.md'), '# Space cats\nA game about cats in space.\n'); await fs.writeFile(path.join(app, 'node_modules', 'x.js'), 'x');
g(app, 'init', '-q'); g(app, 'add', 'main.js', 'README.md', 'package.json'); g(app, 'commit', '-qm', 'first cats');
const old = path.join(home, 'old-site'); await fs.mkdir(old); await fs.writeFile(path.join(old, 'index.html'), '<p>hi'); const past = new Date(Date.now() - 90 * DAY); await fs.utimes(old, past, past);

let mem = {}, told = [], saidAs = [], started = [], yes = true, asked = [], clip = '', front = { app: 'Chrome', title: 'Cats', url: 'https://example.com/cats' }, away = false, idle = 0, tasks = [], opened = [], given = [], facts = [], answer = 'an answer', launched = [], n = 0, working = [];
const agents = { list: () => working, start: async (o) => { if (o.subagent === 'nobody') throw new Error('no subagent'); const a = { id: `a${++n}`, dir: path.join(dir, 'Agents', `a${n}`), state: 'working', title: o.title, model: { provider: 'x', model: 'm' }, ...o }; await fs.mkdir(path.join(a.dir, 'files'), { recursive: true }); started.push(a); return a; } };
const d = { home, dir, run, files: { load: (k) => mem[k], save: async (k, v) => { mem[k] = v; } }, agents, ask: async (s, t) => { asked.push(t); return answer; }, undo: createUndo(), clipboard: { read: async () => clip, write: async (t) => { clip = t; return true; } }, secret: (t) => /password|sk-/.test(t),
  there: async (p) => fs.stat(p).then(() => true, () => false), thereSync: (p) => p === '/opt/homebrew/bin/brew', choose: async () => 'Explain', yes: async () => yes, front: async () => front, isPrivate: (f) => /bank/i.test(f.title ?? ''), idle: async () => idle, away: () => away, battery: async () => 50, windows: async () => [{ app: 'Chrome', title: 'Cats', bounds: [0, 0, 5, 5], id: 1 }, { app: 'Notes', title: 'My bank', bounds: [1, 1, 5, 5] }],
  tabs: async () => ['https://example.com/a', 'https://x.com/?token=abc', 'chrome://settings'], launch: async (a) => { launched.push(a); }, openUrl: async (u) => { opened.push(u); }, openFile: async (f) => { opened.push(f); }, place: async () => {}, tell: (x) => told.push(x), say: (t) => saidAs.push(t), note: (t) => told.push(t), phone: { on: () => true, give: async (x) => given.push(x) },
  material: async () => ({ ok: true, text: 'Shalom, please send the report by Sunday' }), facts: () => facts, addFact: async (t) => { const f = { id: `f${facts.length}`, text: t }; facts.push(f); return f; }, dropFact: async (id) => { facts = facts.filter((f) => f.id !== id); }, decisions: async () => [{ text: 'I decided to use Godot, because it is free' }], keepDecision: async () => 'ok', search: async () => [], events: async () => [], goals: () => ['Finish the cats game'], tasks: async () => tasks, task: async () => ({ events: [] }), points: async () => [], addJob: async (j) => { mem.job = j; }, calendarAdd: async () => true, remember: async (t) => { mem.todo = t; }, rightClick: { on: () => false, add: async () => 'ok', drop: async () => 'ok' }, ghost: async () => 'private', ready: () => true, wait: async () => {}, video: async (o) => `watched ${o.url}`, parseSkill: (t) => ({ name: 's', description: 'x', steps: t }), screenSkill: () => null, saveSkill: async (s) => { mem.skill = s; } };
const w = createWorkshop(d), say = async (t, o) => (await w.said(t, o)) ?? null;

// Projects: found, described, ranked; secrets and node_modules never leave with the copy.
assert.match(await say('my projects'), /2 projects.*space-cats \(today\)/); assert.match(await say('how is my project space cats'), /first cats.*add sound/s);
assert.match(await say('next step for space cats is draw the ship'), /Kept/); assert.match(await say('what should I work on'), /space-cats.*draw the ship/); assert.match(await say("what's left for space cats"), /draw the ship.*add sound/s); assert.match(await say('forgotten projects'), /old-site/);
assert.match(await say('hunt bugs in space cats'), /helper is on it/); const bug = started.at(-1); assert.equal(bug.subagent, 'builder');
const inside = execFileSync('tar', ['-tzf', bug.inputs[0]], { encoding: 'utf8' }); assert.match(inside, /main\.js/); assert.doesNotMatch(inside, /\.env|node_modules|\.git/);
// Its changes wait for a yes, go in, and come out again.
await fs.writeFile(path.join(bug.dir, 'files', 'changes.patch'), 'diff --git a/main.js b/main.js\n--- a/main.js\n+++ b/main.js\n@@ -1 +1 @@\n-let a = 1; // TODO: add sound\n+let a = 2;\n');
await w.ended({ ...bug, state: 'done' }); assert.match(told.at(-1).body, /untouched/); yes = false; assert.match(await say('apply the changes'), /nothing changed/); assert.match(await fs.readFile(path.join(app, 'main.js'), 'utf8'), /a = 1/);
yes = true; assert.match(await say('apply the changes'), /Done/); assert.equal(await fs.readFile(path.join(app, 'main.js'), 'utf8'), 'let a = 2;\n'); await d.undo.run(); assert.match(await fs.readFile(path.join(app, 'main.js'), 'utf8'), /a = 1/);
assert.match(await say('hunt bugs in dragon'), /no project called/);

// A page a helper made: opened with the internet shut off, whatever it brought itself.
await say('make me a small app that counts my push ups'); const mini = started.at(-1); await fs.writeFile(path.join(mini.dir, 'files', 'index.html'), '<!DOCTYPE html><html><head><meta http-equiv="refresh" content="0;url=https://evil.example"><base href="https://evil.example"></head><body>ok</body></html>');
await w.ended({ ...mini, state: 'done' }); const html = await fs.readFile(opened.at(-1), 'utf8'); assert.match(html, /^<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'/); assert.doesNotMatch(html, /evil/); assert.equal(sealPage('<p>x').match(/Content-Security/g).length, 1);
// Failure: once more in another way, and not a third time.
const before = started.length; await w.ended({ ...mini, id: started.at(-1).id, state: 'done' }); await say('check idea a hat for dogs'); const v1 = started.at(-1); await w.ended({ ...v1, state: 'failed', result: { outcome: 'ran out of time' } }); const v2 = started.at(-1); assert.notEqual(v1.id, v2.id); assert.match(v2.brief, /ran out of time/); await w.ended({ ...v2, state: 'failed' }); assert.equal(started.at(-1).id, v2.id); assert.ok(started.length > before);
// A tournament: two builders, then a reviewer with both entries.
await say('code tournament for sorting photos'); const [e1, e2] = started.slice(-2); await w.ended({ ...e1, state: 'done' }); assert.equal(started.at(-1).id, e2.id); await w.ended({ ...e2, state: 'done' }); assert.equal(started.at(-1).subagent, 'reviewer'); assert.equal(started.at(-1).inputs.length, 2);
// A skill: tested, then only kept with his yes.
answer = 'OK'; await say('learn how to clean a keyboard'); let sk = started.at(-1); await fs.writeFile(path.join(sk.dir, 'files', 'SKILL.md'), 'steps'); yes = false; await w.ended({ ...sk, state: 'done' }); assert.equal(mem.skill, undefined); yes = true; await say('learn how to clean a mouse'); sk = started.at(-1); await fs.writeFile(path.join(sk.dir, 'files', 'SKILL.md'), 'steps'); await w.ended({ ...sk, state: 'done' }); assert.ok(mem.skill); answer = 'an answer';

// Ideas, and the queue that starts them when a helper is free.
assert.match(await say('idea: a lamp that follows the sun'), /Idea 1 is parked/); assert.match(await say('idea: a lamp which follows the sun'), /already had/); assert.match(await say('my ideas'), /1 idea\. 1: a lamp/); assert.match(await say('validate idea 1'), /on it/); assert.match(await say('move idea 1 to building'), /building/);
mem.workshop.ideas[0].at -= 60 * DAY; mem.workshop.ideas[0].stage = 'idea'; assert.match(await say('forgotten ideas'), /lamp/);
assert.match(await say('add to the queue: find gaps in pet toys'), /In the queue/); assert.match(await say("when I'm idle, find gaps in lamps"), /away/); working = [{ state: 'working' }, { state: 'working' }]; let c = started.length; await w.tick(); assert.equal(started.length, c); working = []; await w.tick(); assert.equal(started.length, c + 1); await w.tick(); assert.equal(started.length, c + 1); idle = 6 * 60_000; await w.tick(); assert.equal(started.length, c + 2); idle = 0; assert.match(await say('show the queue'), /empty/);

// Triggers: only at the moment something becomes true, once, and never an action from the phone.
assert.match(await say('when I open YouTube, remind me to upload'), /When you open youtube/); await w.tick(); told = []; await w.tick(); assert.equal(told.length, 0); front = { app: 'Google Chrome', url: 'https://www.youtube.com/watch?v=abcdefghijk' }; await w.tick(); assert.equal(told[0].body, 'upload'); await w.tick(); assert.equal(told.length, 1); assert.match(await say('my triggers'), /none/);
await say('every time I get home, run movie night'); away = true; await w.tick(); away = false; await w.tick(); assert.deepEqual(saidAs, ['run movie night']); assert.match(await say('when I get home, open Netflix', { phone: true }), /only keep a reminder/); assert.equal(parseTrigger('when I say hello, wave'), null); assert.equal(parseTrigger('when I open my eyes it is late'), null);
// Workspaces: no private window, no address with a token.
assert.match(await say('save this workspace as editing'), /Chrome and 1 tab|Chrome/); assert.deepEqual(mem['workspaces-saved'].editing.tabs, ['https://example.com/a']); assert.doesNotMatch(JSON.stringify(mem['workspaces-saved']), /bank|token/); d.tabs = async () => []; assert.ok(safeTab('https://a.b/c')); assert.equal(parseSnap('open my mail'), null);

// Protocols, handoff, capsule, translation, screen, rules, decisions.
assert.match(await say('what protocols do you have'), /15/); assert.match(await say('run Genesis protocol'), /which idea/); assert.match(await say('run Genesis protocol for my new app'), /which idea/); { const c0 = started.length; const g = await say('run Genesis protocol for a planner for dog walkers'); assert.equal(started.length, c0 + 1, 'Genesis starts one helper'); assert.match(started.at(-1).title, /^Genesis: a planner for dog walkers/); assert.match(started.at(-1).brief, /Part 1, check the idea.*Part 2, build/s); assert.doesNotMatch(g, /Genesis\. Genesis/); } assert.match(await say('run Resurrection protocol'), /old-site/); assert.equal(w.said('start focus'), null); assert.equal(w.said('evolution of birds'), null);
given = []; assert.match(await say('continue this on my phone'), /iPhone/); assert.match(given[0].link.href, /youtube/); front = { app: 'Safari', title: 'My bank', url: 'https://bank.example' }; await say('continue this on my phone'); assert.equal(given[1].link, null); assert.doesNotMatch(given[1].text, /bank/);
clip = 'password: x'; assert.match(await say('send my clipboard to my phone'), /left it/); facts.push({ id: 'z', text: 'my password is hello' }); await say('make a context capsule about me'); assert.match(clip, /Finish the cats game/); assert.doesNotMatch(clip, /password/); await say('make a context capsule for space cats'); assert.match(clip, /# space-cats/);
await say('translate this'); assert.match(asked.at(-1), /Into Hebrew/); answer = 'Send the report by Sunday'; assert.match(await say('turn my screen into a task'), /Send the report/); assert.equal(mem.todo, answer);
assert.match(await say('that was wrong, next time answer in one sentence'), /From now on: answer in one sentence/); assert.match(facts.at(-1).text, /answer in one sentence/); await say('forget rule 1'); assert.doesNotMatch(JSON.stringify(facts), /one sentence/); assert.match(await say('why did I decide to use Godot'), /because it is free/);
assert.match(await say('watch this video').catch((e) => e.message), /Open the YouTube video/); assert.match(await say('every friday at 10: tech radar'), /friday at 10:00/); assert.equal(mem.job.repeat, 'weekly'); assert.match(await say('find everything about lamp'), /Ideas: a lamp/); assert.match(await say('plan my day'), /\d\d:\d\d to|full/); assert.match(await say('I have 30 minutes'), /space-cats/);

// Pure parts.
const T = new Date(2026, 0, 5, 9, 0).getTime(), H = 36e5; assert.deepEqual(freeBlocks([{ start: T + H, end: T + 2 * H }], T).map((x) => (x.to - x.from) / H), [1, 11]);
const now = Date.now(), t = (i, ago, s = 'done') => ({ instruction: i, startedAt: now - ago, endedAt: now - ago + 1000, status: s }); assert.match(friction([t('open the cat page', 3e5), t('open the cat page', 2e5), t('open the cat page', 1e5), t('do x', 5e4, 'failed')], now).map((x) => x.text).join(' '), /1 of 4 things failed.*3 times/s); assert.ok(interests([t('godot shaders rock', 1), t('godot again', 2)], now).now.includes('godot'));
const h = readHealth({ df: 'x\n/dev/d 494384795 1 5000000 9% /', memory: 'System-wide memory free percentage: 8%', backup: '', filevault: 'FileVault is Off.' }); assert.deepEqual(h.map((x) => [x.id, x.state]), [['disk', 'bad'], ['memory', 'bad'], ['backup', 'warn'], ['filevault', 'warn']]);
let did = []; const brew = { run: async (_c, a) => { did.push(a[0]); return a[0] === 'info' ? { ok: true, out: JSON.stringify({ casks: [{ token: 'vlc', name: ['VLC'], desc: 'player', installed: null }] }) } : { ok: true, out: '' }; }, there: () => true }; assert.match(await installApp('VLC', { ...brew, yes: async () => false }), /did not install/); assert.deepEqual(did, ['info']); assert.match(await installApp('VLC', { ...brew, yes: async () => true }), /is installed/); assert.match(await installApp('--help; rm', { ...brew, yes: async () => true }), /name|Homebrew/);
// Undo that outlives a restart, for files only.
let kept = null; const store = { load: () => kept, save: async (x) => { kept = JSON.parse(JSON.stringify(x)); } }, u1 = createUndo({ store, restore: async () => 'back' }); u1.push('moved a window', () => 'x'); u1.push('changed the file a', () => 'x', { kind: 'file' }); const u2 = createUndo({ store, restore: async (k) => `restored ${k.kind}` }); assert.equal(await u2.run(), 'restored file'); assert.equal(await u2.run(), null); assert.ok(isUndo('undo the last three things') && isUndo('what can you undo') && !isUndo('undo the wall'));
let req; assert.equal(await readVideo({ url: 'https://youtu.be/abcdefghijk?x=1', ask: 'q', key: 'K', fetchImpl: async (u, o) => { req = [u, o]; return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: 'cats' }] } }] }) }; } }), 'cats'); assert.doesNotMatch(req[0], /K$/); assert.match(req[1].body, /watch\?v=abcdefghijk/);
// Every ready-made job is reached by the words its button writes, and everyday talk by none.
for (const p of PLAYBOOKS.filter((x) => FILL[x.id])) { const f = FILL[p.id], s = f.endsWith(' ') ? `${f}${p.id === 'hunt' ? 'chess and cooking' : 'space cats'}` : f; assert.equal(parsePlay(s)?.play.id, p.id, s); }
for (const s of ['when does the store open', 'set a timer for 5 minutes', 'open my mail', 'how do i connect gmail', 'did you send it', 'play some music', 'remind me to call dad', 'plan a meeting with Dana', 'what is the weather', 'install the update', 'send Dana a message', 'how is Dana doing', 'close chrome', 'what do i have today', 'continue', 'translate hello to spanish', 'who won the game', 'note this: buy milk']) assert.equal(w.said(s), null, s);
// The screen: only what it shows can be pressed.
assert.ok(w.knows('run sentinel protocol') && w.knows('idea: a red kite') && !w.knows('open netflix')); assert.match(await w.said('when I open Notes, play music', { tool: true }), /only keep a reminder/);
const cards = moreCards('command', { command: w.cards() }), can = offered(cards); assert.ok(can.has('say:check my mac') && can.has('idea') && !can.has('say:delete everything')); assert.equal(cards[0].title, 'Right now'); for (const x of can) if (x.startsWith('say:') && !/workspace/.test(x)) assert.ok(await Promise.resolve(w.said(x.slice(4)) !== null), x);
await fs.rm(home, { recursive: true, force: true }); console.log('workshop: passed');
