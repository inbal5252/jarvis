// The everyday helpers in one place: timers, window layouts, undo, the page watcher, the inbox helper and study
// mode. handle() takes his whole sentence and either answers it here (no chat model, no prompt text) or returns null and the chat answers.
// The Mac (typed or spoken) and his paired iPhone use the same handle(); what moves windows or undoes things stays on the Mac.
import { createTimers, parseTimer, titleOf } from './timers.mjs';
import { parseLayout, runLayout } from './layout.mjs';
import { createUndo, isUndo } from './undo.mjs';
import { createWatches, parseWatch } from './pagewatch.mjs';
import { inboxDue, isInboxRequest, runInbox } from './inbox.mjs';
import { MAX_TEXT, asText, builderBrief, createStudy, parseStudy, writeQuiz } from './study.mjs';
import { clip } from './phrases.mjs';

const dayOf = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/**
 * deps: config, save(), files: { load(name), save(name, data) }, mcp, ask(system, text) → text, who, front() → { app, url, id }, page(url) → html,
 *   place, launch, material({ source, target }) → { ok, text, say }, alert({ title, body, url, timer }), pill(label), changed(), log(kind, data),
 *   saveText(folder, name, text) → path, openFile(path), builder({ title, brief, input }) → id, gmail() → connected, week() → { text, short }
 */
