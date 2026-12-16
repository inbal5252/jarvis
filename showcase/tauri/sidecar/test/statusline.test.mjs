// The live status line (statusline.mjs): a label for every tool, from the tool name and its arguments, with no model
// call and no user text in it. Run: npm test
import assert from 'node:assert/strict';
import { statusFor } from '../statusline.mjs';
import { LIVE_PRIORITY } from '../livetools.mjs';

const is = (name, args, want) => assert.equal(statusFor(name, args), want, `${name} ${JSON.stringify(args)}`);
is('web_search', { query: 'secret plans' }, 'Searching the web');
is('web_fetch', { url: 'https://www.example.com/a/b?token=1' }, 'Reading example.com');
is('web_fetch', { url: 'nonsense' }, 'Reading a page');
is('take_screenshot', {}, 'Looking at your screen');
is('take_screenshot', { target: 'Notes' }, 'Looking at Notes');
is('read_window', { target: 'Safari' }, 'Reading Safari');
is('use_connection', { server: 'gmail', tool: 'search_threads' }, 'Reading your Gmail');
is('use_connection', { server: 'google-calendar', tool: 'list_events' }, 'Reading your Google Calendar');
is('use_connection', { server: 'gmail', tool: 'send_message' }, 'Updating your Gmail');
is('use_connection', {}, 'Using one of your apps');
is('connect_app', { app: 'gmail' }, 'Connecting your Gmail');
is('connect_app', {}, 'Checking your connections');
is('play_music', { action: 'pause' }, 'Pausing the music');
is('play_music', { action: 'play_uri', uri: 'spotify:track:x' }, 'Playing a track');
is('read_clipboard', {}, 'Reading your clipboard');
is('notify', { title: 'Hi', text: 'private text' }, 'Sending you a notification');
is('type_in_window', { app: 'Google Docs', field: 'Title', text: 'my private essay' }, 'Typing in Google Docs');
is('act_in_app', { target: 'Google Docs', steps: [{ do: 'paste', text: 'a long essay' }] }, 'Typing in Google Docs');
is('act_in_app', { target: 'Dictionary', steps: [{ do: 'search', text: 'human' }] }, 'Searching in Dictionary');
is('act_in_app', { target: 'Notes', steps: [{ do: 'click_text', text: 'New' }, { do: 'type', text: 'x' }] }, 'Clicking in Notes');
is('act_in_app', { target: 'Notes', steps: [{ do: 'wait' }, { do: 'key', key: 'cmd+s' }] }, 'Pressing keys in Notes');
is('act_in_app', { steps: [{ do: 'read_window' }] }, 'Reading in an app');
is('act_in_app', { target: 'Notes' }, 'Working in Notes');
is('window_control', { action: 'close', app: 'System Settings' }, 'Closing System Settings');
is('window_control', { action: 'list' }, 'Checking your windows');
is('quit_app', { app: 'System Settings' }, 'Quitting System Settings');
is('focus_app', { app: 'Spotify' }, 'Switching to Spotify');
is('open', { target: 'Spotify' }, 'Opening Spotify');
is('open', { target: '/Users/me/Documents/salary-2026.pdf' }, 'Opening a file');
is('open', { target: 'salary-2026.pdf' }, 'Opening a file');
is('open', { target: 'https://docs.google.com/document/d/abc' }, 'Opening docs.google.com');
is('start_mission', { objective: 'write an essay' }, 'Starting a mission');
is('send_agent', { title: 'Secret thing', brief: 'x' }, 'Handing off to a helper');
is('run_command', { command: 'rm -rf ~/secret' }, 'Running a command');
is('write_file', { path: '/Users/me/Desktop/hi.txt', content: 'x' }, 'Saving a file');
is('read_file', { path: '/Users/me/salary-2026.pdf' }, 'Reading a file');
is('list_files', { dir: '/Users/me/Taxes' }, 'Looking in a folder');
is('schedule_job', { title: 'Email my landlord about the deposit' }, 'Scheduling a job');
is('use_skill', { name: 'my-secret-skill' }, 'Following a skill');
is('save_skill', { name: 'my-secret-skill' }, 'Learning a skill');
// names that exist on every object are not tools
for (const n of ['constructor', 'toString', 'hasOwnProperty', '__proto__', 'valueOf']) is(n, {}, 'Working');
is('search_memory', { query: 'my bank' }, 'Checking my notes');
is('no_such_tool', {}, 'Working');
is(undefined, undefined, 'Working');
is('act_in_app', null, 'Working in an app');

// Every tool Live offers (and the chat's) has a label of its own or falls back to "Working"; never empty, never long.
const NAMES = [...new Set([...LIVE_PRIORITY, 'start_mission', 'stop_mission', 'mission_status', 'schedule_task', 'list_scheduled', 'cancel_scheduled', 'get_context', 'load_tools', 'spotify', 'gmail'])];
const own = [];
for (const n of NAMES) {
  const s = statusFor(n, {});
  assert.ok(typeof s === 'string' && s.length > 2 && s.length <= 60, `${n}: ${s}`);
  assert.ok(!/undefined|null|\[object/.test(s), `${n}: ${s}`);
  if (s !== 'Working') own.push(n);
}
const generic = NAMES.filter((n) => !own.includes(n));
assert.deepEqual(generic.filter((n) => !['spotify', 'gmail'].includes(n)), [], 'every real tool has a label of its own: ' + generic.join(','));

// What was typed, searched, run or written never shows.
const SECRET = 'hunter2-SECRET';
for (const [n, a] of [['type_in_window', { app: 'Notes', field: SECRET, text: SECRET }], ['act_in_app', { target: 'Notes', steps: [{ do: 'type', text: SECRET }, { do: 'fill', field: SECRET, text: SECRET }] }], ['run_command', { command: SECRET }], ['web_search', { query: SECRET }],
  ['write_file', { path: `/x/${SECRET}/y.txt`, content: SECRET }], ['read_file', { path: `/x/${SECRET}.pdf` }], ['open', { target: `${SECRET}.pdf` }], ['schedule_job', { title: SECRET }], ['use_skill', { name: SECRET }], ['save_skill', { name: SECRET }], ['notify', { title: SECRET, text: SECRET }], ['start_mission', { objective: SECRET }], ['send_agent', { title: SECRET, brief: SECRET }], ['search_memory', { query: SECRET }], ['remember_fact', { fact: SECRET }],
  ['ask_instinct', { text: SECRET }], ['schedule_task', { instruction: SECRET }], ['play_music', { action: 'play_uri', uri: SECRET }], ['use_connection', { server: 'gmail', tool: 'send_message', args: { body: SECRET } }]]) {
  assert.ok(!statusFor(n, a).includes(SECRET), `${n} leaks`);
}
// An app name with control characters or a huge one is cleaned and cut.
assert.ok(statusFor('type_in_window', { app: 'A\u0000B\n'.repeat(40) }).length <= 60);
console.log('statusline tests: passed');
