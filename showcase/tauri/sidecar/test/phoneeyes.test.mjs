import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { test } from 'node:test';
import { createMobile } from '../mobile.mjs';
import { PAGES } from '../mobilepage.mjs';
import { createPhone, wrapAppText } from '../phone.mjs';
import { createPhoneEyes, EYES_MAX_BYTES, wantsLook } from '../phoneeyes.mjs';
import { createInterpreter } from '../interpreter.mjs';

const jpg = (n = 2000, fill = 1) => { const b = Buffer.alloc(n, fill); b[0] = 0xff; b[1] = 0xd8; return b; };

test('the camera: only in a call, pictures capped and limited, off when the call ends or goes quiet', () => {
  let t = 1000, call = false; const logs = [], changes = [];
  const e = createPhoneEyes({ calling: () => call, now: () => t, log: (k, d) => logs.push(d), changed: (on) => changes.push(on) });
  assert.equal(e.start(), null); assert.equal(e.on(), false);
  call = true; const id = e.start();
  assert.ok(id); assert.equal(e.on(), true); assert.equal(e.latest(), null);
  assert.equal(e.frame(id, jpg()).ok, true);
  assert.equal(e.frame(id, jpg(2000, 2)).dropped, true, 'too soon');
  t += 600; assert.equal(e.frame(id, jpg(2000, 3)).ok, true); assert.equal(e.latest().data, jpg(2000, 3).toString('base64'));
  assert.equal(e.frame(id, Buffer.from('not a picture'.repeat(100))).status, 400);
  assert.equal(e.frame(id, jpg(EYES_MAX_BYTES + 1)).status, 413);
  assert.equal(e.frame('someone-else', jpg()).status, 410);
  call = false; assert.equal(e.on(), false); assert.equal(e.latest(), null);
  call = true; assert.equal(e.frame(id, jpg()).status, 410, 'a late picture never turns it on again');
  e.start(); t += 9000; assert.equal(e.on(), false, 'the app left the screen');
  assert.deepEqual(changes, [true, false, true, false]);
  assert.ok(logs.every((d) => Object.values(d).every((v) => typeof v !== 'object' && String(v).length < 20)), 'only counts and times in the log');
  for (const f of ['../phoneeyes.mjs', '../interpreter.mjs']) assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), 'utf8'), /node:fs|writeFile|appendFile/, `${f} writes no file itself`);
});

test('asking to be looked at', () => {
  for (const s of ['Look at this', 'Jarvis, can you look at this?', 'what am I looking at', 'תסתכל על זה']) assert.ok(wantsLook(s), s);
  for (const s of ['look at this email from Guy and reply', 'what is this week looking like', 'what’s the weather']) assert.ok(!wantsLook(s), s);
});

async function rig(extra) {
  const config = {}, turns = [];
  const m = createMobile({
    getConfig: () => config, setConfig: (p) => Object.assign(config, p), pages: PAGES, port: 0, hear: async () => 'x', today: async () => ({}), act: async () => {},
    channel: (o) => createPhone({ ...o, runTurn: async (t) => { turns.push(t); return { reply: 'ok' }; }, minPollMs: 0, chunk: [1500, 6], wrap: (x) => wrapAppText(x), echoes: false, rateIn: 240, rateOut: 480 }),
    tailscale: { host: async () => ({ state: 'ok', name: 'mac.tail1.ts.net' }), serve: async () => ({ ok: true, https: 443 }), stop: async () => ({ ok: true }) }, ...extra(() => m),
  });
  const call = (path, { method = 'GET', body, headers = {}, cookie } = {}) => new Promise((res, rej) => {
    const r = http.request({ host: '127.0.0.1', port: m.port, path, method, headers: { host: `127.0.0.1:${m.port}`, 'x-jarvis': '1', ...(body ? { 'content-length': Buffer.byteLength(body) } : {}), ...(cookie ? { cookie } : {}), ...headers } }, (x) => { const p = []; x.on('data', (d) => p.push(d)); x.on('end', () => { const raw = Buffer.concat(p).toString(); let json = null; try { json = JSON.parse(raw); } catch { /* a page */ } res({ status: x.statusCode, headers: x.headers, raw, json }); }); });
    r.on('error', rej); if (body) r.write(body); r.end();
  });
  await m.start();
  const cookie = (await call('/api/pair', { method: 'POST', body: JSON.stringify({ code: m.view().code }) })).headers['set-cookie'][0].split(';')[0];
  const post = (path, o) => call(path, { method: 'POST', cookie, body: typeof o === 'string' || Buffer.isBuffer(o) ? o : JSON.stringify(o ?? {}) });
  return { m, call, cookie, post, turns };
}

