// Roamies' tools for a Gemini Live session: the declarations that go into setup.tools, and the runner that executes a
// toolCall from the server.
// - Nothing here decides what is safe. A call runs through the very same `tool.execute(args, ctx)` objects the normal
//   chat gives its agent (tools.mjs), so safety.mjs (BLOCK tables, checkRead/checkOpen/checkFetch…), the always-ask
//   confirmations (`ask`) and the hands helper's HANDS_OFF list all apply exactly as in chat. This file only picks
//   which tools Live is *offered* (LIVE_EXCLUDED, LIVE_PRIORITY) and adapts shapes: zod/JSON schema → Gemini's schema subset, and a tool's
//   result (text and image blocks) → a toolResponse plus realtime frames (a toolResponse can't carry an image).
import { NO_RESULT } from './effects.mjs';
import { redactValue, environmentSecrets, resolveToolSchema } from '@kenkaiiii/gg-ai';
import { redactSensitive } from './sensitive.mjs';

// Offered to Live: everything the normal chat agent has (owner decision: Live does what the other models do). The set is
// a deny list, not an allow list, so a tool added to tools.mjs, agents.mjs or mcp.mjs is offered to Live too. Nothing is
// weakened by that: every call below still goes through the tool's own execute() and so through safety.mjs, the
// always-ask prompts (answerable by voice) and the hands helper's HANDS_OFF.
// Left out: `load_tools` only (the chat's own tool-search proxy: Live is declared all its tools up front, nothing to load).
export const LIVE_EXCLUDED = new Set(['load_tools']);

// Gemini caps how many function declarations one session takes (128). When there are more than `max`, the ones earliest in
// this list are kept; any tool not listed (a new one) ranks after these, in the order it was registered.
export const LIVE_PRIORITY = [
  // looking and reading
  'look', 'take_screenshot', 'read_window', 'screen_memory_search', 'second_brain_search', 'screen_memory', 'taught_task', 'list_windows', 'read_file', 'list_files', 'search_files', 'web_search', 'web_fetch', 'web_page', 'open', 'see_photo',
  // pointing and showing
  'draw', 'show_list', 'plan_steps',
  // the owner's own things: commitments, memory
  'remember_commitment', 'update_commitment', 'list_commitments', 'snooze_reminder', 'remember_fact', 'forget_fact', 'search_memory', 'search_conversations', 'index_folder', 'switch_workspace', 'list_workspaces',
  // acting
  'act_in_app', 'type_in_window', 'quit_app', 'focus_app', 'write_in_docs', 'window_control', 'pointer_drag', 'write_file', 'annotate_copy', 'run_command', 'desktop_snapshot',
  // guide mode, agents and subagents, jobs, skills, connections
  'guide_start', 'guide_wait', 'guide_stop', 'send_agent', 'tell_agent', 'answer_agent', 'stop_agent', 'agent_report', 'start_mission', 'stop_mission', 'mission_status', 'check_health',
  'schedule_job', 'update_job', 'list_jobs', 'use_skill', 'install_skill', 'save_skill', 'forget_skill', 'list_capabilities', 'enable_capability', 'disable_capability',
  'connection_tools', 'use_connection', 'add_connection', 'remove_connection', 'connect_app', 'play_music', 'read_clipboard', 'notify', 'find_contact', 'message_contact', 'read_messages',
  'about_roamies', 'pin_avatar', 'start_focus', 'stop_focus',
];
export const LIVE_TOOLS = new Set(LIVE_PRIORITY); // the tools known by name (documented in docs/gemini-live.md)
export const MAX_DECLARATIONS = 128;
const DESCRIPTION_CAP = 8000; // draw's is ~4,100 characters and has to arrive whole
const SCHEMA_CAP = 16_000; // one declaration's parameters, as JSON: past it, nested descriptions are dropped

/** Whether Live is offered the tool. `allow` may be a Set of names (only those) or a predicate. */
export const liveAllows = (name, allow = null) => (allow instanceof Set ? allow.has(name) : typeof allow === 'function' ? !!allow(name) : !LIVE_EXCLUDED.has(name));

