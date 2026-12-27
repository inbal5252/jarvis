// What Jarvis DID, said in the first person ("I added “Dentist” to your calendar for Tuesday at 10:00"), from a task record: never
// his request quoted back. A plain request (a question, opening something, music, a timer) is not a task and gets no line.
// Plain rules, no model call. Message text is never part of a line.

const one = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1).replace(/\s+\S*$/, '')}…` : s);
const first = (s) => one(s).split(/(?<=[.!?])(?=\s|[A-Z])/)[0].trim().replace(/[.!?]+$/, '');
const named = (v) => { const t = one(v); return t && !/^\[.*\]$/.test(t) ? cut(t, 60) : null; }; // "[12 chars]" is a redacted value
const base = (p) => String(p ?? '').replace(/\/+$/, '').split('/').pop();

export const resultText = (r) => (typeof r === 'string' ? r : one(r?.summary ?? r?.reason ?? r?.stopReason ?? ''));

const CANT = /^(?:(?:sorry|unfortunately|apologies|my apologies)[,.]?\s*(?:sir[,.]?\s*)?(?:but\s+)?)?(?:I\s+(?:could not|couldn[’']t|can[’']t|cannot|was unable|am unable|wasn[’']t able|was not able|failed to)|I[’']m (?:unable|not able))(?!\s+(?:wait|agree|help but|tell (?:whether|if)))/i;
const BROKE = /\b(?:did not work|didn[’']t work|failed because|has failed|it failed)\b/i;
/** Does the final reply clearly say it could not do it? Only its first two sentences count. */
export function saysCouldNot(reply) {
  const s = resultText(reply).split(/(?<=[.!?])(?=\s|[A-Z])/).slice(0, 2).map((x) => x.trim());
  return s.some((x) => (CANT.test(x) && !/\bpassword\b/i.test(x)) || BROKE.test(x)); // not reading a password out is a choice, not a failure
}

const CHANGE = /(?:^|_)(CREATE|INSERT|ADD|UPDATE|PATCH|DELETE|REMOVE|SEND|REPLY|MOVE|UPLOAD|SHARE|TRASH)(?:_|$)/i;
function connFacts(slug, a = {}) {
  slug = String(slug ?? '');
  if (!CHANGE.test(slug) && slug !== 'calendar_create') return [];
  if (/calendar/i.test(slug)) {
    const s = a.start_datetime ?? a.start?.dateTime ?? a.start?.date ?? a.start;
    return [{ act: /DELETE|REMOVE/i.test(slug) ? 'event_gone' : /UPDATE|PATCH|MOVE/i.test(slug) ? 'event_change' : 'event', title: named(a.title ?? a.summary), when: typeof s === 'string' ? s : null }];
  }
  if (/draft/i.test(slug)) return [{ act: 'draft' }];
  if (/SEND|REPLY/i.test(slug)) return [{ act: /mail/i.test(slug) ? 'email' : 'message', who: named(a.recipient_email ?? a.to ?? a.recipient) }];
  return [{ act: 'connected', app: slug.split('_')[0].toLowerCase().replace(/^google(.+)/, 'google $1') }];
}

/** The facts worth keeping from one tool call's raw arguments (names and titles, never bodies). → [] when it changes nothing lasting. */
export function taskFacts(name, args = {}) {
  const a = args ?? {};
  switch (name) {
    case 'use_connection': {
      let x = a.args; try { if (typeof x === 'string') x = JSON.parse(x); } catch { x = null; }
      if (a.tool === 'COMPOSIO_MULTI_EXECUTE_TOOL') return (x?.tools ?? []).flatMap((t) => connFacts(t?.tool_slug, t?.arguments));
      return connFacts(a.tool, x && typeof x === 'object' ? x : {});
    }
    case 'message_contact': return [{ act: 'message', who: /\p{L}/u.test(a.to ?? '') ? named(a.to) : null, via: a.channel ?? null }];
    case 'write_file': return a.path ? [{ act: 'file', title: named(base(a.path)) }] : [];
    case 'write_in_docs': return [{ act: 'doc', title: named(a.title) }];
    case 'quit_app': return [{ act: 'closed', title: named(a.app ?? a.name) }];
    case 'close_apps': return [{ act: 'closed' }];
    case 'remember_commitment': { const t = named(a.text); return /\b(?:timer|alarm)\b/i.test(t ?? '') ? [] : [{ act: a.kind === 'reminder' || !a.kind ? 'reminder' : 'noted', title: t }]; }
    case 'remember_fact': return [{ act: 'fact' }];
    case 'save_skill': return [{ act: 'skill', title: named(a.name ?? a.title) }];
    case 'schedule_job': case 'schedule_task': return [{ act: 'scheduled', title: named(a.title ?? a.name) }];
    case 'ask_instinct': return [{ act: 'message', who: 'Instinct' }];
    default: return [];
  }
}

/** For a tool whose result is not kept in the history: did it really happen? */
export const outcomeOf = (name, raw) => {
  const s = typeof raw === 'string' ? raw : JSON.stringify(raw ?? '');
  if (name === 'message_contact') return /^"?Outcome: SENT\b/.test(s) ? 'ok' : 'no';
  return /\\?"successful\\?"\s*:\s*false/.test(s) ? 'no' : 'ok';
};

/** When, as he would hear it: "tomorrow at 10:00", "Tuesday at 10:00", "Tuesday 12 January at 10:00". */
export function whenText(iso, now = Date.now()) {
  const d = new Date(String(iso).length === 10 ? `${iso}T00:00:00` : iso);
  if (!iso || Number.isNaN(d.getTime())) return '';
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(), off = Math.round((day(d) - day(new Date(now))) / 864e5);
  const name = off === 0 ? 'today' : off === 1 ? 'tomorrow' : off > 1 && off < 7 ? d.toLocaleDateString('en-GB', { weekday: 'long' }) : d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '');
  return String(iso).length === 10 ? name : `${name} at ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
}

