// Capabilities: one view over what Jarvis can do beyond his built-in tools: skills (skills.mjs), connections (mcp.mjs) and the
// tool list. Adds the on/off switch, a per-agent grant, install without a restart, and a plain-words answer for what is missing.
// The state lives in capabilities.json in the data dir (atomic write via store.mjs). Skills are read from disk on every call and the
// gate below is checked live, so a new, enabled or disabled skill takes effect on the very next request, no rebuild or restart.
// Installing is one-time-approval class "install" (approvals.mjs): the question text uses the phrasings it already classifies.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { DIR, readJson, writeJson } from './store.mjs';
import { deleteSkill, fetchSkills, installSkill, listSkills, screenSkill, setSkillGate, slugOf } from './skills.mjs';

export const AGENTS = ['scout', 'builder', 'writer', 'reviewer', 'tidier'];
export const CAPABILITIES_FILE = path.join(DIR, 'capabilities.json');

// What Jarvis can name when a request needs something he lacks: [pattern, what to call it, how it is added].
const KNOWN = [
  [/calendar|schedule a meeting|appointment|event/i, 'a Google Calendar connection', 'connection'],
  [/spotify|music|playlist|song/i, 'a Spotify connection', 'connection'],
  [/gmail|e-?mail|inbox/i, 'a Gmail connection', 'connection'],
  [/drive|google docs?|sheets?|slides/i, 'a Google Drive connection', 'connection'],
  [/github|pull request|repo/i, 'a GitHub connection', 'connection'],
  [/notion|linear|slack|todoist/i, (m) => `a ${m[0][0].toUpperCase()}${m[0].slice(1).toLowerCase()} connection`, 'connection'],
];

/** A short fingerprint of a connection's entry: lets the record notice a changed entry without keeping its address, arguments or keys. */
export const fingerprintOf = (e) => createHash('sha256').update(JSON.stringify(e ?? {})).digest('hex').slice(0, 16);
const clean = (s) => String(s ?? '').toLowerCase();
const COMMON = new Set('the and for you your can with this that from into what when where how app apps please could would should make get use using need want just open help have has are was not all any some'.split(' '));
const words = (s) => clean(s).split(/[^a-z0-9]+/).filter((w) => w.length > 2);