// Gemini's function parameters are an OpenAPI-style subset: upper-case types, no $ref/additionalProperties/default/format…
const KEEP = new Set(['description', 'enum', 'required', 'nullable', 'minimum', 'maximum', 'minItems', 'maxItems', 'minLength', 'maxLength', 'pattern']);
const TYPES = new Set(['string', 'number', 'integer', 'boolean', 'array', 'object']);

/** A JSON schema (as resolveToolSchema gives it) → Gemini's Schema, or null when it has nothing in it. */
export function toGeminiSchema(node, defs = node?.$defs ?? node?.definitions ?? {}, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 8) return { type: 'STRING' };
  if (node.$ref) { const k = String(node.$ref).split('/').pop(); return toGeminiSchema(defs[k], defs, depth + 1); }
  const out = {};
  let type = node.type;
  // anyOf/oneOf: a nullable (T | null) collapses to T; otherwise the first non-null branch stands in (Gemini wants one type).
  const alts = node.anyOf ?? node.oneOf;
  if (!type && Array.isArray(alts)) {
    const real = alts.filter((a) => a && a.type !== 'null');
    if (real.length !== alts.length) out.nullable = true;
    return { ...toGeminiSchema(real[0] ?? {}, defs, depth + 1), ...out };
  }
  if (Array.isArray(type)) { if (type.includes('null')) out.nullable = true; type = type.find((t) => t !== 'null'); }
  if (node.const !== undefined) { out.enum = [String(node.const)]; type ??= 'string'; }
  if (!TYPES.has(type)) type = node.properties ? 'object' : node.items ? 'array' : 'string';
  out.type = type.toUpperCase();
  for (const k of KEEP) if (node[k] !== undefined && out[k] === undefined) out[k] = node[k];
  if (out.enum) out.enum = out.enum.map(String);
  for (const k of ['minItems', 'maxItems', 'minLength', 'maxLength']) if (out[k] !== undefined) out[k] = String(out[k]); // int64 fields are JSON strings
  if (type === 'object') {
    const props = {};
    for (const [k, v] of Object.entries(node.properties ?? {})) props[k] = toGeminiSchema(v, defs, depth + 1);
    out.properties = props;
    if (Array.isArray(out.required)) out.required = out.required.filter((r) => r in props);
    if (!out.required?.length) delete out.required;
  } else delete out.required;
  if (type === 'array') out.items = toGeminiSchema(node.items ?? {}, defs, depth + 1);
  if (type !== 'string') delete out.pattern;
  return out;
}

const stripNested = (n, top = true) => {
  if (!n || typeof n !== 'object') return n;
  const o = {};
  for (const [k, v] of Object.entries(n)) {
    if (k === 'description' && !top) continue;
    o[k] = k === 'properties' ? Object.fromEntries(Object.entries(v).map(([p, x]) => [p, stripNested(x, false)])) : k === 'items' ? stripNested(v, false) : v;
  }
  return o;
};

/** setup.tools for the given Roamies tools (those `allow`ed). Empty when none apply. At most `max` declarations, by LIVE_PRIORITY. */
export function liveDeclarations(tools, { allow = null, resolve = resolveToolSchema, max = MAX_DECLARATIONS } = {}) {
  const rank = (name) => { const i = LIVE_PRIORITY.indexOf(name); return i < 0 ? LIVE_PRIORITY.length : i; };
  const offered = (tools ?? []).map((t, i) => [t, i]).filter(([t]) => liveAllows(t.name, allow));
  offered.sort((a, b) => rank(a[0].name) - rank(b[0].name) || a[1] - b[1]);
  const functionDeclarations = [];
  for (const [t] of offered.slice(0, max)) {
    let schema = null;
    try { schema = toGeminiSchema(resolve(t)); } catch { schema = null; }
    if (schema && JSON.stringify(schema).length > SCHEMA_CAP) schema = stripNested(schema);
    const d = { name: t.name, description: String(t.description ?? '').slice(0, DESCRIPTION_CAP) };
    if (schema?.properties && Object.keys(schema.properties).length) d.parameters = schema; // a tool with no arguments has none
    functionDeclarations.push(d);
  }
  return functionDeclarations.length ? [{ functionDeclarations }] : [];
}