test('the phone’s way in: camera frames, the words for it, and the interpreter', async (t) => {
  let eyes, interp;
  const r = await rig((m) => {
    eyes = createPhoneEyes({ calling: () => m().calling() });
    interp = createInterpreter({ makeSession: () => ({ inbox: { next: () => new Promise((res) => setTimeout(res, 20, { t: 'silence' })) }, connect: async () => {}, send() {}, close() {} }), summarize: async () => ({ summary: 's', followups: [] }), store: { read: () => [], write() {} }, tail: 1 });
    return { eyes, interp };
  });
  t.after(() => r.m.stop());
  assert.match((await r.call('/')).headers['permissions-policy'], /camera=\(self\)/);
  assert.equal((await r.post('/api/eyes/start')).status, 409, 'no call');
  assert.equal((await r.call('/api/eyes/start', { method: 'POST' })).status, 401, 'not paired');
  await r.call('/api/voice?after=-1', { cookie: r.cookie });
  // said on a call with the camera off: told where the button is, and nothing goes to the model
  await r.post('/api/say', { text: 'look at this' });
  let j = (await r.call('/api/messages?after=0&thinking=9', { cookie: r.cookie })).json;
  assert.match(j.messages.at(-1).text, /Open the camera/); assert.equal(r.turns.length, 0);
  const { id } = (await r.post('/api/eyes/start')).json;
  const send = (body) => r.call('/api/eyes', { method: 'POST', cookie: r.cookie, body, headers: { 'x-eyes': id } });
  assert.equal((await send(jpg())).status, 200); assert.equal(eyes.on(), true);
  await r.post('/api/eyes/off'); assert.equal(eyes.on(), false); assert.equal((await send(jpg())).status, 410);
  await r.post('/api/say', { text: 'be my interpreter between Hebrew and Spanish' });
  j = (await r.call('/api/messages?after=0&thinking=9', { cookie: r.cookie })).json;
  assert.deepEqual(j.interpret.langs, ['he', 'es']); assert.match(j.messages.at(-1).text, /being translated/); assert.equal(r.turns.length, 0);
  const s = (await r.post('/api/interp/start', { a: 'he', b: 'en' })).json;
  assert.equal(interp.on, true);
  assert.equal((await r.post(`/api/interp/audio?id=${s.id}`, Buffer.alloc(3200))).status, 200);
  assert.equal((await r.post('/api/interp/audio?id=nope', Buffer.alloc(3200))).status, 410);
  assert.equal(await r.post(`/api/interp/audio?id=${s.id}`, Buffer.alloc(70_000)).then((x) => x.status, () => 413), 413, 'over the size cap: refused or cut off');
  assert.equal((await r.post('/api/interp/remind', { id: s.id, picks: [0] })).status, 400, 'nothing to remind of');
  await r.m.stop(); assert.equal(interp.on, false, 'turning the app off turns it off');
});

test('the page’s scripts parse and hold the buttons', () => {
  for (const k of ['/app.js', '/sw.js', '/extra.js']) assert.doesNotThrow(() => new Function(PAGES[k][1]), k);
  for (const id of ['call-cam', 'cam-video', 'cam-flip', 'interp-open', 'interp-go', 'interp-hand']) assert.ok(PAGES['/'][1].includes(`id="${id}"`), id);
  assert.match(PAGES['/sw.js'][1], /\/extra\.js/);
});

test('asking about the camera gives a button, on any screen', async () => {
  const { asksCamera } = await import('../phoneeyes.mjs');
  for (const t of ['How do I turn on the camera?', "Turn it on for you. I don't see any camera button.", 'Open the camera', 'Where is the camera button?', 'Can you turn the camera on']) assert.ok(asksCamera(t), t);
  for (const t of ['Find a good camera under $300', 'Take a photo', 'What camera does Dana have?', 'Open the camera settings page of Canon']) assert.ok(!asksCamera(t), t);
});

test('the AR camera works without a call, and its questions are no turn of the chat', async (t) => {
  const asked = [], r = await rig(() => ({ arlens: { run: async (o, b) => { asked.push([o, b.length]); if (o.q === 'boom') throw new Error('ENOENT /Users/x/secret'); return { say: 'There.', marks: [] }; }, forget() { asked.push('forgot'); } } })); t.after(() => r.m.stop());
  const lens = (o, b = jpg()) => r.call('/api/lens', { method: 'POST', cookie: r.cookie, body: b, headers: { 'x-text': encodeURIComponent(JSON.stringify(o)) } });
  assert.equal((await r.call('/api/lens', { method: 'POST', body: jpg() })).status, 401); const a = await lens({ do: 'said', q: 'where is the dipstick?' }); assert.equal(a.status, 200); assert.equal(asked[0][0].do, 'ask'); assert.equal((await lens({ do: 'said', q: 'next', step: 'pull' })).status, 200); assert.equal(asked.length, 1, 'next needs no look'); assert.equal((await lens({ do: 'format the disk' })).status, 400); assert.equal((await lens({ do: 'ask' }, Buffer.alloc(900))).status, 400);
  const e = await lens({ do: 'ask', q: 'boom' }); assert.equal(e.status, 502); assert.doesNotMatch(String(e.body ?? e.text ?? JSON.stringify(e)), /Users/); assert.equal(r.turns.length, 0);
});
