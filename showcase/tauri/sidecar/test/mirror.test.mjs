import assert from 'node:assert/strict';
import { APP, CANT, createMirror, mirrorState, riskyTap } from '../mirror.mjs';
import { createPhoneHand, parsePhoneJob } from '../phonehand.mjs';

// ---- routing
for (const s of ['on my phone, open Instagram', 'open Instagram on my iPhone and like the first post', 'On my iPhone send a message to Guy saying hi', 'Jarvis, can you check Instagram on my phone please', 'on my iPhone, reply to Guy'])
  assert.ok(parsePhoneJob(s), s);
for (const s of ['open Instagram', 'how do I open Instagram on my iPhone', 'remind me to check on my phone', 'open my phone bill', 'find my phone', 'search using my phone number', 'what is the battery on my phone'])
  assert.equal(parsePhoneJob(s), null, s);

// ---- what the window says
for (const [lines, state] of [[['iPhone in Use', 'Lock your iPhone to resume'], 'in_use'], [['Lock your iPhone', 'to connect'], 'not_locked'], [['Unable to Connect to iPhone', 'Try Again'], 'not_found'],
  [['Welcome to iPhone Mirroring', 'Continue'], 'setup'], [['iPhone Mirroring is Locked', 'Enter your Mac password'], 'mac_unlock'], [['Connecting…'], 'connecting'], [['Enter Passcode'], 'secret'], [['Password'], 'secret'], [['Instagram', 'Messages'], 'ready'],
  [[...Array(14).fill('post'), 'lock your iphone'], 'ready'], [[...Array(14).fill('row'), 'Enter the verification code'], 'secret']]) assert.equal(mirrorState(lines), state, lines.join('/'));

// ---- safety rules
for (const effect of ['send', 'post', 'buy', 'delete', 'call', 'change']) assert.ok(riskyTap({ effect }), effect);
assert.ok(riskyTap({ effect: 'navigate', what: 'the Send button' })); assert.ok(riskyTap({ effect: 'other', what: 'blue arrow', under: 'Buy Now' })); assert.ok(!riskyTap({ effect: 'navigate', what: 'Posts tab', under: 'Posts' }));

function rig({ screen = () => ['Instagram', 'Home'], locked = false, yes = true, window = true, agent, limits } = {}) {
  const acts = [], asked = [], logs = []; let lamp = null;
  const hands = async (cmd, a, b) => {
    if (cmd === 'windows') return { windows: window ? [{ id: 7, app: APP, bounds: [100, 100, 400, 800] }] : [] };
    if (cmd === 'ocr-find') return { matches: screen().map((text, i) => ({ text, bounds: [200, 200 + i * 40, 10, 10] })) };
    if (cmd === 'capture') return { pixels: [200, 400], area: [100, 100, 400, 800] };
    if (cmd === 'act') { acts.push(JSON.parse(a)); return { ok: true }; }
  };
  const m = createMirror({ hands, openApp: async () => true, macLocked: async () => locked, agent: agent ?? (async () => 'Done.'), ask: async (q) => { asked.push(q); return yes; },
    picture: async () => ({ type: 'image' }), tmp: () => '/tmp/x', light: (s) => { lamp = s; }, log: (k, d) => logs.push([k, d]), sleep: async () => {}, limits: { window: 0, settle: 0, ...limits } });
  return { m, acts, asked, logs, stop: () => lamp?.() };
}
const tool = (tools, n) => tools.find((t) => t.name === n);
const job = (steps) => async ({ tools }) => { await tool(tools, 'iphone_look').execute({}); await steps(tools); return 'Done.'; };

// ---- can't cases
for (const [o, why] of [[{ locked: true }, 'mac_locked'], [{ window: false }, 'no_window'], [{ screen: () => ['iPhone in Use'] }, 'in_use'], [{ screen: () => ['Unable to Connect to iPhone'] }, 'not_found'], [{ screen: () => ['Get Started'] }, 'setup'], [{ screen: () => ['Enter Passcode'] }, 'secret']]) {
  const r = rig(o), out = await r.m.run('open Instagram'); assert.equal(out.why, why); assert.equal(out.cant, CANT[why]); assert.equal(r.acts.length, 0);
}