// What the model is told when a tool that acts was stopped: it may already have done its work, so it must not repeat it blindly.
export const EFFECT_TOOLS = new Set(['act_in_app', 'web_page', 'type_in_window', 'run_command', 'write_file', 'window_control', 'pointer_drag', 'quit_app', 'focus_app', 'write_in_docs', 'play_music', 'annotate_copy']);
export const STOPPED_EFFECT = 'Stopped. It may already have typed, clicked or run before the stop: do NOT repeat it blindly. Read the window or take a screenshot first, and only redo what is missing.';
const stoppedText = (name) => (EFFECT_TOOLS.has(name) ? STOPPED_EFFECT : 'Stopped.');
let lane = Promise.resolve();
function inLane(fn, signal) {
  const run = lane.then(() => { if (signal?.aborted) throw new Error('Stopped.'); return fn(); });
  lane = run.then(() => {}, () => {});
  return signal ? Promise.race([run, new Promise((_, no) => signal.addEventListener('abort', () => no(new Error('Stopped.')), { once: true }))]) : run;
}
const secrets = () => ({ secrets: environmentSecrets(process.env) });
const TEXT_CAP = 20_000;

/**
 * Runs one function call from Live through the normal tool objects.
 * Returns { text, isError, images: [{ mimeType, data }] }; never throws (an error is a result the model can read).
 * The arguments are parsed with the tool's own zod schema, as the agent loop does, and the tool gets a ctx with the
 * abort signal and the call id, so its confirmations (`ask`) can be cancelled by the user or the server.
 */
async function runLiveToolOnce(tools, call, { signal, allow = null, takes = null, onLate = null } = {}) {
  const tool = liveAllows(call?.name, allow) ? tools.find((t) => t.name === call.name) : null;
  if (!tool) return { text: `There is no tool called ${call?.name}.`, isError: true, images: [] };
  try {
    const parsed = tool.parameters.parse(call.args ?? {});
    // Task History: sidekick logs this call from its tool_call_start/_end events (args through redactArgs), so it isn't logged here too.
    const ctx = { signal, toolCallId: call.id, onUpdate: () => {} };
    // As in the agent loop, a tool marked sequential (write_file, run_command, act_in_app, draw, add_connection) never
    // overlaps another sequential one, even when the server sends several calls at once.
    // Stopped before it began: it never runs (a tool that started after "Stopped." was said did its work unseen).
    if (signal?.aborted) return { text: 'Stopped.', isError: true, images: [] };
    // Stopped while it runs: "Stopped." goes back now and the tool has the same signal to cancel itself. One that finishes anyway
    // is reported through onLate, so its effect is never silent.
    let stoppedFirst = false;
    const exec = async () => { const r = await tool.execute(parsed, ctx); if (stoppedFirst) { try { onLate?.({ name: call.name, text: redactSensitive(typeof r === 'string' ? r : Array.isArray(r?.content) ? r.content.map((b) => b?.text ?? '').join('\n') : String(r?.content ?? ''), secrets()).slice(0, 2000) }); } catch { /* reporting never throws */ } } return r; };
    const running = tool.executionMode === 'sequential' ? inLane(exec, signal) : exec();
    running.catch(() => {});
    const raw = signal ? await Promise.race([running, new Promise((_, no) => { const stop = () => { stoppedFirst = true; no(new Error('Stopped.')); }; if (signal.aborted) stop(); else signal.addEventListener('abort', stop, { once: true }); })]) : await running;
    const content = typeof raw === 'string' ? raw : raw?.content;
    const blocks = typeof content === 'string' ? [{ type: 'text', text: content }] : Array.isArray(content) ? content : [];
    const images = blocks.filter((b) => b?.type === 'image' && b.data).map((b) => ({ mimeType: b.mediaType || 'image/jpeg', data: b.data }));
    let text = redactSensitive(blocks.filter((b) => b?.type === 'text').map((b) => b.text).join('\n'), secrets()); // keys and card numbers go; phone numbers, prices and the like stay readable
    if (text.length > TEXT_CAP) text = `${text.slice(0, TEXT_CAP)}\n…(${text.length - TEXT_CAP} more characters)`;
    // takes (the live session's counter): a screenshot is numbered and timed, and replaces every earlier one.
    const take = images.length && takes && call.name === 'take_screenshot' ? takes.next() : null;
    if (images.length) text = `${text ? `${text}\n` : ''}${take ? `Screenshot #${take.n} at ${take.time} replaces all earlier screenshots. Answer from this one only. It came in as live video.` : `${images.length === 1 ? 'The picture' : 'The pictures'} just came in as live video: look at what you see now.`}`;
    return { text: text || NO_RESULT, isError: false, images, ...(take ? { tagged: true } : {}) };
  } catch (e) {
    if (signal?.aborted) return { text: stoppedText(call.name), isError: true, images: [] };
    return { text: redactValue(String(e?.issues ? 'Invalid arguments for this tool.' : e?.message ?? e), secrets()), isError: true, images: [] };
  }
}