export function createCapabilities({ file = CAPABILITIES_FILE, mcp = null, tools = () => [], approve = async () => false, fetchFn = fetchSkills, userName = 'Inbal', log = () => {}, bind = true } = {}) {
  // Loaded once. A record that cannot be parsed fails CLOSED: what it said was switched off stays off (salvaged from the damaged text),
  // the damaged file is kept as capabilities.json.corrupt-<time> (store.readJson) and the log says so.
  let state = (() => {
    let raw = null;
    try { raw = readFileSync(file, 'utf8'); } catch {}
    let j = null, damaged = false;
    if (raw != null) { try { j = JSON.parse(raw); } catch { damaged = true; } }
    if (damaged) j = readJson(file, { backup: true }); // moves the damaged file aside, then tries the .bak
    else if (raw == null) j = readJson(file, { backup: true });
    const s = j && typeof j === 'object' ? { skills: j.skills ?? {}, connections: j.connections ?? {} } : { skills: {}, connections: {} };
    if (damaged) {
      const off = [...String(raw).matchAll(/"([^"\n]+)":\s*\{[^{}]*?"enabled":\s*false/g)].map((m) => m[1]);
      for (const n of off) for (const b of ['skills', 'connections']) if (!j || s[b][n] || b === 'skills') s[b][n] = { ...s[b][n], enabled: false };
      log('capabilities_record_corrupt', { salvagedDisabled: off.length, usedBackup: !!j });
    }
    return s;
  })();
  const save = () => writeJson(file, { version: 1, updatedAt: new Date().toISOString(), skills: state.skills, connections: state.connections }, { backup: true });
  const rec = (kind, key) => state[kind][key];

  // The gate skills.mjs checks on every list/read: a disabled skill is invisible to everyone; a grant limits which agents see it.
  const allowed = (slug, agent) => {
    const r = rec('skills', slug);
    if (r?.enabled === false) return false;
    return !(agent && r?.agents && !r.agents.includes(agent));
  };
  if (bind) setSkillGate(allowed); // skills.mjs has one gate (it reads the disk by itself); bind:false builds a view that leaves it alone

  const connectionRows = () => { try { return mcp?.status?.() ?? []; } catch { return []; } };
  /** id → { kind: 'skill'|'connection', key } or null. Accepts "skill:x", "connection:x", or a bare name. */
  function resolve(id) {
    const raw = String(id ?? '').trim();
    const m = /^(skill|connection):(.+)$/i.exec(raw);
    const kind = m?.[1].toLowerCase(), name = (m ? m[2] : raw).trim();
    if (kind !== 'connection') { const slug = slugOf(name); if (listSkills({ all: true }).some((s) => s.slug === slug)) return { kind: 'skill', key: slug }; }
    if (kind !== 'skill') { const c = connectionRows().find((r) => clean(r.name) === clean(name)); if (c) return { kind: 'connection', key: c.name }; }
    return null;
  }
  const need = (id) => { const r = resolve(id); if (!r) throw new Error(`I have no skill or connection called "${id}".`); return r; };

  function listCapabilities() {
    const skills = listSkills({ all: true }).map((s) => ({ id: `skill:${s.slug}`, slug: s.slug, name: s.name, description: s.description, enabled: rec('skills', s.slug)?.enabled !== false, agents: rec('skills', s.slug)?.agents ?? AGENTS.slice() }));
    const connections = connectionRows().map((c) => ({ id: `connection:${c.name}`, name: c.name, enabled: c.enabled !== false, state: c.state, toolCount: c.toolCount, error: c.error ?? null, agents: rec('connections', c.name)?.agents ?? AGENTS.slice() }));
    const toolList = (tools() ?? []).map((t) => t.name).filter(Boolean);
    const enabled = [...skills, ...connections].filter((x) => x.enabled).map((x) => x.id);
    return { skills, connections, tools: toolList, enabled };
  }

  async function setOn(id, on) {
    const { kind, key } = need(id);
    if (kind === 'skill') { state.skills[key] = { ...rec('skills', key), enabled: on }; await save(); }
    else {
      const r = await mcp.setEnabled(key, on); // reconnects or disconnects now
      state.connections[key] = { ...rec('connections', key), enabled: on }; await save();
      if (on && r && !r.ok) return { id: `connection:${key}`, kind, enabled: true, warning: `${key} is switched on but not working yet: ${r.requiresAuth ? 'it needs sign-in' : r.needsKey ? `it needs ${r.needsKey.join(', ')}` : r.error || 'it did not connect'}.` };
    }
    log('capability_toggle', { id: `${kind}:${key}`, on });
    return { id: `${kind}:${key}`, kind, enabled: on };
  }
  const enable = (id) => setOn(id, true);
  const disable = (id) => setOn(id, false);

  /** Limits (or restores) one agent's use of a capability. Starts from "everyone", so granting nobody-but-scout is
   *  grantToAgent(id, 'scout') after revoking the rest. The main assistant is not an agent and is never limited by a grant. */
  async function grantToAgent(id, agent, allow = true) {
    const a = clean(agent);
    if (!AGENTS.includes(a)) throw new Error(`There is no agent called "${agent}". The crew is ${AGENTS.join(', ')}.`);
    const { kind, key } = need(id), bucket = kind === 'skill' ? 'skills' : 'connections';
    const now = new Set(rec(bucket, key)?.agents ?? AGENTS);
    if (allow) now.add(a); else now.delete(a);
    state[bucket][key] = { ...rec(bucket, key), agents: AGENTS.filter((x) => now.has(x)) };
    await save();
    return { id: `${kind}:${key}`, agents: state[bucket][key].agents };
  }
  const connectionAllowed = (name, agent) => { const r = rec('connections', name); return r?.enabled !== false && !(agent && r?.agents && !r.agents.includes(agent)); };
  /** What one agent may use right now. */
  function forAgent(agent) {
    return { skills: listSkills({ agent }).map((s) => s.slug), connections: connectionRows().filter((c) => c.enabled !== false && connectionAllowed(c.name, agent)).map((c) => c.name) };
  }

  /** Installs a skill (a link, `owner/repo`, `npx skills add …`) or a connection ({ mcp: { name, command, args | url } }) so it works
   *  at once. Always needs the one-time yes (class "install"); a no installs nothing. */
  async function install(source, { skill = null, signal } = {}) {
    if (source && typeof source === 'object' && source.mcp) {
      const m = source.mcp;
      if (!m.name) throw new Error('A connection needs a name.');
      if (!mcp) throw new Error('Connections are not available right now.');
      const where = m.url ?? [m.command, ...(m.args ?? [])].join(' ');
      if (!(await approve(`Connect ${m.name}? Run ${where}`, { signal }))) throw new Error(`${userName} said no, so ${m.name} was not connected.`);
      const r = await mcp.add({ name: m.name, command: m.command, args: m.args, url: m.url }); // keys never ride along: only add_connection takes them, into the secret store
      state.connections[m.name] = { ...rec('connections', m.name), enabled: true, installedAt: Date.now(), fingerprint: fingerprintOf({ url: m.url, command: m.command, args: m.args }) }; // a fingerprint, never the address
      await save();
      const ok = !!r?.ok;
      return { installed: [`connection:${m.name}`], ok, note: ok ? `${m.name} is connected with ${r.tools?.length ?? 0} tools.` : `${m.name} is saved but not working: ${r?.requiresAuth ? `it needs ${userName} to sign in` : r?.needsKey ? `it needs ${r.needsKey.join(', ')}` : r?.error || 'it did not connect'}.` };
    }
    const got = await fetchFn(String(source ?? ''), { pick: skill });
    if (got.choices) return { choices: got.choices, from: got.from, installed: [] };
    const list = got.skills;
    const bad = list.map(screenSkill).filter(Boolean);
    if (bad.length) throw new Error(bad.join(' '));
    const cut = (t, n) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
    const question = list.length === 1
      ? `Install the skill "${list[0].name}" from ${list[0].from}? ${cut(list[0].description, 140)}`
      : `Install ${list.length} skills from ${list[0].from.split('/').slice(0, 3).join('/')}: ${cut(list.map((k) => k.name).join(', '), 160)}?`;
    if (!(await approve(question, { signal }))) throw new Error(`${userName} said no, so nothing was installed.`);
    const installed = [];
    for (const k of list) {
      const r = await installSkill(k);
      state.skills[r.slug] = { ...rec('skills', r.slug), enabled: true, installedAt: Date.now(), source: k.from };
      installed.push(`skill:${r.slug}`);
    }
    await save();
    return { installed };
  }

  /** For installs made through install_skill: keeps the record complete (the one-time yes was asked there). */
  async function recordInstalled(list) {
    for (const it of list ?? []) {
      // A connection (re)added starts clean: an old switched-off state or narrowed agent list belonged to the one that was removed.
      if (it.kind === 'connection') state.connections[it.name] = { enabled: true, installedAt: Date.now(), fingerprint: it.fingerprint ?? null };
      else state.skills[it.slug] = { ...rec('skills', it.slug), enabled: true, installedAt: Date.now(), source: it.source ?? null };
    }
    await save();
  }
  /** For removals made elsewhere (forget_skill): drops the record. id: "skill:x" or "connection:x". */
  async function recordRemoved(id) {
    const m = /^(skill|connection):(.+)$/.exec(String(id));
    if (!m) return;
    delete state[m[1] === 'skill' ? 'skills' : 'connections'][m[2]];
    await save();
  }

  /** Removes a skill or a connection and drops its record. A connection also holds keys, so it asks first. */
  async function remove(id, { signal } = {}) {
    const { kind, key } = need(id);
    if (kind === 'skill') await deleteSkill(key);
    else {
      if (!(await approve(`Remove the ${key} connection and its keys?`, { signal }))) throw new Error(`${userName} said no, so ${key} stays.`);
      await mcp.remove(key);
    }
    delete state[kind === 'skill' ? 'skills' : 'connections'][key];
    await save();
    return { id: `${kind}:${key}`, removed: true };
  }

  /** A request could not be done: name what is missing in plain words (Jarvis says `say`). Looks first at what is already
   *  here but off or not signed in, then at what could be added. */
  function recommend(missing) {
    const text = String(missing ?? '').trim();
    if (!text) return { say: `I could not tell what was missing, ${userName}.`, kind: 'unknown' };
    const want = new Set(words(text).filter((w) => !COMMON.has(w)));
    // A name word is enough; from a description it takes two shared words that aren't common ones (wave 4: "the", "can" and "app" matched anything).
    const hit = (label, hay) => words(label).some((w) => want.has(w) && !COMMON.has(w)) || new Set(words(hay).filter((w) => want.has(w) && !COMMON.has(w))).size >= 2;
    for (const s of listCapabilities().skills) {
      if (hit(s.name, s.description) && !s.enabled) return { kind: 'disabled', id: s.id, say: `I have a skill for that, ${userName}: ${s.name}. It is switched off. Shall I turn it on?` };
    }
    for (const c of listCapabilities().connections) {
      if (!hit(c.name, '')) continue;
      if (!c.enabled) return { kind: 'disabled', id: c.id, say: `The ${c.name} connection is here but switched off. Shall I turn it on?` };
      if (c.state && c.state !== 'connected') return { kind: 'needs-signin', id: c.id, say: `The ${c.name} connection is not working: ${c.error || c.state}. ${/sign|auth/i.test(`${c.state} ${c.error}`) ? `You will need to sign in to it, ${userName}.` : ''}`.trim() };
    }
    for (const [re, label, how] of KNOWN) {
      const m = re.exec(text);
      if (m) {
        const name = typeof label === 'function' ? label(m) : label;
        const have = listCapabilities().connections.find((c) => c.enabled && clean(name).includes(clean(c.name)));
        if (have) return { kind: 'unsupported', id: have.id, say: `${have.name} is already connected, ${userName}, but it does not offer what that needs. I would need a skill or another connection for "${text.slice(0, 80)}".` };
        return { kind: 'missing', how, capability: name, say: `I cannot do that yet, ${userName}. I would need ${name}. I can set it up if you say so, and you would sign in once.` }; }
    }
    return { kind: 'missing', how: 'skill', capability: text, say: `I cannot do that yet, ${userName}. I do not have a skill or connection for "${text.slice(0, 80)}". If you point me to one, I can install it.` };
  }

  return { listCapabilities, enable, disable, install, remove, recordInstalled, recordRemoved, recommend, grantToAgent, forAgent, connectionAllowed, resolve, allowed, get record() { return JSON.parse(JSON.stringify(state)); }, file };
}

/** The three assistant tools. Descriptions are kept short (the prompt budget). */
export function createCapabilityTools({ caps, z }) {
  const fmt = (c) => [
    `Skills: ${c.skills.map((s) => `${s.slug}${s.enabled ? '' : ' (off)'}`).join(', ') || 'none'}`,
    `Connections: ${c.connections.map((s) => `${s.name}${s.enabled ? '' : ' (off)'} ${s.state ?? ''}`.trim()).join(', ') || 'none'}`,
    `Tools: ${c.tools.length}`,
  ].join('\n');
  return [
    { name: 'list_capabilities', description: 'List skills, connections and tool count, with which are on.', parameters: z.object({}), execute: async () => fmt(caps.listCapabilities()) },
    { name: 'enable_capability', description: 'Switch a skill or connection on. id: its name.', parameters: z.object({ id: z.string().min(1).max(80) }),
      execute: async ({ id }) => { const r = await caps.enable(id); return r.warning ?? `Switched on ${r.id}.`; } },
    { name: 'disable_capability', description: 'Switch a skill or connection off. id: its name.', parameters: z.object({ id: z.string().min(1).max(80) }),
      execute: async ({ id }) => `Switched off ${(await caps.disable(id)).id}.` },
  ];
}
