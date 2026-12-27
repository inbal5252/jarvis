// The scheduler: Inbal says "remind me at 9", "every weekday at 8 sum up the AI news", "check the build each evening", and
// the model hands over an ISO time or a cron expression (this module never parses free text; times are the machine's local
// time zone). It sits on top of jobs.mjs, which keeps the jobs on disk and works out the next time. Three kinds:
//   reminder  speaks only; no agent, no mission.
//   research / check  start a mission through the usual orchestrator path (mission.mjs: same caps, same approval classes),
//             UNATTENDED: nothing is asked, so a step that needs a yes (payment, message ...) is held and reported when
//             Inbal is back; a scheduled run never gets an approval it was not given.
// Hard caps: 50 jobs, 10 runs a day, one research/check at a time, repeats no tighter than 15 minutes, three failures in a
// row pause a job. The per-day token budget is the missions' own (mission.mjs refuses to start when it is used up), so
// scheduled and spoken missions share it. Everything outside (voice, history, the missions) is injected, so tests use fakes.
import path from 'node:path';
import * as jobsModule from './jobs.mjs';
import { DIR, parseDue, readJson, writeJson } from './store.mjs';
import { KINDS, MAX_JOBS, MIN_INTERVAL_MS, FAIL_LIMIT } from './jobs.mjs';

export const SCHED = { maxJobs: MAX_JOBS, runsPerDay: 10, minIntervalMs: MIN_INTERVAL_MS, failLimit: FAIL_LIMIT, retryMs: 5 * 60_000, maxDeferrals: 12 };

const clip = (s, n) => { const t = String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const dayKey = (ms) => { const d = new Date(ms); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const tomorrow = (ms) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 5).getTime(); };
const ISO = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;
const VERB = { reminder: 'remind you', research: 'research', check: 'check' };

/** createScheduler({ jobs, missions:{start,current}, notify(text, {job, kind, late}), history:{startTask,logEvent,finishTask},
 *    now, userName, dayFile }) -> { schedule, list, get, pause, resume, cancel, tick, run, idle } */
