// The phone app's call and screens (mobile.mjs, macremote.mjs, webpush.mjs, hebrew.mjs): his voice as it is made, stop, photos, the Mac page, notifications.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import { test } from 'node:test';
import { fromHebrew } from '../hebrew.mjs';
import { livePlayback, liveEvents } from '../geminilive.mjs';
import { createMacRemote, readBattery } from '../macremote.mjs';
import { createHearing, createMobile } from '../mobile.mjs';
import { PAGES } from '../mobilepage.mjs';
import { createPhone, wrapAppText } from '../phone.mjs';
import { paypalReceipts } from '../sources.mjs';
import { createPush, encryptPush, readSubscription } from '../webpush.mjs';

async function rig(answer, more = {}) {
  const config = {}, m = createMobile({
    getConfig: () => config, setConfig: (p) => Object.assign(config, p), pages: PAGES, port: 0,
    channel: (o) => createPhone({ ...o, runTurn: (t, ctx) => m.turn(ctx, () => answer(t, ctx)), minPollMs: 0, chunk: [1500, 6], wrap: (x) => wrapAppText(x), echoes: false, rateIn: 240, rateOut: 480 }),
    hear: async () => 'hi', tailscale: { host: async () => ({ state: 'ok', name: 'm.t.ts.net' }), serve: async () => ({ ok: true, https: 443 }), stop: async () => ({ ok: true }) }, ...more,
  });
  await m.start();
  const call = (path, { method = 'GET', body, headers = {} } = {}) => new Promise((res, rej) => { const r = http.request({ host: '127.0.0.1', port: m.port, path, method, headers: { host: `127.0.0.1:${m.port}`, 'x-jarvis': '1', cookie: call.cookie ?? '', ...headers } }, (x) => { const p = []; x.on('data', (d) => p.push(d)); x.on('end', () => { const b = Buffer.concat(p); let j = null; try { j = JSON.parse(b); } catch { /* sound or a picture */ } res({ status: x.statusCode, headers: x.headers, body: b, json: j }); }); }); r.on('error', rej); r.end(body); });
  call.cookie = (await call('/api/pair', { method: 'POST', body: JSON.stringify({ code: m.view().code }) })).headers['set-cookie'][0].split(';')[0];
  const last = async (n = 2) => { for (let i = 0; i < 200; i++) { const l = (await call('/api/messages?after=0&thinking=9')).json; if (l.messages.length >= n && !l.thinking) return l.messages; await new Promise((s) => setTimeout(s, 10)); } throw new Error('never came'); };
  return { m, config, call, last, say: (text) => call('/api/say', { method: 'POST', body: JSON.stringify({ text }) }) };
}

test('a call hears his voice while it is made, then the end; the message says it was spoken, and a correction is still said', async (t) => {
  let go; const gate = new Promise((r) => { go = r; });
  const r = await rig(async (_, ctx) => { ctx.pcm(Buffer.alloc(4800, 1), 24000); ctx.text('Added it.'); await gate; ctx.aside(' I did not add that to your calendar.'); return { reply: 'Added it. I did not add that to your calendar.' }; }); t.after(() => r.m.stop());
  const start = await r.call('/api/voice?after=-1'); assert.equal(start.headers['x-n'], '0');
  const first = r.call('/api/voice?after=0'); await r.say('add it');
  const a = await first; assert.equal(a.body.length, 4800, 'before the answer is finished'); assert.equal(a.headers['x-end'], '0'); assert.equal(a.headers['x-rate'], '24000');
  const part = (await r.call('/api/messages?after=1&thinking=9')).json; assert.equal(part.thinking, true); assert.equal(part.partial, 'Added it.');
  go(); const b = await r.call(`/api/voice?after=${a.headers['x-n']}`); assert.equal(b.headers['x-end'], '1'); assert.equal(b.headers['x-turn'], a.headers['x-turn']);
  const m = (await r.last())[1]; assert.equal(m.spoken, true); assert.equal(String(m.turn), a.headers['x-turn']); assert.equal(m.aside, ' I did not add that to your calendar.');
});