const q = (t, or) => (t ? `“${t}”` : or);
const app = (via) => (/whats/i.test(via ?? '') ? 'WhatsApp' : 'message');
function phrase(f, now) {
  const at = f.when ? whenText(f.when, now) : '', on = at ? ` for ${at}` : '';
  switch (f.act) {
    case 'event': return `added ${q(f.title, 'an event')} to your calendar${on}`;
    case 'event_change': return `changed ${q(f.title, 'an event')} in your calendar`;
    case 'event_gone': return `removed ${q(f.title, 'an event')} from your calendar`;
    case 'email': return f.who ? `sent ${f.who} an email` : 'sent your email';
    case 'draft': return 'wrote an email draft';
    case 'message': return f.who ? `sent ${f.who} your ${app(f.via)}` : `sent your ${app(f.via)}`;
    case 'file': return `made ${f.title ?? 'a file'}`;
    case 'doc': return `wrote ${q(f.title, 'a document')}`;
    case 'closed': return `closed ${f.title ?? 'your apps'}`;
    case 'reminder': return f.title ? `added a reminder, ${q(f.title)}` : 'added a reminder';
    case 'noted': return f.title ? `noted ${q(f.title)}` : 'saved a note';
    case 'fact': return 'saved that to my memory';
    case 'skill': return `saved the skill ${q(f.title, 'you showed me')}`;
    case 'scheduled': return `scheduled ${q(f.title, 'a job')}`;
    case 'connected': return `made a change in ${f.app.replace(/\b\w/g, (c) => c.toUpperCase())}`;
    case 'local': return f.text;
    default: return null;
  }
}