// ---- a tap: pixels to screen points, real cursor, no question for plain navigation
let r = rig({ agent: job(async (t) => { await tool(t, 'iphone_tap').execute({ x: 10, y: 20, what: 'Instagram', effect: 'open' }); }) });
assert.equal(await r.m.run('open Instagram'), 'Done.'); assert.deepEqual(r.acts[0], { window: 7, foreground: true, steps: [{ do: 'click_at', x: 120, y: 140, global: true }] }); assert.equal(r.asked.length, 0);

// ---- a send asks first; no means nothing is pressed
r = rig({ yes: false, agent: job(async (t) => { await tool(t, 'iphone_type').execute({ x: 5, y: 5, what: 'message box', text: 'hello\nthere' }); await tool(t, 'iphone_tap').execute({ x: 9, y: 9, what: 'blue arrow', effect: 'send' }); await tool(t, 'iphone_key').execute({ key: 'return' }); }) });
await r.m.run('send Guy hello'); assert.equal(r.asked.length, 1); assert.match(r.asked[0], /hello there/); assert.equal(r.acts.length, 1); assert.equal(r.acts[0].steps.at(-1).text, 'hello there');
// Return after typing in a sending job asks, even when the model calls it harmless; in Spotlight it does not.
r = rig({ agent: job(async (t) => { await tool(t, 'iphone_key').execute({ key: 'spotlight' }); await tool(t, 'iphone_type').execute({ x: 5, y: 5, what: 'search', text: 'Messages' }); await tool(t, 'iphone_key').execute({ key: 'return' }); assert.equal(r.asked.length, 0);
  await tool(t, 'iphone_tap').execute({ x: 5, y: 5, what: 'chat', effect: 'navigate' }); await tool(t, 'iphone_key').execute({ key: 'return', effect: 'navigate' }); }) });
await r.m.run('text Guy hello'); assert.equal(r.asked.length, 1); assert.equal(r.acts[0].steps[0].key, 'cmd+1'.replace('1', '3'));

// ---- never a password or code
r = rig({ agent: job(async (t) => { assert.match(await tool(t, 'iphone_type').execute({ x: 5, y: 5, what: 'password field', text: 'x' }), /never type/); }) });
await r.m.run('log in'); assert.equal(r.acts.length, 0);
// a password screen in the middle ends it
let secret = false;
r = rig({ screen: () => (secret ? ['Enter Passcode'] : ['Bank']), agent: job(async (t) => { secret = true; const out = await tool(t, 'iphone_tap').execute({ x: 5, y: 5, what: 'row', effect: 'open' }); assert.equal(typeof out, 'string', 'no picture of it'); await assert.rejects(tool(t, 'iphone_tap').execute({ x: 5, y: 5, what: 'row', effect: 'open' })); }) });
assert.match(await r.m.run('open the bank'), /password or code/);

// ---- caps and Stop
r = rig({ agent: job(async (t) => { for (let i = 0; i < 40; i++) await tool(t, 'iphone_scroll').execute({ direction: 'down' }); }) });
assert.match(await r.m.run('scroll'), /after 25 steps/); assert.equal(r.acts.length, 25);
r = rig({ limits: { ms: 30 }, agent: async ({ signal }) => new Promise((res) => signal.addEventListener('abort', () => res(''))) });
const keep = setTimeout(() => {}, 1000); assert.match(await r.m.run('wait'), /three minutes/); clearTimeout(keep);
r = rig({ agent: job(async (t) => { r.stop(); await tool(t, 'iphone_scroll').execute({ direction: 'down' }); }) });
assert.match(await r.m.run('scroll'), /^Stopped/);

// ---- the log carries no screen text
r = rig({ screen: () => ['Secretive chat line'] }); await r.m.run('open Instagram'); assert.ok(!JSON.stringify(r.logs).includes('Secretive')); assert.deepEqual(Object.keys(r.logs.at(-1)[1]), ['event', 'steps', 'ms', 'why']);

// ---- when it can't, the button follows with the reason
const given = [];
const h = createPhoneHand({ contacts: { find: async () => null }, give: async (x) => { given.push(x); return true; }, atMac: async () => true, mirror: async () => ({ cant: CANT.in_use, why: 'in_use' }) });
assert.match(await h.run(parsePhoneJob('open Instagram on my iPhone')), /using your iPhone.*press “Open Instagram”/); assert.equal(given.length, 1);
assert.equal(await h.run(parsePhoneJob('like the post on my iPhone')), CANT.in_use);
console.log('mirror ok');