export function createEveryday(d) {
  const { config, now = Date.now, log = () => {}, changed = () => {} } = d;
  const undo = createUndo({ now, store: d.undoStore ?? null, restore: d.undoRestore ?? null });
  const timers = createTimers({ load: () => d.files.load('timers'), save: (x) => { void d.files.save('timers', x); changed(); }, show: (l) => d.pill?.(l), now,
    ring: (t, { late }) => { log('timer', { rang: true, late: Math.round(late / 1000) }); d.alert({ title: titleOf(t), body: late > 60_000 ? `${titleOf(t)} went off ${Math.round(late / 60_000)} minutes ago, while I was closed.` : `${titleOf(t)} is done.`, timer: true }); } });
  const watches = createWatches({ load: () => d.files.load('watches'), save: (x) => { void d.files.save('watches', x); changed(); }, page: d.page, alert: d.alert, now, ...(d.wait ? { wait: d.wait } : {}) });
  let spoken = [], studying = false;
  const study = createStudy({ ask: d.ask, tell: (t) => spoken.push(t), now, onEnd: (r) => log('study', r) });
  const take = () => { const t = spoken.join(' '); spoken = []; return t; };

  async function inbox() {
    const done = new Set(Array.isArray(config.inboxDone) ? config.inboxDone : []);
    const r = await runInbox({ mcp: d.mcp, ask: d.ask, who: d.who, done, ...(d.read ? { read: d.read } : {}) });
    if (r.ids?.length) { config.inboxDone = [...done, ...r.ids].slice(-200); d.save(); }
    log('inbox', r.error ? { error: true } : { matters: r.matters.length, drafts: r.drafts });
    return r;
  }
  async function quiz(c, phone) {
    if (studying) return 'I am still writing the questions.';
    studying = true;
    try {
      const m = c.from.source === 'topic' ? { ok: true, text: `Topic: ${c.from.target}` } : await d.material(c.from);
      if (!m.ok) return m.say; if (c.from.source !== 'topic' && m.text.trim().length < 200) return 'There is too little text there to make a quiz from. Open an article or a file, or say “quiz me on” and a topic.';
      const q = await writeQuiz({ ask: d.ask, text: m.text.slice(0, MAX_TEXT), count: c.kind === 'test' ? 10 : undefined }).catch(() => null);
      if (!q) return 'I could not write good questions from that just now. Try again, or give me a topic.';
      log('study', { kind: c.kind, questions: q.questions.length });
      if (c.kind === 'quiz') { study.start(q); return take(); }
      const file = await d.saveText('Study', `${q.title} questions.md`, asText(q));
      try { await d.builder({ title: `${clip(q.title, 40)} test`, brief: builderBrief(q.title, q.questions.length), input: file }); } catch (e) { return `The ${q.questions.length} questions are ready, but Builder could not start: ${clip(e?.message ?? e, 120)}`; }
      return `Builder is making your interactive test on ${q.title}, with ${q.questions.length} questions. ${phone ? 'It will be on your Mac.' : 'I will tell you when it is ready.'}`;
    } finally { studying = false; }
  }
  const late = async (fn, sorry) => { try { return await fn(); } catch (e) { log('everyday_failed', { error: String(e?.message ?? e).slice(0, 160) }); return sorry; } };

  /** → null, or { now?: line said at once, later?: Promise<line | null>, aloud?: the later line is the answer itself, said out loud, quiet?: nothing at once, record? } */
  function handle(said, { phone = false, waiting = false } = {}) {
    const t = String(said ?? '').trim(); if (!t || t.startsWith('(') || t.length > 600) return null;
    const timer = parseTimer(t, { active: timers.active() });
    if (timer) {
      const r = timers.run(timer);
      if (r.id && !phone) d.timerSet?.(timers.list().find((x) => x.id === r.id));
      if (r.id) undo.push(`set the ${r.say.toLowerCase().includes('timer set') ? r.say.replace(/ set for.*$/, '').toLowerCase() : 'timer'}`, () => { timers.remove(r.id); return 'Timer cancelled.'; });
      return { now: r.say };
    }
    if (waiting) return null; // a yes or no he owes someone comes first
    if (study.active()) return { quiet: true, aloud: true, later: late(async () => { await study.answer(t); return take(); }, 'I lost that answer. Say it again.') };
    let c;
    if ((c = parseStudy(t))) return { now: c.kind === 'test' ? 'Writing the questions, then Builder makes the page.' : 'Writing your questions. One moment.', aloud: true, later: late(() => quiz(c, phone), 'I could not make the quiz just now.') };
    if (!phone && isUndo(t) && undo.last()) return { quiet: true, aloud: true, later: late(() => undo.run(t), 'I could not undo that.') };
    if (!phone && (c = parseLayout(t))) return { now: 'Moving it.', later: late(async () => {
      const r = await runLayout(c, { place: d.place, launch: d.launch, ...(d.wait ? { wait: d.wait } : {}) }); log('layout', { moved: r.moved.length, asked: c.length });
      if (r.moved.length) undo.push(`moved ${r.moved.map((m) => m.app).join(' and ')}`, async () => { for (const m of [...r.moved].reverse()) if (m.before) await d.place(`window:${m.id}`, m.before, true); return `${r.moved.map((m) => m.app).join(' and ')} ${r.moved.length > 1 ? 'are' : 'is'} back where ${r.moved.length > 1 ? 'they were' : 'it was'}.`; });
      return r.say;
    }, 'I could not move that window just now.') };
    if ((c = parseWatch(t))) return { now: c.kind === 'add' ? 'Reading the page first.' : undefined, quiet: c.kind !== 'add', aloud: true, later: late(async () => watches.run(c, { front: (await d.front().catch(() => null))?.url ?? null }), 'I could not do that with the page just now.') };
    if (isInboxRequest(t)) return { now: 'Going through your inbox.', aloud: true, record: 'Went through his inbox.', later: late(async () => { const r = await inbox(); return r.error ?? r.say; }, 'I could not read your inbox just now.') };
    return null;
  }

  // ---- by itself, looked at every minute
  let ticking = false;
  async function tick() {
    if (ticking) return; ticking = true;
    try {
      await watches.tick().catch(() => {});
      const t = now(), today = dayOf(t), date = new Date(t), hour = date.getHours();
      if (d.gmail() && inboxDue({ on: config.inboxDaily !== false, time: config.inboxTime, lastDay: config.inboxDay, today, now: t }) && t - (config.inboxTryAt ?? 0) > 20 * 60_000) {
        config.inboxTryAt = t; d.save(); const r = await inbox().catch(() => ({ error: true }));
        if (!r.error) { config.inboxDay = today; d.save(); if (r.matters.length) d.alert({ title: 'Your inbox', body: r.say }); }
      }
      if (config.weekAuto !== false && date.getDay() === 0 && hour >= 10 && hour < 21 && config.weekDay !== today) { config.weekDay = today; d.save(); const w = await d.week().catch(() => null); if (w) d.alert({ title: 'Your week', body: w.text, say: `Your weekly review is ready. Say “how was my week” to hear it.` }); }
    } finally { ticking = false; }
  }
  const LOOK = new Set(['read_file', 'list_files', 'search_files', 'web_search', 'web_fetch']);
  const NAMED = { open: (a) => `opened ${clip(a?.target ?? 'something', 50)}`, quit_app: (a) => `quit ${clip(a?.name ?? a?.app ?? 'an app', 40)}`, message_contact: () => 'sent a message', run_command: () => 'ran a command', notify: () => 'sent a notification', act_in_app: (a) => `clicked or typed in ${clip(a?.target ?? 'an app', 40)}`, play_music: () => 'started music', schedule_job: () => 'saved a scheduled job', schedule_task: () => 'saved a scheduled task' };
  /** Notes what the chat's own tools change, so "undo that" means the last thing he did, whoever did it. fs: { read(path) → text | null, write, trash(path) }, dropCommitment(id) */
  function follow(tools, { fs, dropCommitment }) {
    for (const t of tools) {
      const run = t.execute; if (typeof run !== 'function' || LOOK.has(t.name)) continue;
      if (t.name === 'write_file') t.execute = async (a, ...rest) => {
        const p = String(a?.path ?? ''), old = await fs.read(p).catch(() => undefined), out = await run(a, ...rest);
        if (old === undefined) undo.note(`wrote ${clip(p, 60)}`);
        else undo.push(`${old === null ? 'made' : 'changed'} the file ${clip(p.split('/').pop(), 50)}`, async () => {
          if (await fs.read(p).catch(() => undefined) !== a.content) throw new Error('the file was changed since, so I left it alone');
          if (old === null) { await fs.trash(p); return `${clip(p.split('/').pop(), 50)} is in the Trash.`; } await fs.write(p, old); return `${clip(p.split('/').pop(), 50)} is back to how it was.`;
        }, { kind: 'file', path: p, old, now: a.content });
        return out;
      };
      else if (t.name === 'remember_commitment') t.execute = async (a, ...rest) => { const out = await run(a, ...rest), id = /^Saved as (\w+)/.exec(String(out))?.[1]; if (id) undo.push(`saved “${clip(a?.text, 50)}” on your list`, async () => { await dropCommitment(id); return `“${clip(a?.text, 50)}” is off your list.`; }); return out; };
      else if (NAMED[t.name]) t.execute = async (a, ...rest) => { const out = await run(a, ...rest); undo.note(NAMED[t.name](a)); return out; };
    }
  }
  return {
    handle, tick, follow, undo, timers,
    /** Questions that are ready already (flashcards.mjs): → the first one, out loud. done([[id, how it went]]) at the end. */
    askQuiz(quiz, done) { study.start(quiz, done); return take(); }, writeQuiz: (text, count) => writeQuiz({ ask: d.ask, text, count }),
    start: () => timers.resume(),
    set(id) {
      if (id === 'inboxdaily') config.inboxDaily = config.inboxDaily === false; else if (id === 'weekauto') config.weekAuto = config.weekAuto === false;
      else if (id.startsWith('timerstop:')) { timers.remove(id.slice(10)); return true; } else if (id.startsWith('watchstop:')) { const w = watches.list().find((x) => x.id === id.slice(10)); if (w) void watches.run({ kind: 'stop', all: false, q: w.url }); return true; } else return false;
      d.save(); return true;
    },
    view: () => ({ timers: timers.list().map((t) => ({ id: t.id, name: titleOf(t), ends: t.ends })), watches: watches.list(), inbox: config.inboxDaily !== false, gmail: d.gmail(), week: config.weekAuto !== false, study: study.state() }),
  };
}