export function createScheduler({
  jobs = jobsModule, missions, notify = async () => {}, history = {}, now = Date.now, userName = 'the user',
  dayFile = path.join(DIR, 'scheduler-day.json'),
} = {}) {
  const warn = (what, e) => console.error(`[scheduler] ${what}: ${e?.message ?? e}`);
  const guard = async (what, fn) => { try { return await fn(); } catch (e) { warn(what, e); return undefined; } };
  const pending = new Set();
  const track = (p) => { pending.add(p); p.finally(() => pending.delete(p)); return p; };
  const when = (ms) => new Date(ms).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  let running = null; // { jobId } while a research/check mission of ours is going

  // ---- the day's counters: runs so far, and whether the limit was already said. The copy in memory is authoritative once we have written.
  let dayCache = null;
  const readDay = () => {
    const today = dayKey(now());
    if (dayCache?.day === today) return dayCache;
    let d = null; try { d = readJson(dayFile); } catch (e) { warn('reading the day counters failed', e); }
    dayCache = d?.day === today ? { day: today, runs: Number(d.runs) || 0, told: !!d.told } : { day: today, runs: 0, told: false };
    return dayCache;
  };
  const writeDay = () => guard('writing the day counters failed', () => writeJson(dayFile, { ...dayCache }));

  // ---- history: every run is one Task History record, source 'scheduled'. Never lets a logging problem stop a run.
  const logStart = (j, late) => {
    try {
      const id = history.startTask?.({ instruction: `Scheduled ${j.kind}: ${j.brief}`, workspaceId: j.workspaceId ?? 'everyday', source: 'scheduled' });
      if (id) guard('logging the run failed', () => history.logEvent?.(id, { type: 'step', data: { name: 'scheduled_run', job: j.id, kind: j.kind, late: !!late } }));
      return id ?? null;
    } catch (e) { warn('starting the history record failed', e); return null; }
  };
  const logEnd = (taskId, status, result) => (taskId ? guard('finishing the history record failed', () => history.finishTask?.(taskId, { status, result })) : undefined);
  const say = (text, meta) => guard('telling Inbal failed', () => notify(text, meta));
  const lateNote = (j) => (j.lateBy > 0 ? ` (late: it was due ${when(j.due)}; the app was closed or the Mac was asleep)` : '');

  // ---- putting a run off
  async function putOff(j, why, { retry }) {
    const oneOff = !j.repeat && !j.cron;
    if (!retry && !oneOff) return; // a repeating job simply waits for its next time
    const n = await jobs.deferJob(j.id, retry ? now() + SCHED.retryMs : tomorrow(now()));
    if (n > SCHED.maxDeferrals) {
      const r = await jobs.recordResult(j.id, { ok: false, error: `it could not start (${why})` }, now());
      await say(`${userName}, I gave up on "${j.title}": it could not start after ${n - 1} tries (${why}).${r?.pausedNow ? ` It failed ${SCHED.failLimit} times in a row, so I paused it.` : ''}`, { job: j.id, kind: j.kind, late: false });
    }
  }

  async function runReminder(j) {
    const late = j.lateBy > 0, taskId = logStart(j, late);
    try {
      await notify(`${userName}, a reminder${lateNote(j)}: ${j.brief}`, { job: j.id, kind: 'reminder', late, brief: j.brief });
    } catch (e) {
      const r = await jobs.recordResult(j.id, { ok: false, error: e?.message ?? e }, now());
      await logEnd(taskId, 'failed', { summary: `Could not deliver: ${e?.message ?? e}`, job: j.id });
      if (r?.pausedNow) await say(`${userName}, I paused the reminder "${j.title}": it failed ${SCHED.failLimit} times in a row (${e?.message ?? e}).`, { job: j.id, kind: 'reminder', late: false });
      return;
    }
    await jobs.recordResult(j.id, { ok: true }, now());
    await logEnd(taskId, 'done', { summary: 'Reminder given.', job: j.id, late });
  }

  async function runMission(j) {
    const late = j.lateBy > 0;
    if (running && missions.current && !missions.current()) running = null; // a run that ended without telling us does not block the others
    if (running || missions.current?.()) return putOff(j, 'another mission is running', { retry: true });
    const taskId = logStart(j, late);
    let state;
    try {
      state = missions.start(j.brief, { workspaceId: j.workspaceId ?? undefined, unattended: true, ...(j.origin === 'phone' ? { origin: 'phone' } : {}), onEnd: (s) => track(finishMission(j, s, taskId, late)) });
    } catch (e) { state = { refused: `it could not start (${e?.message ?? e})`, error: true }; }
    if (state?.refused) {
      await logEnd(taskId, 'stopped', { summary: `Did not run: ${state.refused}`, job: j.id });
      if (state.error) {
        const r = await jobs.recordResult(j.id, { ok: false, error: state.refused }, now());
        await say(`${userName}, the scheduled ${j.kind} "${j.title}" didn't run: ${state.refused}.${r?.pausedNow ? ` That is ${SCHED.failLimit} failures in a row, so I paused it.` : ''}`, { job: j.id, kind: j.kind, late });
      } else {
        await say(`${userName}, the scheduled ${j.kind} "${j.title}" didn't run: ${state.refused}`, { job: j.id, kind: j.kind, late });
        await putOff(j, 'a mission limit', { retry: false });
      }
      return;
    }
    const day = readDay(); day.runs += 1; await writeDay();
    running = { jobId: j.id };
  }

  async function finishMission(j, s, taskId, late) {
    running = null;
    const status = s?.status ?? 'failed', held = Array.isArray(s?.held) ? s.held : [];
    const summary = clip(s?.outcome?.summary ?? s?.stopReason ?? '', 300);
    const heldText = held.length ? ` I held ${held.length} step${held.length === 1 ? '' : 's'} that needed your approval (${[...new Set(held.map((h) => h.cls))].join(', ')}) and did not do ${held.length === 1 ? 'it' : 'them'}; ask me if you want to go ahead.` : '';
    const head = `${userName}, the scheduled ${j.kind} "${j.title}"${lateNote(j)}`;
    const failed = (status === 'failed' || status === 'partial') && !held.length;
    let text, result = null;
    if (status === 'stopped') text = `${head} was stopped before it finished. ${summary}${heldText}`;
    else if (failed) {
      result = await jobs.recordResult(j.id, { ok: false, error: summary || status }, now());
      text = `${head} ${status === 'partial' ? 'only partly worked' : "didn't work out"}: ${summary || 'no reason was given'}.${result?.pausedNow ? ` That is ${SCHED.failLimit} failures in a row, so I paused it. Say so if you want it back on.` : ''}`;
    } else {
      await jobs.recordResult(j.id, { ok: true }, now());
      text = `${head} finished. ${summary}${heldText}`;
    }
    await logEnd(taskId, status === 'done' ? 'done' : status === 'stopped' ? 'stopped' : failed ? 'failed' : 'done', { summary: summary + heldText, job: j.id, mission: s?.id ?? null, held: held.map((h) => h.cls) });
    await say(text.replace(/\s+/g, ' ').trim(), { job: j.id, kind: j.kind, late });
  }

  async function run(j) {
    const day = readDay();
    if (day.runs >= SCHED.runsPerDay) {
      if (!day.told) {
        day.told = true; await writeDay();
        await say(`${userName}, I've reached today's limit of ${SCHED.runsPerDay} scheduled runs, so "${j.title}" and anything else due will wait until tomorrow.`, { job: j.id, kind: j.kind, late: j.lateBy > 0 });
      }
      return putOff(j, `the limit of ${SCHED.runsPerDay} runs a day`, { retry: false });
    }
    if (j.kind === 'reminder') { day.runs += 1; await writeDay(); return runReminder(j); }
    return runMission(j);
  }

  /** The jobs that are due now. Jobs without a kind (the older background-agent jobs) go to onOther. */
  let ticking = false;
  async function tick(onOther) {
    if (ticking) return;
    ticking = true;
    try {
      for (const j of await jobs.takeDueJobs(now())) {
        if (!j.kind) { await guard('running an older job failed', () => onOther?.(j)); continue; }
        await guard(`running ${j.id} failed`, () => run(j));
      }
    } finally { ticking = false; }
  }

  async function schedule({ when: at, cron, every, instruction, workspaceId, kind } = {}) {
    if (!KINDS.includes(kind)) throw new Error(`kind must be one of ${KINDS.join(', ')}.`);
    const text = String(instruction ?? '').trim();
    if (!text) throw new Error('I need an instruction: what to do.');
    if (text.length > 2000) throw new Error('Keep the instruction under 2,000 characters.');
    if (kind !== 'reminder' && text.length < 8) throw new Error('Say a bit more about what to research or check.');
    const hasWhen = at != null && at !== '', hasCron = cron != null && cron !== '', hasEvery = every != null && every !== '';
    if (hasWhen === hasCron) throw new Error(hasWhen ? 'Give only one of when (an ISO time) or cron.' : 'Give when (an ISO time like 2026-12-20T09:00:00) or cron.');
    if (hasCron && hasEvery) throw new Error('Give only one of cron or every.');
    let ms;
    if (hasWhen) {
      if (!ISO.test(String(at).trim())) throw new Error(`when must be an ISO time like 2026-12-20T09:00:00, not "${clip(at, 40)}". Work out the date and time first.`);
      ms = parseDue(String(at).trim(), now());
      if (ms === undefined) throw new Error(`Couldn't read the time "${clip(at, 40)}" as an ISO time.`);
      if (ms < now() - 60_000) throw new Error('That time has already passed.');
    }
    if (jobs.listJobs().length >= SCHED.maxJobs) { // finished one-off tasks make room
      for (const f of jobs.listJobs().filter((x) => x.kind && x.due == null && !x.paused)) await jobs.removeJob(f.id);
    }
    const j = await jobs.addJob({ title: clip(text, 60), brief: text, due: ms, repeat: hasEvery ? every : undefined, cron: hasCron ? cron : undefined, kind, workspaceId }, now());
    return j.id;
  }

  /** The job is gone or paused: a run of it that is under way stops too. → true when one was stopped. */
  const stopRun = (id) => { try { return running?.jobId === id && !!missions.stop?.('schedule'); } catch { return false; } };
  const need = (j, id) => { if (!j) throw new Error(`No scheduled task with id ${id}. Use list_scheduled to see the ids.`); return j; };
  return {
    schedule,
    list: () => jobs.listJobs().filter((j) => j.kind),
    get: (id) => jobs.getJob(id),
    pause: async (id) => need(await jobs.updateJob(id, { paused: true }, now()), id),
    resume: async (id) => need(await jobs.updateJob(id, { paused: false }, now()), id),
    cancel: async (id) => { const j = need(await jobs.removeJob(id), id); stopRun(id); return j; },
    stopRun,
    tick, run,
    idle: () => Promise.all([...pending]).then(() => {}),
  };
}