const LEAD = /^(?:(?:hey|ok|okay|so|and)[,\s]+)*(?:jarvis[,.:!\s]+)?(?:please[,\s]+)?(?:(?:can|could|would|will) you\s+|i (?:want|need) you to\s+|i(?:'d| would) like you to\s+|go ahead and\s+)?(?:please\s+)?/i;
/** A few words naming the subject of a request, never the request itself. */
export function shortTopic(words) {
  let t = one(words).replace(LEAD, '').split(/[.!?;]\s/)[0].replace(/[.!?]+$/, '');
  t = t.replace(/^(?:find|make|write|research|organi[sz]e|sort(?: out)?|clean up|tidy(?: up)?|create|build|do|go through|compare|look up|look for|search for|get|prepare|draw|generate|plan|check|open|send)\s+(?:me\s+)?(?:(?:a|an|the)\s+)?/i, '');
  const w = t.replace(/\bmy\b/gi, 'your').replace(/\bme\b/gi, 'you').split(' ').slice(0, 6);
  while (w.length > 1 && /^(?:and|or|then|to|the|a|an|for|on|in|of|with|your|you)[,]?$/i.test(w.at(-1))) w.pop();
  return w.join(' ').replace(/[,:]+$/, '') || 'something';
}

/** The record's steps with whether each one worked. */
function steps(task) {
  const out = [], waiting = new Map();
  for (const e of task.events ?? []) {
    const d = e.data ?? {};
    if (e.type === 'step' && d.name) { const s = { name: d.name, args: d.args, did: d.did, ok: false }; out.push(s); (waiting.get(d.name) ?? waiting.set(d.name, []).get(d.name)).push(s); }
    else if ((e.type === 'result' || e.type === 'error') && d.tool) { const s = waiting.get(d.tool)?.shift(); if (s) s.ok = e.type === 'result' && (d.outcome ?? outcomeOf(d.tool === 'message_contact' ? '' : d.tool, d.result)) !== 'no'; }
  }
  return out;
}
const factsOf = (s) => s.did ?? taskFacts(s.name, s.args);
const WRITES = /(?:^|[;&|]\s*)(?:mkdir|mv|cp|touch|rm|sips|ffmpeg|zip|unzip|say -o)\b|>\s*[~/"'\w]|\.save\(|writeFile|open\([^)]*['"]w/;
const changes = (list) => list.filter((s) => s.ok && (factsOf(s).length || (s.name === 'run_command' && WRITES.test(s.args?.command ?? ''))));
/** Did anything that changes something succeed in this record? */
export const changedSomething = (task) => changes(steps(task)).length > 0;

const isJob = (t) => ['job', 'agent', 'mission', 'overnight'].includes(t.source) || !!t.result?.mission;
const PAST = 'added|sent|made|wrote|created|saved|closed|booked|finished|moved|ordered|renamed|sorted|organi[sz]ed|deleted|generated|installed|updated|converted|scheduled|set up|built|found|put|cleared|cleaned|merged|filled|copied|drafted|compared|researched|collected|gathered';
const SAID = new RegExp(`^I(?:[’']ve| have)?\\s+(?:(?:successfully|now|also|just)\\s+)?((?:${PAST})\\b.*)$`, 'i');
const said = (reply) => { const f = first(reply), m = f.length <= 170 && !saysCouldNot(f) ? f.match(SAID) : null; return m ? m[1].replace(/,?\s*sir$/i, '') : null; };
const TOLD = /^(?:All )?[\w\s,'’“”-]{0,60}\b(?:has|have) been (?:\w+ed|made|sent|built|put|set)\b/i;

const failedTask = (t, list) => t.status !== 'stopped' && t.status !== 'running' && (t.status === 'failed' || (saysCouldNot(t.result) && !changes(list).length));

/** → the phrases (without "I") for what this record did; [] when it is not worth mentioning. */
export function didPhrases(task, now = Date.now()) {
  if (!task || task.status !== 'done') return [];
  const list = steps(task), reply = resultText(task.result);
  if (failedTask(task, list)) return [];
  if (isJob(task)) {
    const f = first(reply), mine = said(reply);
    return [mine ?? (f.length <= 170 && TOLD.test(f) ? `can report that ${f.charAt(0).toLowerCase()}${f.slice(1)}` : `finished the job you gave me: ${shortTopic(task.instruction)}`)];
  }
  const facts = changes(list).flatMap(factsOf), mine = said(reply);
  if (facts.length) {
    const own = mine && facts.length === 1 && !['message', 'email', 'draft', 'event', 'fact', 'local'].includes(facts[0].act);
    return [...new Set((own ? [mine] : facts.map((f) => phrase(f, now))).filter(Boolean))];
  }
  // Nothing typed tells what changed (a command, clicks on screen): only its own clear statement, and only when something really ran.
  const worked = list.some((s) => s.ok && (['act_in_app', 'web_page', 'type_in_window'].includes(s.name) || changes([s]).length));
  return mine && worked && !/^found\b/i.test(mine) ? [mine] : [];
}
/** → "I added … ." or null */
export function didLine(task, now = Date.now()) {
  const p = didPhrases(task, now);
  return p.length ? `${joinDid(p, '')}` : null;
}

/** "Today I added X, sent Y, and made Z." Four at most. → null when there is nothing. */
export function joinDid(phrases, lead = 'Today') {
  const all = [...new Set((phrases ?? []).filter(Boolean))];
  if (!all.length) return null;
  const l = all.slice(0, 4), more = all.length - l.length;
  if (more) l.push(`${more} more thing${more === 1 ? '' : 's'}`);
  const body = l.length === 1 ? l[0] : l.length === 2 && !l[0].includes(',') ? `${l[0]} and ${l[1]}` : `${l.slice(0, -1).join(', ')}, and ${l.at(-1)}`;
  return `${lead ? `${lead} ` : ''}I ${body}.`;
}

/** A short order ("Order flowers") as it reads after "I couldn't", or null. */
function plainDo(words) {
  const t = one(words).replace(LEAD, '').replace(/[.!?…]+$/, '');
  if (!/^(?:order|book|buy|cancel|move|rename|delete|add|send|play|turn|set|call|download|install|update|close|open|save|read|fix)\b/i.test(t) || t.split(' ').length > 7) return null;
  return `${t.charAt(0).toLowerCase()}${t.slice(1).replace(/\bmy\b/gi, 'your').replace(/\bme\b/gi, 'you')}`;
}

/** → "I couldn't …" for a record that failed, else null (stopped by him is not a failure). */
export function failLine(task) {
  if (!task) return null;
  const list = steps(task);
  if (!failedTask(task, list) || (task.result?.stale && !isJob(task))) return null;
  const reply = resultText(task.result), f = first(reply);
  if (CANT.test(f) && f.length <= 160) return `${f.replace(/^.*?(?=I\b)/, '').replace(/,\s*sir$/i, '')}.`;
  const last = [...list].reverse(), fact = last.flatMap(factsOf)[0], tried = (n) => last.some((s) => s.name === n);
  const asked = plainDo(task.instruction);
  const what = isJob(task) ? `finish the job about ${shortTopic(task.instruction)}`
    : fact?.act === 'message' ? `send your ${app(fact.via)}${fact.who ? ` to ${fact.who}` : ''}`
      : fact?.act === 'email' ? `send your email${fact.who ? ` to ${fact.who}` : ''}`
        : fact?.act === 'event' ? `add ${q(fact.title, 'the event')} to your calendar`
          : fact?.act === 'file' ? `make ${fact.title ?? 'the file'}`
            : tried('take_screenshot') ? 'look at your screen'
              : asked ?? `finish what you asked about ${shortTopic(task.instruction)}`;
  const why = f && f.length <= 70 && !CANT.test(f) && !/^(?:on it|done|ok)/i.test(f) ? ` (${f})` : '';
  return `I couldn't ${what}${why}.`;
}

/** The line a local shortcut answered with (no model, so no steps) → the phrase for what it did, or null. */
export function fromReply(reply, asked = '', now = Date.now()) {
  const r = one(reply); let m;
  if ((m = r.match(/^Added: (.+), \w+,? (\d{1,2} \w+) at (\d\d:\d\d)\.$/))) return `added “${m[1]}” to your calendar for ${whenText(new Date(`${m[2]} ${new Date(now).getFullYear()} ${m[3]}`), now) || `${m[2]} at ${m[3]}`}`;
  if ((m = r.match(/^Added to your Google Calendar on (.+?): "(.+?)"/))) return `added “${m[2]}” to your calendar for ${m[1]}`;
  if (/^Sent to your own Gmail\b/.test(r)) return 'emailed you a note';
  if ((m = r.match(/^Sent to (?!his\b|your\b|the\b|my\b)([^:.,]{1,40}?)( on WhatsApp)?\.( |$)/))) return `sent ${m[1]} your ${m[2] ? 'WhatsApp' : 'message'}`;
  if ((m = r.match(/^I closed (\d+) apps?: (.+?)\./))) return Number(m[1]) > 3 ? `closed ${m[1]} apps` : `closed ${m[2]}`;
  if (/^Made the picture\b/.test(r)) { const of = one(asked).match(/\b(?:picture|image|drawing|photo) of (.+?)[.!?]*$/i); return of ? `made a picture of ${cut(of[1], 50)}` : 'made the picture you asked for'; }
  if ((m = r.match(/^Added “(.+?)” to Apple Reminders/))) return `added “${m[1]}” to your Apple Reminders`;
  if (/^Saved it as a new note in Apple Notes/.test(r)) return 'saved a note in Apple Notes';
  if ((m = r.match(/^Added the goal “(.+?)”/))) return `added the goal “${m[1]}”`;
  if ((m = r.match(/^Added(?: for \w+)?: (.+?)(?:, due [^.]+)?\.$/))) return `added the task “${m[1]}”`;
  if ((m = r.match(/^(Saved|Updated) the macro “(.+?)”/))) return `${m[1].toLowerCase()} the macro “${m[2]}”`;
  if (/^(?:I saved that|Saved that)\b/.test(r)) return r.replace(/^I /, '').replace(/^S/, 's').replace(/\.$/, '');
  return null;
}

/** A failure the failure log noted (a label like "An email to yourself", or a job's own words) → "I couldn't …". */
export function failedNote({ what, why } = {}) {
  const w = one(what), because = one(why).split(/(?<=[.!?]) /)[0].replace(/[.!?]+$/, '');
  const o = /^an email to yourself$/i.test(w) ? 'send an email to yourself' : /^a message$/i.test(w) ? 'send your message' : plainDo(w) ?? `finish the job about ${shortTopic(w)}`;
  return `I couldn't ${o}${because ? ` (${cut(because, 50)})` : ''}.`;
}