test('no call: no sound is kept, and the text is not marked as spoken; a private number is never said', async (t) => {
  let card = false; const r = await rig(async (_, ctx) => { if (card) ctx.text('Your card is 4111 1111 1111 1111'); ctx.pcm(Buffer.alloc(100), 24000); return { reply: card ? 'Your card is 4111 1111 1111 1111' : 'Hello.' }; }); t.after(() => r.m.stop());
  await r.say('hi'); assert.equal((await r.last())[1].spoken, undefined);
  card = true; const v = r.call('/api/voice?after=0'); await r.say('card'); const l = await r.last(4); assert.doesNotMatch(l[3].text, /4111/); assert.equal(l[3].spoken, undefined); r.m.forget(); await r.m.stop(); await v.catch(() => {});
});

test('stop ends his turn on the Mac, and what comes after is not spoken', async (t) => {
  let stopped = 0; const r = await rig((_, ctx) => new Promise((res) => { ctx.text('One two'); ctx.stop = () => { stopped++; res({ reply: '', failed: true }); }; })); t.after(() => r.m.stop());
  await r.say('talk'); await new Promise((s) => setTimeout(s, 30)); await r.call('/api/stop', { method: 'POST' });
  const m = (await r.last())[1]; assert.equal(stopped, 1); assert.equal(m.quiet, true); assert.match(m.text, /^One two … \(stopped\)$/);
});

test('a photo goes to him with the words, only for this phone, and only real JPEGs', async (t) => {
  let got = null; const r = await rig(async (text, ctx) => { got = { text, image: ctx.image }; return { reply: 'A bird.' }; }); t.after(() => r.m.stop());
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(900, 7)]);
  assert.equal((await r.call('/api/photo', { method: 'POST', body: jpg, headers: { 'x-text': encodeURIComponent('איזו ציפור?') } })).status, 200);
  const l = await r.last(); assert.equal(l[0].text, 'איזו ציפור?'); assert.match(got.text, /איזו ציפור\?/); assert.equal(got.image.data, jpg.toString('base64'));
  assert.deepEqual((await r.call(`/api/photo?id=${l[0].photo}`)).body, jpg);
  assert.equal((await r.call('/api/photo', { method: 'POST', body: Buffer.alloc(900) })).status, 400);
  assert.equal((await r.call('/api/photo?id=1', { headers: { cookie: '' } })).status, 401);
});

test('his screen only after he allowed it on the Mac', async (t) => {
  let shots = 0; const r = await rig(async () => ({ reply: 'x' }), { screen: async () => { shots++; return { jpg: Buffer.from('pic') }; } }); t.after(() => r.m.stop());
  assert.equal((await r.call('/api/screen')).status, 403); assert.equal(shots, 0);
  r.config.mobileScreen = true; assert.equal((await r.call('/api/screen')).body.toString(), 'pic'); assert.equal((await r.call('/api/screen')).status, 429);
});

test('the Mac page: a fixed list of buttons, and no screen with a password manager in front', async () => {
  const ran = [], opened = []; let front = { app: '1Password' }, awake = false, kills = 0;
  const m = createMacRemote({ platform: 'darwin', exec: async (c, a, i) => { ran.push([c, ...a, i]); return { code: 0, stdout: /pmset/.test(c) ? " -InternalBattery-0 (id=1)\t81%; discharging; 3:10 remaining" : '40|false', stderr: '' }; }, start: () => ({ on() {}, kill() { kills++; } }), music: async ({ action }) => `Spotify reports: ${action}`, playing: async () => null, capture: async () => Buffer.from('jpg').toString('base64'), front: async () => front, isPrivate: (f) => f.app === '1Password', openUrl: (u) => opened.push(u), getAwake: () => awake, setAwake: (v) => { awake = v; } });
  const v = await m.view(); assert.deepEqual(v.battery, { percent: 81, charging: false }); assert.deepEqual(v.volume, { level: 40, muted: false });
  assert.match((await m.screen()).say, /private window/); front = null; assert.match((await m.screen()).say, /could not check/); front = { app: 'Notes' }; assert.equal((await m.screen()).jpg.toString(), 'jpg');
  ran.length = 0; await m.run({ do: 'volume', level: '5; do shell script "x"' }); await m.run({ do: 'run', text: 'rm -rf ~' }); await m.run({ do: 'open', text: 'file:///etc/passwd' }); await m.run({ do: 'open', text: 'javascript:alert(1)' }); assert.deepEqual([ran.length, opened.length], [0, 0]);
  await m.run({ do: 'copy', text: 'a"b' }); assert.deepEqual(ran.at(-1), ['/usr/bin/pbcopy', 'a"b'], 'text goes in as input, never as a command');
  await m.run({ do: 'awake', on: true }); assert.equal(awake, true); await m.run({ do: 'awake', on: false }); assert.equal(kills, 1);
  assert.equal(readBattery('Now drawing from AC Power'), null);
});

