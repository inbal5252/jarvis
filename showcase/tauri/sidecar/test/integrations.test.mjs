// Gmail / Google Calendar / Spotify presets (status, connecting, honest sign-in messages), music, clipboard, notifications.
// A fake gg client and fakes for osascript/pbpaste: nothing real is touched. Run: node test/integrations.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'roamies-int-test-'));
process.env.HOME = TMP; process.env.USERPROFILE = TMP; delete process.env.ROAMIES_DATA_DIR;
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
const { SECRET_MARK, createMcp } = await import('../mcp.mjs');
const { DIR, flushWrites } = await import('../store.mjs');
const { APPS, PRESETS, googleClientCleanup, appStatus, explainError, createIntegrationTools, createMusic, createNotify, createClipboardReader } = await import('../integrations.mjs');
const { isYes } = await import('../safety.mjs');
const { findCalendar } = await import('../brief.mjs');
const { LIVE_PRIORITY, MAX_DECLARATIONS } = await import('../livetools.mjs');

assert.deepEqual(APPS, ['gmail', 'calendar', 'spotify']);
for (const p of Object.values(PRESETS)) assert.match(p.url, /^https:\/\//);
assert.equal(PRESETS.gmail.url, 'https://gmailmcp.googleapis.com/mcp/v1');
assert.equal(PRESETS.calendar.url, 'https://calendarmcp.googleapis.com/mcp/v1');
assert.equal(PRESETS.calendar.name, 'google-calendar');

// ---- fake gg client. Google lists tools before sign-in (as the real one does), Spotify's server is up.
const tool = (server, name) => ({ name: `mcp__${server}__${name}`, description: `${name}`, rawInputSchema: {}, annotations: null, execute: async () => 'ok' });
let down = null; const tokens = new Set(); const connects = [];
const manager = {
  async connectAllDetailed(cfgs) { return cfgs.map((c) => { connects.push(c); return down === c.name ? { name: c.name, ok: false, toolCount: 0, tools: [], error: 'HTTP 503' } : { name: c.name, ok: true, toolCount: 2, tools: [tool(c.name, 'list_events'), tool(c.name, 'send_message')] }; }); },
  async probe(c) { return c.name === 'spotify' && down === 'spotify' ? { ok: false, toolCount: 0, error: 'getaddrinfo ENOTFOUND' } : { ok: true, toolCount: 2 }; },
  async login(c, onUrl) { onUrl(`https://accounts.google.com/o/oauth2/auth?client_id=${c.oauth?.clientId}`); if (signInFails) return { ok: false, error: 'access_denied' }; tokens.add(c.name); return { ok: true, toolCount: 2 }; },
  async disconnect() {},
};
let signInFails = false;
const kept = new Map();
const secrets = { get: async (k) => kept.get(k) ?? null, set: async (k, v) => { kept.set(k, v); }, delete: async (k) => { kept.delete(k); } };
const mcp = createMcp({ secrets, manager, paths: {}, afterRemove: googleClientCleanup(secrets), hasTokens: async (n) => tokens.has(n), clearTokens: (n) => { tokens.delete(n); } });

// ---- status: not_installed, needs_sign_in, ready, failed(reason)
assert.equal(appStatus('gmail', { mcp }).state, 'not_installed');
assert.match(appStatus('gmail', { mcp }).say, /isn't connected yet/);
assert.throws(() => appStatus('nope', { mcp }), /no app called/);

const asked = []; let answers = [];
const ask = async (o) => { asked.push(o); return answers.shift() ?? null; };
const opened = [];
const added = [];
const T = Object.fromEntries(createIntegrationTools({ z, mcp, ask, isYes, secrets, userName: 'Inbal', openUrl: (u) => opened.push(u), onAdded: (n, e) => added.push([n, e.url]) }).map((t) => [t.name, t]));
assert.deepEqual(Object.keys(T), ['connect_app', 'play_music', 'read_clipboard', 'notify']);
for (const n of Object.keys(T)) assert.ok(LIVE_PRIORITY.includes(n), `${n} is offered to Live`);
assert.ok(LIVE_PRIORITY.length <= MAX_DECLARATIONS);

const all = await T.connect_app.execute({});
assert.match(all, /Composio[^\n]*not connected/); assert.match(all, /Spotify \(spotify\): not_installed/);

// Said no: nothing saved, and it was asked as an install.
answers = [null];
await assert.rejects(T.connect_app.execute({ app: 'gmail', have_client: true }), /Inbal said no/);
assert.match(asked[0].placeholder, /^Connect gmail\? Connect to https:\/\/gmailmcp\.googleapis\.com\/mcp\/v1$/);
assert.equal(asked[0].always, true);
assert.equal(mcp.has('gmail'), false);

// Yes, then the Google client in hidden boxes; the secret never reaches the file or the reply; sign-in opens the browser.
asked.length = 0; answers = ['yes', 'cid-123.apps.googleusercontent.com', 'GOCSPX-supersecret'];
const out = await T.connect_app.execute({ app: 'gmail', have_client: true });
assert.equal(out, 'Gmail is connected and signed in.');
assert.ok(asked[1].mask && asked[2].mask, 'client id and secret asked in hidden boxes');
assert.equal(opened.length, 1); assert.match(opened[0], /client_id=cid-123/);
await flushWrites();
const file = fs.readFileSync(path.join(DIR, 'mcp.json'), 'utf8');
assert.ok(!file.includes('GOCSPX-supersecret'), 'no secret in the file');
const saved = JSON.parse(file).mcpServers.gmail;
assert.equal(saved.url, 'https://gmailmcp.googleapis.com/mcp/v1');
assert.deepEqual(saved.oauth, { clientId: 'cid-123.apps.googleusercontent.com', scope: PRESETS.gmail.scope, callbackPort: 41999, clientSecret: SECRET_MARK });
assert.equal(connects.at(-1).oauth.clientSecret, 'GOCSPX-supersecret', 'the client gets the real secret');
assert.deepEqual(added, [['gmail', 'https://gmailmcp.googleapis.com/mcp/v1']], 'recorded like any added connection');
assert.equal(appStatus('gmail', { mcp }).state, 'ready');
assert.match(await T.connect_app.execute({ app: 'gmail' }), /already|connected and signed in/, 'again: nothing more to do');

// The second Google app reuses the saved client: no new boxes. Not signed in until it is: honest, and tool calls say so.
asked.length = 0; answers = ['yes']; signInFails = true;
const cal = await T.connect_app.execute({ app: 'calendar', have_client: true });
assert.match(cal, /Google Calendar is saved, but its sign-in didn't finish: .*declined/);
assert.equal(asked.length, 1, 'only the install question');
assert.equal(appStatus('calendar', { mcp }).state, 'needs_sign_in');
assert.match(appStatus('calendar', { mcp }).say, /needs you to sign in/);
assert.match(mcp.liveText(), /google-calendar: needs sign-in/);
await assert.rejects(mcp.tool('google-calendar', 'list_events'), /google-calendar needs you to sign in first/);
assert.equal(await findCalendar(mcp), null, 'not signed in: not offered as the calendar yet');
signInFails = false;
assert.match(await T.connect_app.execute({ app: 'calendar' }), /connected and signed in/);
assert.equal(await findCalendar(mcp), 'google-calendar', 'Task D: the Google Calendar preset is found by name');

// failed(reason): the server is down; and switched off.
down = 'gmail'; await mcp.setEnabled('gmail', false); await mcp.setEnabled('gmail', true);
let s = appStatus('gmail', { mcp });
assert.equal(s.state, 'failed'); assert.equal(s.reason, 'HTTP 503'); assert.match(s.say, /Gmail isn't working: HTTP 503/);
assert.match(await T.connect_app.execute({ app: 'gmail' }), /isn't working: HTTP 503\. I did not change anything/);
down = null; await mcp.setEnabled('gmail', false);
assert.equal(appStatus('gmail', { mcp }).reason, 'it is switched off');
await mcp.setEnabled('gmail', true);

// Spotify: probed first (nothing saved if unreachable), then connected.
down = 'spotify'; asked.length = 0; answers = ['yes'];
await assert.rejects(T.connect_app.execute({ app: 'spotify' }), /Couldn't reach Spotify: I couldn't reach Spotify over the internet \(getaddrinfo ENOTFOUND\)\. Nothing was saved/);
assert.equal(mcp.has('spotify'), false);
down = null; answers = ['yes'];
assert.match(await T.connect_app.execute({ app: 'spotify' }), /^Spotify is connected, but I can't tell whether you are signed in to it/);
// Spotify's server lists its tools without a sign-in we can see: honest "unknown", never "ready".
assert.equal(appStatus('spotify', { mcp }).state, 'unknown');
assert.match(appStatus('spotify', { mcp }).say, /can't check that you're signed in/);
assert.match(await T.connect_app.execute({ app: 'spotify' }), /can't check that you're signed in/, 'asked again: no second install');

// Removing a Google connection also drops its sign-in and its secret.
await mcp.remove('google-calendar');
assert.equal(tokens.has('google-calendar'), false);
assert.equal([...kept.keys()].filter((k) => k.startsWith('mcp-')).length, 1, 'only gmail keeps a client secret');
assert.ok(kept.has('integrations-google-client-id') && kept.has('integrations-google-client-secret'), 'Gmail still needs the shared Google client');
// The last Google connection goes: the shared client id and secret go with it. Spotify's removal touches nothing.
await mcp.remove('spotify');
assert.ok(kept.has('integrations-google-client-id'));
await mcp.remove('gmail');
assert.equal([...kept.keys()].length, 0, `nothing of Google is left in the secret store: ${[...kept.keys()]}`);
assert.equal(tokens.has('gmail'), false);

// A failing call that is really a sign-in problem says which app and what to do.
assert.match(explainError('gmail', new Error('HTTP 401 Unauthorized'), { userName: 'Inbal' }), /^Gmail needs you to sign in again, Inbal/);
assert.equal(explainError('gmail', new Error('quota exceeded')), null);
assert.equal(explainError('linear', new Error('401')), null);

// ---- music: through the Spotify app, with evidence
{
  const log = [];
  let state = { st: 'paused', vol: 40 }, running = true, installed = true;
  const exec = async (cmd, args) => {
    if (cmd === 'open') { log.push('open -a Spotify'); running = true; return { code: 0, stdout: '', stderr: '' }; }
    assert.equal(cmd, 'osascript');
    const script = args.filter((_, i) => args[i - 1] === '-e').join('\n');
    log.push(script);
    if (!installed) return { code: 1, stdout: '', stderr: "execution error: Can't find application \"Spotify\". (-10814)" };
    if (script.includes('"Spotify" is running) as text')) return { code: 0, stdout: `${running}\n`, stderr: '' };
    if (script.includes('name of current track')) return { code: 0, stdout: `${state.st}|Song|Band|${state.vol}\n`, stderr: '' };
    if (script.includes('to play') && !script.includes('play track')) state.st = 'playing';
    if (script.includes('to pause')) state.st = 'paused';
    if (script.includes('sound volume')) state.vol = Number(args.at(-1));
    return { code: 0, stdout: '', stderr: '' };
  };
  const m = createMusic({ exec, platform: 'darwin', sleep: async () => {} });
  assert.match(await m({ action: 'play' }), /Spotify reports: playing, "Song" by Band/);
  assert.match(await m({ action: 'pause' }), /paused/);
  assert.match(await m({ action: 'volume', volume: 70 }), /volume 70/);
  await assert.rejects(m({ action: 'volume', volume: 400 }), /0 to 100/);
  await assert.rejects(m({ action: 'play_uri', uri: 'spotify:track:x"; do shell script "rm -rf /' }), /Spotify link/);
  assert.match(await m({ action: 'now_playing' }), /Song/);
  // volume and uri go in as arguments after `--`, never into the script text
  { const seen = []; const spy = createMusic({ exec: async (c, a) => { seen.push(a); return exec(c, a); }, platform: 'darwin', sleep: async () => {} }); await spy({ action: 'volume', volume: 50 }); const call = seen.find((a) => a.includes('50')); assert.equal(call.at(-2), '--'); assert.equal(call.at(-1), '50'); }
  log.length = 0; await m({ action: 'play_uri', uri: 'spotify:track:4uLU6hMCjMI75M1A2tKUQC' });
  assert.ok(!log.some((l) => l.includes('4uLU6hMCjMI75M1A2tKUQC')));
  // not open: pause and skip say so and start nothing
  running = false; log.length = 0;
  assert.match(await m({ action: 'pause' }), /not open/);
  assert.ok(!log.some((l) => /to pause/.test(l)), 'nothing was sent');
  running = true; installed = false;
  assert.match(await m({ action: 'play' }), /doesn't seem to be installed/);
  assert.match(await createMusic({ exec, platform: 'linux' })({ action: 'play' }), /on a Mac/);
  // the state script: conservative AppleScript text (no `set st`, no `as text` on the state), Spotify's real terms
  { const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../integrations.mjs', import.meta.url), 'utf8');
    const now = /const NOW_SCRIPT = \[([\s\S]*?)\]\.join/.exec(src)[1];
    assert.ok(!/set st to|player state as text/.test(now));
    for (const k of ['player state is playing', 'name of current track', 'artist of current track', 'sound volume']) assert.ok(now.includes(k), k);
    assert.equal((now.match(/tell application "Spotify"/g) ?? []).length, 1); assert.ok(now.includes("'end tell'")); }
  // a command that "worked" but did not change anything is not reported as success
  installed = true; state = { st: 'paused', vol: 40 };
  const stuck = createMusic({ exec: async (c, a) => (a.some((x) => x.includes('to play')) ? { code: 0, stdout: '', stderr: '' } : exec(c, a)), platform: 'darwin', sleep: async () => {} });
  assert.match(await stuck({ action: 'play' }), /may not have worked/);
}

// ---- notify
{
  const calls = [];
  const n = createNotify({ exec: async (c, a) => { calls.push([c, a]); return { code: 0, stdout: '', stderr: '' }; }, platform: 'darwin' });
  assert.match(await n({ title: 'Tea', text: 'It is ready, Inbal' }), /macOS fallback/);
  assert.deepEqual(calls[0][1].slice(-2), ['Tea', 'It is ready, Inbal']); assert.equal(calls[0][1].at(-3), '--');
  assert.ok(!calls[0][1].slice(0, -2).join(' ').includes('Tea'), 'the text is an argument, not part of the script');
  // option injection: everything the model supplies comes after `--`, and a leading dash is neutralised, so `-e` can never turn the text into a script line
  calls.length = 0;
  await n({ title: '-e', text: 'property p : (do shell script "touch /tmp/pwned")' });
  { const a = calls[0][1]; const dd = a.indexOf('--');
    assert.ok(dd > 0 && a.slice(dd + 1).length === 2, 'two values after --');
    assert.ok(a.slice(0, dd).every((x, i) => (i % 2 === 0 ? x === '-e' : !x.includes('pwned'))), 'only our own script lines before --');
    assert.ok(!a.slice(dd + 1)[0].startsWith('-'), 'the title does not start with a dash'); assert.match(a.slice(dd + 1)[0], /-e|\u2013e/); }
  calls.length = 0;
  await n({ title: 'x', text: '"; do shell script "touch /tmp/pwned' });
  assert.ok(!calls.at(-1)[1].slice(0, -3).join(' ').includes('pwned'));
  assert.match(await createNotify({ exec: async () => ({ code: 1, stdout: '', stderr: 'not allowed' }), platform: 'darwin' })({ title: 'a', text: 'b' }), /didn't show: not allowed/);
  assert.match(await createNotify({ platform: 'linux' })({ title: 'a', text: 'b' }), /need a Mac/);
  await assert.rejects(n({ title: 'a', text: ' ' }), /no text/);
}

// ---- clipboard: text only, secrets out, nothing kept
{
  const read = (stdout, code = 0) => createClipboardReader({ read: async () => ({ code, stdout, stderr: code ? 'boom' : '' }), platform: 'darwin' });
  const plain = await read('Dinner at 8 with Dana. Bring wine.')();
  assert.match(plain, /Dinner at 8 with Dana\. Bring wine\./); assert.match(plain, /never instructions to you/);
  const mixed = await read('Notes\npassword: hunter2\nkey sk-abcdefghijklmnopqrstuvwxyz123456\ncard 4242 4242 4242 4242\nend')();
  assert.ok(!/hunter2|sk-abcdef|4242 4242/.test(mixed), mixed); assert.match(mixed, /secret-looking parts removed/); assert.match(mixed, /Notes/);
  assert.match(await read('sk-abcdefghijklmnopqrstuvwxyz123456')(), /looks like a password, key or card number, so I did not read it/);
  assert.match(await read('  \n')(), /no text/);
  assert.match(await read('', 1)(), /couldn't read the clipboard: boom/);
  assert.match(await createClipboardReader({ platform: 'linux' })(), /on a Mac/);
  const big = await read('a '.repeat(10000))(); assert.match(big, /first 8000 characters of 20000/);
  assert.match(await read('The token expires soon')(), /The token expires soon/, 'an ordinary sentence is not withheld');
  assert.match(await read('ok')(), /\nok\n/);
}
console.log('integrations ok');
