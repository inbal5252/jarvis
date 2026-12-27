// The live status line for the top pill: what Jarvis is doing right now, in a few plain words, worked out from the
// tool being called (no model call). Table-driven: the labels in activity.mjs describe() first, then the ones below
// for the tools describe() does not cover, then "Working". Only ever names an app, a site or a connection: never the
// text typed, a path, a command, a query or what a message says (test/statusline.test.mjs checks that).
import { describe } from './activity.mjs';

const clip = (s, n) => { s = String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const host = (u) => { try { return new URL(String(u)).hostname.replace(/^www\./, ''); } catch { return 'a page'; } };
// An app name as a person says it: a short one, never a window id or "screen".
const app = (t) => { t = clip(t, 24); return !t || /^(screen|front|window:.*|browser)$/i.test(t) ? '' : t; };
const title = (s) => clip(s, 24).replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
const READ = /^(list|get|read|search|fetch|find|query|check|show|lookup|look_up|describe|count)/i;
const CHANGE = /^(send|create|post|write|reply|draft|update|delete|remove|trash|archive|move|insert|add|set|modify|patch|forward|label)/i;

// act_in_app takes a list of steps in one call; the line names the kind of the first one that does something.
const STEP = { search: 'Searching', fill: 'Typing', type: 'Typing', paste: 'Typing', choose: 'Choosing', click_text: 'Clicking', click: 'Clicking', click_at: 'Clicking', hover: 'Pointing',
  key: 'Pressing keys', tab: 'Switching tabs', open_tab: 'Opening a tab', skip_ad: 'Skipping the ad', close_tab: 'Closing a tab', move_tab: 'Moving a tab', scroll: 'Scrolling', set: 'Setting a value', read_window: 'Reading', take_screenshot: 'Looking', screenshot: 'Looking', workspace: 'Switching workspace' };
const stepVerb = (steps) => { for (const s of Array.isArray(steps) ? steps : []) { const v = STEP[String(s?.do ?? '')]; if (v) return v; } return null; };

const MUSIC = { play: 'Playing music', pause: 'Pausing the music', next: 'Skipping to the next track', previous: 'Going back a track', volume: 'Changing the volume', now_playing: 'Checking what is playing', play_uri: 'Playing a track' };
const WINDOW = (a) => {
  const who = app(a.app ?? a.window);
  switch (String(a.action ?? '')) {
    case 'list': return 'Checking your windows';
    case 'focus': case 'bring_to_top': case 'focus_direction': return who ? `Switching to ${who}` : 'Switching windows';
    case 'close': return who ? `Closing ${who}` : 'Closing a window';
    case 'open': return who ? `Opening ${who}` : 'Opening an app';
    case 'workspace': case 'move': case 'move_to_special': case 'special': return 'Switching workspace';
    case 'click': case 'drag': case 'scroll': return who ? `Working in ${who}` : 'Working in an app';
    default: return 'Arranging your windows';
  }
};

// name → (args) => label. Only tools describe() says nothing about, or says differently, are here.
const TABLE = {
  act_in_app: (a) => { const w = app(a.target), v = stepVerb(a.steps); return v ? `${v} in ${w || 'an app'}` : w ? `Working in ${w}` : 'Working in an app'; },
  type_in_window: (a) => { const w = app(a.app); return w ? `Typing in ${w}` : 'Typing in an app'; },
  window_control: WINDOW,
  write_in_docs: () => 'Writing in Google Docs',
  desktop_snapshot: () => 'Checking your desktop',
  screen_memory_search: () => 'Looking back at your screen',
  second_brain_search: () => 'Searching your things',
  screen_memory: () => 'Setting screen memory',
  taught_task: () => 'Doing a taught task',
  pointer_drag: () => 'Dragging with the mouse',
  annotate_copy: () => 'Marking up a copy',
  web_page: () => 'Working on a website',
  web_fetch: (a) => `Reading ${host(a.url)}`,
  web_search: () => 'Searching the web',
  open: (a) => { const t = String(a.target ?? ''); if (/^https?:\/\//i.test(t)) return `Opening ${host(t)}`; if (/[\\/]/.test(t) || /\.\w{1,5}$/.test(t)) return 'Opening a file'; const w = app(t); return w ? `Opening ${w}` : 'Opening something'; },
  read_file: () => 'Reading a file',
  write_file: () => 'Saving a file',
  list_files: () => 'Looking in a folder',
  schedule_job: () => 'Scheduling a job',
  use_skill: () => 'Following a skill',
  save_skill: () => 'Learning a skill',
  forget_skill: () => 'Forgetting a skill',
  start_mission: () => 'Starting a mission',
  stop_mission: () => 'Stopping the mission',
  mission_status: () => 'Checking the mission',
  send_agent: () => 'Handing off to a helper',
  tell_agent: () => 'Briefing a helper',
  answer_agent: () => 'Answering a helper',
  stop_agent: () => 'Stopping a helper',
  agent_report: () => 'Checking on a helper',
  schedule_task: () => 'Scheduling a task',
  list_scheduled: () => 'Checking your schedule',
  list_jobs: () => 'Checking your schedule',
  cancel_scheduled: () => 'Cancelling a scheduled task',
  list_commitments: () => 'Checking your reminders',
  show_list: () => 'Opening your list',
  search_memory: () => 'Checking my notes',
  search_conversations: () => 'Looking back through our chats',
  index_folder: () => 'Reading a folder into memory',
  get_context: () => 'Checking what you are doing',
  plan_steps: () => 'Planning the steps',
  check_health: () => 'Checking my own health',
  guide_start: () => 'Starting a guide',
  guide_wait: () => 'Waiting for your next step',
  guide_stop: () => 'Ending the guide',
  install_skill: () => 'Installing a skill',
  list_capabilities: () => 'Checking what I can do',
  enable_capability: () => 'Switching a feature on',
  disable_capability: () => 'Switching a feature off',
  switch_workspace: () => 'Switching workspace',
  list_workspaces: () => 'Checking your workspaces',
  about_roamies: () => 'Looking something up about myself',
  pin_avatar: () => 'Moving myself',
  load_tools: () => 'Getting a tool ready',
  connect_app: (a) => (a.app && !a.status_only ? `Connecting your ${title(a.app)}` : 'Checking your connections'),
  play_music: (a) => MUSIC[String(a.action ?? '')] ?? 'Controlling Spotify',
  read_clipboard: () => 'Reading your clipboard',
  find_contact: () => 'Looking in your Contacts',
  read_messages: () => 'Reading your messages',
  message_contact: (a) => (String(a.channel) === 'whatsapp' ? 'Sending a WhatsApp message' : 'Sending a message'),
  notify: () => 'Sending you a notification',
  use_connection: (a) => {
    const who = title(a.server), tool = String(a.tool ?? '');
    if (!who) return 'Using one of your apps';
    return READ.test(tool) ? `Reading your ${who}` : CHANGE.test(tool) ? `Updating your ${who}` : `Using your ${who}`;
  },
};

/** The line for a tool call, e.g. statusFor('use_connection', { server: 'gmail', tool: 'search_threads' }) = "Reading your Gmail". Never empty. */
export function statusFor(name, args = {}) {
  const a = args && typeof args === 'object' ? args : {};
  const n = String(name ?? '');
  try {
    const own = Object.hasOwn(TABLE, n) ? TABLE[n](a) : null;
    if (own) return clip(own, 60);
    const d = describe(n, a)?.[0];
    if (d) return clip(d, 60);
  } catch { /* a bad argument never costs the line */ }
  return 'Working';
}

/** The pill's vocabulary (notch.js shows these): Idle, Listening, Thinking, Working (with a label), Paused, Error, Done. */
export const STATES = ['Idle', 'Listening', 'Thinking', 'Working', 'Paused', 'Error', 'Done'];
export const GENERIC = 'Working';
