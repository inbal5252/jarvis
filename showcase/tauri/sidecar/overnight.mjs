import { shortTopic } from './didlines.mjs';
import { reportRules } from './nightreport.mjs';
// Overnight jobs: "overnight, research five keyboards and write a comparison". Kept on a list, done one after the other from 1:00 by his subagents while he
// sleeps, and reported once in the morning. They only prepare: whatever sends, posts, pays or deletes waits for his yes, as always.
import { randomBytes } from 'node:crypto';
import { clip, tidy } from './phrases.mjs';

export const MAX_NIGHT = 3, FROM = 1, UNTIL = 6.5, STOP = 7, REPORT = 7, LONG = 90 * 60_000, MAX_STEPS = 40, MAX_TOKENS = 2_000_000;
// The first 7:00 after a job started at night: nothing of the night runs past it.
const stopAt = (started) => { const d = new Date(started); return d.getHours() < STOP ? d.setHours(STOP, 0, 0, 0) : Infinity; };
const WORK = /^(?:research|find|look|compare|write|draft|make|build|create|design|plan|prepare|check|collect|list|sum|summari[sz]e|translate|organi[sz]e|sort|learn|study|analy[sz]e|review|fix|improve|test|get|gather|figure|come up|think|generate|work|read|turn|update|edit)\b/i;
const NIGHT = "(?:overnight|(?:tonight )?while (?:i(?:[’']m| am) (?:asleep|sleeping)|i sleep))";
/** { kind: 'add', text } | 'list' | 'report' | 'cancel' (q?) | 'now' | null */
export function parseOvernight(said) {
  const t = tidy(said); if (!t || t.length > 900) return null; let m;
  if (/^(?:what (?:did|have) you (?:do|done|get done|finish)(?: for me)? (?:overnight|last night|while i (?:slept|was (?:asleep|sleeping)))|(?:read |show |give )?(?:me )?(?:the |my )?(?:overnight|night) report|how did the overnight jobs? go)$/i.test(t)) return { kind: 'report' };
  if (/^(?:what(?:[’']s| is| are| do you have)(?: on| planned| queued| the| my)?(?: the| my)? (?:for )?overnight(?: list| jobs?)?|(?:list|show)(?: me)? (?:the |my )?overnight (?:jobs|list)|(?:the |my )?overnight (?:jobs|list))$/i.test(t)) return { kind: 'list' };
  if (/^(?:run|start|do) (?:the |my )?overnight (?:jobs?|list) now$/i.test(t)) return { kind: 'now' };
  if ((m = /^(?:cancel|remove|delete|clear|drop) (?:all )?(?:the |my )?overnight (?:jobs?|list)(?: (?:about|on|for) (.+))?$/i.exec(t))) return { kind: 'cancel', q: m[1] ?? null };
  m = /^(?:add|new|make|queue|save) (?:an? )?(?:new )?overnight job(?: to|[:,])? (.+)$/i.exec(t) ?? /^add (?:to|this to) (?:the |my )?overnight (?:list|jobs)[:,]? (.+)$/i.exec(t) ?? new RegExp(`^(?:do this )?${NIGHT}[:,]? (?:please |can you |i want you to |you can )*(.+)$`, 'i').exec(t) ?? new RegExp(`^(.+?),? ${NIGHT}$`, 'i').exec(t) ?? /^tonight[,:]? (?:please |can you |i want you to |you can )*((?:research|build|make|write|compare|find|design|draft)\b.+)$/i.exec(t);
  const text = m?.[1]?.trim(); if (!text || text.split(' ').length < 2 || /^remind\b/i.test(text)) return null;
  return /^(?:add|new|make|queue|save)\b.*overnight/i.test(t) || WORK.test(text) ? { kind: 'add', text } : null;
}
export const crewFor = (t) => (/^(?:build|make|create|design|code|fix|improve|test|generate)\b/i.test(t) ? ['builder', 'maker'] : /^(?:write|draft|translate|edit|come up|turn)\b/i.test(t) ? ['writer', 'maker'] : ['scout', 'researcher']);
export const nightBrief = (who, text) => `${who} asked for this before going to sleep: "${text}"\nDo it completely, alone. ${who} is asleep and cannot answer, so choose sensibly and note what you chose. Only prepare: do not send, post, buy, book, sign up, delete or change anything outside your own folder. ${reportRules(text)}`;
const dayOf = (t) => new Date(t).toLocaleDateString('en-CA');
const done = (s) => ['done', 'failed', 'needs', 'late'].includes(s);

/** load() → { jobs, report }, save(o), start({ title, brief, crew, origin }) → agent id, agent(id) → { state, outcome, files: [paths], reason } | null, awake(on), tell({ title, body }), saveText(name, text) → path */
export function createOvernight({ load, save, start, agent, stop = () => {}, collect = null, awake = () => {}, tell, saveText, who = () => 'the user', now = Date.now, log = () => {}, changed = () => {} }) {
  const get = () => { const d = load() ?? {}; return { jobs: Array.isArray(d.jobs) ? d.jobs : [], report: d.report ?? null, forced: d.forced === true }; };
  const put = async (d) => { await save(d); changed(); };
  const open = (d) => d.jobs.filter((j) => !done(j.state));
  let ticking = false, kept = false;
  const line = (j) => (j.short ? j.short : j.state === 'done' ? `The job about ${shortTopic(j.text)}: ${j.outcome || 'done.'}` : j.state === 'needs' ? `The job about ${shortTopic(j.text)}: it stopped to ask you something.` : `The job about ${shortTopic(j.text)}: not finished${j.outcome ? `, ${j.outcome}` : ''}.`);
  async function run(c, { origin = null } = {}) {
    const d = get(), left = open(d);
    if (c.kind === 'add') {
      if (left.length >= MAX_NIGHT) return `There are ${MAX_NIGHT} overnight jobs already, the most for one night. Cancel one first.`;
      const text = clip(c.text, 700); if (left.some((j) => j.text.toLowerCase() === text.toLowerCase())) return 'That one is on the overnight list already.';
      d.jobs.push({ id: randomBytes(3).toString('hex'), text, at: now(), state: 'waiting', ...(origin ? { origin } : {}) }); await put(d); log('overnight', { event: 'add', jobs: left.length + 1 });
      return `It is on the overnight list. I start at 1 and tell you in the morning.${left.length ? '' : ' Leave the Mac plugged in with its lid open.'}`;
    }
    if (c.kind === 'list') return left.length ? `Overnight: ${left.map((j) => clip(j.text, 80)).join('; ')}.` : 'Nothing is on the overnight list. Say “overnight”, then what you want done.';
    if (c.kind === 'report') return d.report ? d.report.say : left.some((j) => j.state === 'working') ? 'I am still working on it.' : 'There is no overnight report yet.';
    if (c.kind === 'now') { if (!left.length) return 'Nothing is on the overnight list.'; d.forced = true; await put(d); void tick(); return `Starting now: ${left.length} job${left.length === 1 ? '' : 's'}, one after the other.`; }
    const q = c.q?.toLowerCase(), gone = d.jobs.filter((j) => j.state === 'waiting' && (!q || j.text.toLowerCase().includes(q))); if (!gone.length) return q ? 'I have no waiting overnight job like that.' : 'No overnight job is waiting.';
    await put({ ...d, jobs: d.jobs.filter((j) => !gone.includes(j)) }); return `Removed ${gone.length} overnight job${gone.length === 1 ? '' : 's'}.`;
  }
  /** Every minute. */
  async function tick() {
    if (ticking) return; ticking = true;
    try {
      const d = get(), t = now(), h = new Date(t).getHours() + new Date(t).getMinutes() / 60, hot = open(d).length > 0; let dirty = false;
      if (hot !== kept) { kept = hot; awake(hot); } if (!d.jobs.length) return;
      for (const j of d.jobs.filter((x) => x.state === 'working')) {
        const a = agent(j.agent), end = async (state, more = {}) => {
          Object.assign(j, { state, ...more }); dirty = true; log('overnight', { event: state });
          if (collect && a) await collect({ job: j, dir: a.dir, outcome: j.outcome ?? '', state }).then((r) => Object.assign(j, { short: r.short, report: r.file })).catch((e) => log('overnight', { event: 'report_failed', error: clip(e?.message ?? e, 100) }));
        };
        if (!a) await end('failed', { outcome: 'the work was lost when Jarvis restarted' });
        else if (a.state === 'done') await end('done', { outcome: clip(a.outcome ?? '', 200), files: (a.files ?? []).slice(0, 5) });
        else if (a.state === 'failed' || a.state === 'stopped') await end('failed', { outcome: clip(a.reason ?? 'it stopped', 120) });
        else if (a.state === 'waiting' && t - j.started > 3 * 60_000) await end('needs');
        else {
          const why = t >= stopAt(j.started) ? 'it was 7 in the morning' : t - j.started > LONG ? 'it was still working after an hour and a half' : (a.turns ?? 0) >= MAX_STEPS ? 'it used all its steps' : (a.tokens ?? 0) >= MAX_TOKENS ? 'it used all its allowance' : null;
          if (why) { stop(j.agent, why); await end('late', { outcome: why }); }
        }
      }
      if (h >= STOP) for (const j of d.jobs.filter((x) => x.state === 'waiting' && !d.forced && d.jobs.some((y) => y.started && stopAt(y.started) <= t) && x.at < new Date(t).setHours(FROM, 0, 0, 0))) { j.state = 'late'; j.outcome = 'there was no time left before 7'; dirty = true; }
      const next = d.jobs.find((j) => j.state === 'waiting'), night = h >= FROM && h < UNTIL && next && (dayOf(next.at) !== dayOf(t) || new Date(next.at).getHours() < FROM + 4);
      if (next && (d.forced || night) && !d.jobs.some((j) => j.state === 'working')) {
        try { next.agent = await start({ title: clip(next.text, 50), brief: nightBrief(who(), next.text), crew: crewFor(next.text), origin: next.origin ?? null }); next.state = 'working'; next.started = t; dirty = true; log('overnight', { event: 'start' }); }
        catch (e) { next.tries = (next.tries ?? 0) + 1; dirty = true; log('overnight', { event: 'wait', error: clip(e?.message ?? e, 100) }); if (next.tries >= 15) { next.state = 'failed'; next.outcome = clip(e?.message ?? 'it could not start', 120); } }
      }
      if (!open(d).length && (d.forced || h >= REPORT)) { // everything has ended: one report, then the list starts empty
        const ok = d.jobs.filter((j) => j.state === 'done').length, say = `${ok} of ${d.jobs.length} overnight job${d.jobs.length === 1 ? '' : 's'} done. ${d.jobs.map(line).join(' ')}`;
        const file = await saveText(`Overnight ${dayOf(t)}.md`, `# Overnight, ${dayOf(t)}\n\n${d.jobs.map((j) => `## ${j.text}\n\n${line(j)}\n${j.report ? `\nReport: ${j.report}\n` : ''}${(j.files ?? []).map((f) => `- ${f}`).join('\n')}`).join('\n\n')}\n`).catch(() => null);
        d.report = { at: t, say: clip(say, 1200), file, jobs: d.jobs.map((j) => ({ text: clip(j.text, 120), state: j.state, outcome: j.outcome ?? '', short: j.short ?? null, report: j.report ?? null })) }; d.jobs = []; d.forced = false; dirty = true; log('overnight', { event: 'report', ok });
        tell({ title: 'Your overnight jobs', body: d.report.say });
      }
      if (dirty) await put(d);
      if (kept && !open(d).length) { kept = false; awake(false); }
    } finally { ticking = false; }
  }
  const fresh = () => { const r = get().report; return r && now() - r.at < 20 * 36e5 ? r : null; };
  return { run, tick, owns: (id) => get().jobs.some((j) => j.agent === id), view: () => ({ jobs: open(get()).map(({ id, text, state }) => ({ id, text: clip(text, 120), state })), report: fresh() }), brief: () => { const r = fresh(); return r ? r.say : null; }, remove: async (id) => { const d = get(); await put({ ...d, jobs: d.jobs.filter((j) => j.id !== id || j.state !== 'waiting') }); } };
}
