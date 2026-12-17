// Scheduled jobs: work a background agent does on a schedule ("every weekday at 8, sum up the tech news"), unlike a
// reminder, which is only a nudge. Kept in ~/Roamies/Data/jobs.json on this computer only (never synced), so two
// computers never run the same job twice. Runs missed while the computer slept come back as one catch-up run.
import { currentOrigin } from './origin.mjs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { AGENT_TYPES, RETURNS } from './agents.mjs';
import { minCronGapMs, nextCron, parseCron } from './cron.mjs';
import { DIR, nextOccurrence, parseDue, parseRepeat, readJson, repeatLabel, writeJson } from './store.mjs';

const FILE = path.join(DIR, 'jobs.json');
export const MAX_JOBS = 50;
export const MIN_INTERVAL_MS = 15 * 60_000; // a repeating job never runs more often than this
export const KINDS = ['reminder', 'research', 'check']; // set by the scheduler (scheduler.mjs); older jobs have none
export const FAIL_LIMIT = 3;                          // this many failed runs in a row pause a job

let jobs = null;
const load = () => {
  if (jobs) return jobs;
  const j = readJson(FILE, { backup: true });
  jobs = j?.version === 1 && Array.isArray(j.jobs) ? j : { version: 1, jobs: [] };
  return jobs;
};
const save = () => writeJson(FILE, load(), { backup: true });
const newId = () => { const taken = new Set(load().jobs.map((j) => j.id)); for (;;) { const id = `j${randomBytes(3).toString('hex')}`; if (!taken.has(id)) return id; } };
const copy = (j) => (j ? { ...j } : null);
const find = (id) => load().jobs.find((j) => j.id === String(id));

// due: a time parseDue reads, or ms. Unreadable or missing → an Error that says how to write it.
function dueOf(due, now) {
  const ms = typeof due === 'number' ? due : parseDue(due, now);
  if (ms === undefined) throw new Error(`Couldn't read the time "${due}". Use "in 10m", YYYY-MM-DDTHH:mm or YYYY-MM-DD.`);
  if (ms == null) throw new Error('A job needs due: the first time it should run.');
  return ms;
}
function repeatOf(repeat) {
  if (repeat == null || repeat === '') return null;
  const r = parseRepeat(repeat);
  if (r === undefined) throw new Error(`Couldn't read the repeat "${repeat}". Use daily, weekdays, weekly, monthly, "every 2 hours" (15 minutes or more) or days like "mon,wed,fri".`);
  if (r && r.rule.ms < MIN_INTERVAL_MS) throw new Error(`A job can't repeat more often than every ${MIN_INTERVAL_MS / 60_000} minutes.`);
  return r;
}
// The next time of a repeating job after `after`: its cron expression or its repeat rule; null for a one-off.
const following = (j, after) => (j.cron ? nextCron(j.cron, after) : j.repeat ? nextOccurrence(parseRepeat(j.repeat).rule, j.repeatFrom ?? j.due, after) : null);
// "Weekdays at 8" set on a Saturday: the first run is Monday's, not today's.
const firstOn = (r, due) => (r?.rule.on && !r.rule.on.includes(new Date(due).getDay()) ? nextOccurrence(r.rule, due, due) : due);

export async function addJob({ title, brief, type = 'researcher', returns, subagent, due, repeat, cron, kind, workspaceId }, now = Date.now()) {
  title = String(title ?? '').trim().slice(0, 60);
  brief = String(brief ?? '').trim();
  if (!title) throw new Error('A job needs a title: 2 to 5 words.');
  if (!brief) throw new Error('The brief is empty: say everything the agent needs each time it runs; it sees none of this conversation.');
  if (brief.length > 8000) throw new Error('Keep the brief under 8,000 characters.');
  if (!AGENT_TYPES.includes(type)) throw new Error(`type must be one of ${AGENT_TYPES.join(', ')}.`);
  if (returns != null && !RETURNS.includes(returns)) throw new Error(`returns must be one of ${RETURNS.join(', ')}.`);
  if (load().jobs.length >= MAX_JOBS) throw new Error(`There are already ${MAX_JOBS} scheduled jobs, the most there can be. Remove one first.`);
  if (kind != null && !KINDS.includes(kind)) throw new Error(`kind must be one of ${KINDS.join(', ')}.`);
  if (cron != null && repeat != null && repeat !== '') throw new Error('Give either a cron expression or a repeat, not both.');
  let r = null, at;
  if (cron != null) {
    parseCron(cron);
    if (minCronGapMs(cron, now) < MIN_INTERVAL_MS) throw new Error(`A job can't run more often than every ${MIN_INTERVAL_MS / 60_000} minutes.`);
    at = nextCron(cron, now);
    if (at == null) throw new Error('That cron expression never comes up.');
  } else { r = repeatOf(repeat); at = firstOn(r, dueOf(due, now)); }
  const j = { id: newId(), ...(currentOrigin() ? { origin: 'phone' } : {}), title, brief, type, returns: returns ?? null, subagent: subagent ? String(subagent).slice(0, 40) : null, due: at, repeat: r?.spec ?? null, repeatFrom: r ? at : null, cron: cron ?? null, kind: kind ?? null, workspaceId: workspaceId ? String(workspaceId).slice(0, 40) : null, fails: 0, deferrals: 0, paused: false, createdAt: now, lastRunAt: null, lastAgentId: null, lastError: null, runs: 0 };
  load().jobs.push(j);
  await save();
  return copy(j);
}