// A step that had begun when he stopped the answer, and ended by itself: what he is told, or null when nothing changed (it only looked, it failed, he said no). The result is
// written for the model, with instructions in it ("say only this outcome", "use focus_app…"): he used to get all of that, and the tool's name.
const NO_CHANGE = /\bNOT SENT\b|did not say yes|said no\b|\bnothing (?:was|is|has)\b|did not change anything|wrote nothing|did(?: not|n['’]t) (?:work|send|open|finish|answer|do)|could(?: not|n['’]t)|cannot|can['’]t|\bblocked\b|\bnot connected\b|\bno such\b|^error/i;
export function lateLine({ name, text }) {
  const all = String(text ?? ''); if (!all.trim() || NO_CHANGE.test(all) || !(EFFECT_TOOLS.has(name) || /^(?:open|message_contact|notify|remember_|update_|forget_|snooze_|create_|add_|set_|use_connection|send_)/.test(String(name)))) return null;
  if (name === 'run_command') return 'You stopped me, but the command had already run.';
  const t = all.replace(/^Outcome: [A-Z ]+\. ?/, '').replace(/\([^()]*\)/g, '').replace(/\s+/g, ' ').replace(/ (?=[.;!?])/g, '').trim(), first = /^.{3,}?[.!?;](?=\s|$)/.exec(t)?.[0].replace(/;$/, '.') ?? t;
  return first ? `You stopped me, but this was already done: ${first.length > 160 ? `${first.slice(0, 159)}…` : first}` : null;
}

// The same effect call (same tool, same arguments) arriving again within a moment in one take is the model repeating itself,
// not a second wish: the first call's result (or its pending promise) is returned and nothing runs twice.
export const DEDUPE_TOOLS = new Set([...EFFECT_TOOLS, 'open', 'notify', 'draw', 'connect_app', 'switch_workspace']);
export const DEDUPE_MS = 3000;
const recent = new Map(); // key → { at, promise }
export function runLiveTool(tools, call, opts = {}) {
  const name = call?.name;
  if (!DEDUPE_TOOLS.has(name)) return runLiveToolOnce(tools, call, opts);
  const now = Date.now(), win = opts.dedupeMs ?? DEDUPE_MS;
  for (const [k, v] of recent) if (now - v.at > win * 4) recent.delete(k);
  let args; try { args = JSON.stringify(call.args ?? {}); } catch { return runLiveToolOnce(tools, call, opts); }
  const key = `${opts.takes ? 'take' : ''}|${name}|${args}`;
  const hit = recent.get(key);
  // Only while the first is still running (or the very same call id arrives again): once its result is back, an identical call is a new request ("click it twice"), and it runs.
  if (hit && now - hit.at <= win && (!hit.settled || (call.id != null && hit.id === call.id))) return hit.promise.then((r) => ({ ...r, text: r.isError ? r.text : `${r.text}\n(This identical call was already made a moment ago; the result above is from that one. It was not run twice.)` }));
  const promise = runLiveToolOnce(tools, call, opts);
  const entry = { at: now, promise, id: call.id ?? null, settled: false };
  recent.set(key, entry);
  promise.then((r) => { entry.settled = true; if (r.isError) recent.delete(key); else entry.at = Date.now(); }, () => recent.delete(key));
  return promise;
}