test('notifications: encrypted for his phone, signed, only to the browser makers, and a dead address is forgotten', async (t) => {
  const phone = crypto.createECDH('prime256v1'); phone.generateKeys(); const auth = crypto.randomBytes(16), sub = { endpoint: 'https://web.push.apple.com/abc', keys: { p256dh: phone.getPublicKey('base64url'), auth: auth.toString('base64url') } };
  for (const e of ['http://web.push.apple.com/a', 'https://evil.example/a', 'https://push.apple.com.evil.io/a', 'https://127.0.0.1/a', 'https://web.push.apple.com:8443/a']) assert.equal(readSubscription({ ...sub, endpoint: e }), null, e);
  const s = readSubscription(sub), box = encryptPush('hello', s), hm = (k, ...p) => { const h = crypto.createHmac('sha256', k); for (const x of p) h.update(x); return h.digest(); }, one = Buffer.from([1]), salt = box.subarray(0, 16), his = box.subarray(21, 86);
  const prk = hm(salt, hm(hm(auth, phone.computeSecret(his)), 'WebPush: info\0', phone.getPublicKey(), his, one)), d = crypto.createDecipheriv('aes-128-gcm', hm(prk, 'Content-Encoding: aes128gcm\0', one).subarray(0, 16), hm(prk, 'Content-Encoding: nonce\0', one).subarray(0, 12)); d.setAuthTag(box.subarray(-16));
  assert.equal(Buffer.concat([d.update(box.subarray(86, -16)), d.final()]).toString(), 'hello\x02');
  let key = null, status = 201; const seen = [], push = createPush({ key: { get: async () => key, set: async (v) => { key = v; } }, contact: () => 'https://m.t.ts.net', fetchImpl: async (u, o) => { seen.push([u, o]); return { ok: status < 300, status }; } });
  const r = await rig(async () => ({ reply: 'Done with it.' }), { push }); t.after(() => r.m.stop());
  assert.equal((await r.call('/api/push', { method: 'POST', body: JSON.stringify({ sub }) })).json.on, true);
  const [url, o] = seen[0], [, jwt, k] = /^vapid t=(\S+), k=(\S+)$/.exec(o.headers.authorization), [h, b, sig] = jwt.split('.'), raw = Buffer.from(k, 'base64url'); assert.equal(url, sub.endpoint); assert.equal(o.redirect, 'error');
  assert.ok(crypto.verify('sha256', Buffer.from(`${h}.${b}`), { key: crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') }, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url'))); assert.equal(JSON.parse(Buffer.from(b, 'base64url')).aud, 'https://web.push.apple.com');
  assert.ok(!JSON.stringify(r.config).includes('"d"'), 'the signing key is not in the settings');
  assert.equal(await r.m.notify({ title: 'Reminder', body: 'Milk' }), 1); status = 410; await r.m.notify({ title: 'Reminder', body: 'Milk' }); assert.equal((await r.call('/api/push')).json.on, false);
});

test('hearing: a slow server gets company, and the first answer wins', async () => {
  const seen = [], ok = (text) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }));
  const hear = createHearing({ keys: async () => ['K1', 'K2'], hedgeMs: 30, fetchImpl: (u, o) => { const k = o.headers['x-goog-api-key']; seen.push(k); return k === 'K1' ? new Promise((_, no) => { o.signal.addEventListener('abort', () => no(new Error('off'))); }) : Promise.resolve(ok('Hello.')); } });
  assert.equal(await hear(Buffer.from('RIFF')), 'Hello.'); assert.deepEqual(seen, ['K1', 'K2']);
});