/** paused, due (a new first time; it moves the series), repeat (null or 'none' stops repeating), title, brief. */
export async function updateJob(id, { paused, due, repeat, title, brief } = {}, now = Date.now()) {
  const j = find(id);
  if (!j) return null;
  if (title !== undefined && String(title).trim()) j.title = String(title).trim().slice(0, 60);
  if (brief !== undefined && String(brief).trim()) { j.brief = String(brief).trim().slice(0, 8000); if (currentOrigin()) j.origin = 'phone'; } // words a phone text wrote: marked for good
  if (due !== undefined) { j.due = dueOf(due, now); if (j.repeat) j.repeatFrom = j.due; }
  if (repeat !== undefined) {
    const r = repeat === 'none' ? null : repeatOf(repeat);
    if (r && j.due == null) j.due = now; // a finished one-off made to repeat starts again now
    j.repeat = r?.spec ?? null; j.repeatFrom = r ? j.due : null;
    if (r) j.due = j.repeatFrom = firstOn(r, j.due);
  }
  if (paused !== undefined) {
    j.paused = !!paused;
    if (!j.paused) j.fails = 0; // resumed by hand: a fresh start for the failure count
    // Resumed after a while: carry on from the next time still to come, not with the ones that went by.
    if (!j.paused && (j.repeat || j.cron) && j.due != null && j.due <= now) j.due = following(j, now);
  }
  await save();
  return copy(j);
}

export async function removeJob(id) {
  const all = load().jobs, i = all.findIndex((j) => j.id === String(id));
  if (i < 0) return null;
  const [j] = all.splice(i, 1);
  await save();
  return j;
}

export const getJob = (id) => copy(find(id));
/** Soonest next run first; paused and finished one-offs last. */
export const listJobs = () => load().jobs.map(copy).sort((a, b) => ((a.paused || a.due == null) - (b.paused || b.due == null)) || ((a.due ?? Infinity) - (b.due ?? Infinity)) || a.createdAt - b.createdAt);

/** When the next job is due (ms), so the timer can sleep until then; null for none. */
export function nextJobDue() {
  const t = load().jobs.filter((j) => !j.paused && j.due != null).map((j) => j.due);
  return t.length ? Math.min(...t) : null;
}

const LATE_MS = 3 * 60_000; // later than this after its time, a run says it was late (the timer wakes at least every minute)

/** The jobs whose time has come. A repeating one moves on to its next time after `now` (runs missed meanwhile are
 *  skipped, so there's one catch-up run, never a stack of them); a one-off is left with no next time. */
export async function takeDueJobs(now = Date.now()) {
  const due = load().jobs.filter((j) => !j.paused && j.due != null && j.due <= now);
  if (!due.length) return [];
  const fired = due.map((j) => ({ ...copy(j), lateBy: now - j.due > LATE_MS ? now - j.due : 0 }));
  for (const j of due) j.due = following(j, now);
  await save();
  return fired;
}

/** A run started (agentId) or couldn't (error). Doesn't touch the schedule: "run now" leaves the next time as it was. */
export async function markRun(id, { agentId = null, error = null } = {}, now = Date.now()) {
  const j = find(id);
  if (!j) return null;
  j.lastRunAt = now; j.runs = (j.runs ?? 0) + 1;
  if (agentId) j.lastAgentId = agentId;
  j.lastError = error ? String(error).slice(0, 200) : null;
  await save();
  return copy(j);
}

/** A scheduler run ended: ok, or failed (error). Counts failures in a row; at FAIL_LIMIT the job is paused.
 *  Returns { job, pausedNow }, or null for an unknown id. */
export async function recordResult(id, { ok = true, error = null } = {}, now = Date.now()) {
  const j = find(id);
  if (!j) return null;
  j.lastRunAt = now; j.runs = (j.runs ?? 0) + 1; j.deferrals = 0;
  j.lastError = ok ? null : String(error ?? 'it failed').slice(0, 200);
  j.fails = ok ? 0 : (j.fails ?? 0) + 1;
  const pausedNow = !ok && j.fails >= FAIL_LIMIT && !j.paused;
  if (pausedNow) j.paused = true;
  await save();
  return { job: copy(j), pausedNow };
}

/** Put a job back to `until` because it could not run now. Counts how many times in a row; returns that count (null if unknown).
 *  A repeating job whose own next time is sooner keeps it: this occurrence is just skipped. */
export async function deferJob(id, until) {
  const j = find(id);
  if (!j) return null;
  j.deferrals = (j.deferrals ?? 0) + 1;
  if (j.due == null || until < j.due) j.due = until;
  await save();
  return j.deferrals;
}

/** One line per job for the live state and list_jobs. */
export function jobsText(fmtWhen, list = listJobs()) {
  return list.map((j) => `- ${j.id}: ${j.title} (${j.kind ?? j.type}${j.subagent ? `, ${j.subagent}` : ''})${j.paused ? ' [paused]' : j.due != null ? ` next ${fmtWhen(j.due)}` : ' [ran; no next time]'}${j.repeat ? ` [repeats ${repeatLabel(j.repeat)}]` : j.cron ? ` [cron ${j.cron}]` : ''}${j.lastRunAt ? `, last ran ${fmtWhen(j.lastRunAt)}${j.lastAgentId ? ` as agent ${j.lastAgentId}` : ''}${j.lastError ? ` but didn't start: ${j.lastError}` : ''}` : ''}`).join('\n');
}

/** What the agent is given each run: the job's brief, said to be a scheduled run, so it doesn't wait for anyone. */
export const jobBrief = (j, userName = 'the user') => `This is a scheduled job ${userName} set up ("${j.title}"${j.repeat ? `, runs ${repeatLabel(j.repeat)}` : ''}). Nobody is waiting at the screen: do the work, then report.\n\n${j.brief}`;