test('the live voice reaches the phone, not the Mac, and corrections are marked', async () => {
  const out = [], ui = [], p = livePlayback({ emit: (m) => ui.push(m), id: 'x', muted: true, sink: (b, r) => out.push([b.length, r]) });
  const ev = []; for await (const e of liveEvents({ async* turn() { yield { type: 'audio', pcm: Buffer.alloc(10), rate: 24000 }; yield { type: 'text', text: 'a' }; yield { type: 'text', aside: true, text: 'b' }; } }, 'x', { player: p })) ev.push(e);
  assert.deepEqual(out, [[10, 24000]]); assert.equal(ui.length, 0); assert.deepEqual(ev.filter((e) => e.type === 'text_delta').map((e) => !!e.aside), [false, true]);
  assert.doesNotMatch(fs.readFileSync(new URL('../geminilive.mjs', import.meta.url), 'utf8'), /yield \{ type: 'text', text: (?:NOT_MYSELF|' I |" I |` Only)/);
});

test('a usage limit in a phone turn is carried on inside the phone gate, never as a turn of its own', () => {
  const sk = fs.readFileSync(new URL('../sidekick.mjs', import.meta.url), 'utf8'), i = sk.indexOf('const r = retryNext; retryNext = null;'), gate = sk.indexOf('if (phoneGate.ctx()) { phoneRetry = r; return; }', i);
  assert.ok(gate > i && gate < sk.indexOf('enqueue(r.text', i)); const run = sk.slice(sk.indexOf('async function phoneRun'), sk.indexOf('const phoneTurn')); assert.ok(run.indexOf('while (phoneRetry') > run.indexOf('phoneGate.run('));
});

test('quick commands and PayPal receipts in Hebrew', () => {
  assert.equal(fromHebrew('תפסיק להקשיב'), 'stop listening'); assert.equal(fromHebrew('פתח את מסך הכסף.'), 'show my money screen'); assert.equal(fromHebrew('איך ישנתי?'), 'how did I sleep');
  for (const s of ['שלח הודעה לדנה', 'תפסיק להקשיב למוזיקה הזאת', 'stop listening']) assert.equal(fromHebrew(s), s);
  const at = Date.now(), from = 'PayPal <service@paypal.co.il>', l = paypalReceipts([{ from, at, id: '1', subject: 'קבלה', text: 'שילמת \u200f23.90 ₪ ILS ל-Spotify AB בתאריך 21 בדצמבר' }, { from, at, id: '2', subject: 'התשלום בוטל', text: 'שילמת 5 ILS ל-X corp' }]);
  assert.deepEqual(l.map((x) => [x.name, x.cur, x.v]), [['Spotify AB', 'ILS', -23.9]]);
});

test('the note in front of a phone message is for the model only: Chat, Activity and routing get his own words', async () => {
  const { bareText, wrapPhoneText } = await import('../phone.mjs'), { chatMessages } = await import('../chatfeed.mjs');
  for (const w of [wrapAppText, wrapPhoneText]) assert.equal(bareText(w('what is\nnext?')), 'what is\nnext?');
  assert.equal(bareText(`${wrapAppText('What bird is this? (Photo 3)')}`), 'What bird is this?'); assert.equal(bareText('[a] (b)'), '[a] (b)');
  assert.deepEqual(chatMessages([{ role: 'user', content: `[Tue, Dec 22, 2026, 8:04:34 PM Asia/Jerusalem] ${wrapAppText('Hey Jarvis')}` }]).map((m) => m.text), ['Hey Jarvis']);
  const sk = fs.readFileSync(new URL('../sidekick.mjs', import.meta.url), 'utf8'), f = new Function(`${/const when = [^\n]*/.exec(sk)[0]}\nreturn when;`)();
  assert.equal(f(1797959941000), 1797959941000); assert.equal(f('2026-12-22T00:00:00Z'), Date.parse('2026-12-22T00:00:00Z')); assert.equal(f(undefined), null);
});

test('watching: his steps and whether they happen on the screen reach the phone while he works, and nothing after', async (t) => {
  let go; const gate = new Promise((r) => { go = r; }), r = await rig(async (_, ctx) => { ctx.doing('Opening Notes', { id: 'a', did: 'Opened Notes', watch: true }); ctx.did('a', false); ctx.doing('Typing', { id: 'b', did: 'Typed' }); ctx.did('b', true); await gate; return { reply: 'Done.' }; }); t.after(() => r.m.stop());
  await r.say('open notes'); await new Promise((s) => setTimeout(s, 30)); const j = (await r.call('/api/messages?after=1&thinking=9')).json;
  assert.deepEqual(j.steps, [{ text: 'Opened Notes', state: 'done' }, { text: 'Did not work: typing', state: 'bad' }]); assert.equal(j.watch, true); assert.equal(j.see, false, 'only once he allowed it on the Mac');
  go(); await r.last(); const k = (await r.call('/api/messages?after=0&thinking=9')).json; assert.equal(k.watch, false); assert.deepEqual(k.steps, []);
});
