import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import { createHearing, createMobile, createTailscale, parseMobile } from '../mobile.mjs';
import { PAGES } from '../mobilepage.mjs';
import { createPhone, wrapAppText } from '../phone.mjs';

async function rig({ arlens = null, turn = async (t) => ({ reply: `You said: ${t.split('\n').at(-1)}` }), hear = async () => 'what is next', ts = {}, t0 = null } = {}) {
  const config = {}, clock = { t: t0 }, turns = [], acted = [];
  const m = createMobile({
    getConfig: () => config, setConfig: (p) => Object.assign(config, p), pages: PAGES, port: 0, now: () => clock.t ?? Date.now(),
    channel: (o) => createPhone({ ...o, runTurn: async (t, ctx) => { turns.push(t); return turn(t, ctx); }, minPollMs: 0, chunk: [1500, 6], wrap: (x) => wrapAppText(x), echoes: false, rateIn: 240, rateOut: 480 }),
    arlens, hear, today: async () => ({ calendar: [], todo: [], habits: [], goals: [], life: [] }), act: async (x) => { acted.push(x); },
    tailscale: { host: async () => ({ state: 'ok', name: 'mac.tail1.ts.net' }), serve: async () => ({ ok: true, https: 443 }), stop: async () => ({ ok: true }), ...ts },
  });
  const call = (path, { method = 'GET', body, headers = {}, cookie } = {}) => new Promise((res, rej) => {
    const r = http.request({ host: '127.0.0.1', port: m.port, path, method, headers: { host: `127.0.0.1:${m.port}`, 'x-jarvis': '1', ...(cookie ? { cookie } : {}), ...headers } }, (x) => { const p = []; x.on('data', (d) => p.push(d)); x.on('end', () => { const s = Buffer.concat(p).toString(); let j = null; try { j = JSON.parse(s); } catch { /* a page */ } res({ status: x.statusCode, headers: x.headers, text: s, json: j }); }); });
    r.on('error', rej); if (body) r.write(body); r.end();
  });
  const pair = async () => { const r = await call('/api/pair', { method: 'POST', body: JSON.stringify({ code: m.view().code }) }); return r.headers['set-cookie'][0].split(';')[0]; };
  const say = (cookie, text) => call('/api/say', { method: 'POST', cookie, body: JSON.stringify({ text }) });
  const until = async (cookie, ok) => { for (let i = 0; i < 100; i++) { const r = await call('/api/messages?after=0&thinking=9', { cookie }); if (ok(r.json.messages)) return r.json; await new Promise((s) => setTimeout(s, 10)); } throw new Error('never came'); };
  return { m, config, clock, turns, acted, call, pair, say, until };
}

test('set up, pair with the code on the Mac, talk, and forget the phone', async (t) => {
  const r = await rig(); t.after(() => r.m.stop());
  assert.equal((await r.m.start()).state, 'on');
  assert.equal(r.m.view().url, 'https://mac.tail1.ts.net/');
  assert.match(r.m.view().code, /^\d{6}$/);
  assert.equal((await r.call('/api/today')).status, 401);
  const cookie = await r.pair();
  assert.equal(r.m.view().phones, 1); assert.equal(r.m.view().code, null);
  assert.ok(!JSON.stringify(r.config).includes(cookie.split('=')[1]), 'the token itself is never kept');
  assert.equal((await r.say(cookie, 'hello')).status, 200);
  const j = await r.until(cookie, (l) => l.some((x) => x.who === 'jarvis'));
  assert.deepEqual(j.messages.map((x) => [x.who, x.text]), [['me', 'hello'], ['jarvis', 'You said: hello']]);
  assert.equal(j.thinking, false);
  assert.match(r.turns[0], /phone app/);
  r.m.forget();
  assert.equal((await r.call('/api/today', { cookie })).status, 401);
});

test('only his own Tailscale address with its user header, or this Mac itself, gets in', async (t) => {
  const r = await rig(); t.after(() => r.m.stop());
  await r.m.start();
  const go = (headers) => r.call('/', { headers }).then((x) => x.status);
  assert.equal(await go({}), 200);
  assert.equal(await go({ host: 'evil.example' }), 403);
  assert.equal(await go({ host: 'mac.tail1.ts.net' }), 403, 'no user header: a public Funnel request');
  assert.equal(await go({ host: 'mac.tail1.ts.net', 'tailscale-user-login': 'a@b.c' }), 200);
  assert.equal(await go({ 'x-forwarded-for': '1.2.3.4' }), 403, 'proxied to the local name');
  assert.equal(await go({ 'x-forwarded-host': 'mac.tail1.ts.net', 'x-forwarded-for': '1.2.3.4', 'tailscale-user-login': 'a@b.c' }), 200);
  const page = await r.call('/');
  assert.match(page.headers['content-security-policy'], /default-src 'none'; script-src 'self'/);
  assert.equal((await r.call('/api/pair', { method: 'POST', headers: { 'x-jarvis': '0' }, body: '{}' })).status, 403);
  assert.equal((await r.call('/api/pair', { method: 'OPTIONS', headers: { 'x-jarvis': '0' } })).headers['access-control-allow-origin'], undefined);
});

test('five wrong codes end the pairing, and a code runs out after ten minutes', async (t) => {
  const r = await rig({ t0: 1e12 }); t.after(() => r.m.stop());
  await r.m.start();
  const wrong = () => r.call('/api/pair', { method: 'POST', body: JSON.stringify({ code: r.m.view().code === '111111' ? '222222' : '111111' }) }).then((x) => x.status);
  assert.deepEqual([await wrong(), await wrong(), await wrong(), await wrong(), await wrong()], [401, 401, 401, 401, 410]);
  assert.equal(r.m.view().code, null);
  const code = r.m.code(); r.clock.t += 10 * 60_000 + 1;
  assert.equal((await r.call('/api/pair', { method: 'POST', body: JSON.stringify({ code }) })).status, 410);
});

test('an action needs the code for exactly that action; a yes does nothing', async (t) => {
  let done = 0;
  const r = await rig({ turn: async (text, ctx) => { if (!/send/.test(text)) return { reply: 'Hm?' }; if (ctx.approve('Send “hi” to Dana', ctx)) { done++; return { reply: 'Sent.' }; } return { reply: 'I need your OK.' }; } });
  t.after(() => r.m.stop());
  await r.m.start(); const cookie = await r.pair();
  await r.say(cookie, 'send hi to Dana');
  const j = await r.until(cookie, (l) => l.some((x) => /^Reply \d{4} within/.test(x.text)));
  assert.ok(j.messages.some((x) => x.text === '(1/1) Send “hi” to Dana'));
  await r.say(cookie, 'yes'); await r.until(cookie, (l) => l.some((x) => x.text === 'Hm?'));
  assert.equal(done, 0);
  const code = /^Reply (\d{4})/.exec(j.messages.find((x) => /^Reply/.test(x.text)).text)[1];
  await r.say(cookie, code); await r.until(cookie, (l) => l.some((x) => x.text === 'Sent.'));
  assert.equal(done, 1);
  await r.say(cookie, code); await r.until(cookie, (l) => l.filter((x) => x.text === 'Hm?').length === 2 || l.some((x) => /doesn't match/.test(x.text)));
  assert.equal(done, 1, 'a code works once');
});

test('a call: sound in, his words in the chat, and nothing for silence or junk', async (t) => {
  let words = 'what is next';
  const r = await rig({ hear: async () => words }); t.after(() => r.m.stop());
  await r.m.start(); const cookie = await r.pair();
  const wav = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(5000)]), send = (body) => r.call('/api/hear', { method: 'POST', cookie, body });
  assert.deepEqual((await send(wav)).json, { text: 'what is next' });
  await r.until(cookie, (l) => l.some((x) => x.who === 'jarvis'));
  words = ''; assert.deepEqual((await send(wav)).json, { text: '' });
  assert.equal(r.turns.length, 1);
  assert.equal((await send(Buffer.alloc(5000))).status, 400);
  assert.equal((await r.call('/api/hear', { method: 'POST', body: wav })).status, 401);
});

test('hearing: the speech model first, then the other key, then the light model; the key is never in an address', async () => {
  const seen = [], hear = createHearing({ keys: async () => ['K1', null, 'K2'], fetchImpl: async (url, o) => { seen.push([url.split('/').at(-1), o.headers['x-goog-api-key']]); assert.ok(!/K1|K2/.test(url)); return /lite/.test(url) ? new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'hmm', thought: true }, { text: ' Hello. ' }] } }] })) : new Response('{}', { status: 429 }); } });
  assert.equal(await hear(Buffer.from('RIFF')), 'Hello.');
  assert.deepEqual(seen, [['gemini-3.5-transcribe:generateContent', 'K1'], ['gemini-3.5-transcribe:generateContent', 'K2'], ['gemini-3.5-flash-lite:generateContent', 'K1']]);
  await assert.rejects(createHearing({ keys: async () => ['K1'], fetchImpl: async () => { throw new Error('offline'); } })(Buffer.from('RIFF')));
});

test('Tailscale: missing, signed out, needs HTTPS, taken port; never Funnel', async () => {
  const make = (answers, exists = true) => { const calls = []; return { calls, ts: createTailscale({ exists: () => exists, exec: (b, args, o, cb) => { calls.push(args.join(' ')); assert.equal(o.env.TAILSCALE_BE_CLI, '1'); const a = answers(args.join(' ')); cb(a.err ?? null, a.out ?? '', a.stderr ?? ''); } }) }; };
  assert.deepEqual(await make(() => ({}), false).ts.host(), { state: 'missing' });
  assert.deepEqual(await make(() => ({ out: '{"BackendState":"NeedsLogin","Self":{"DNSName":""}}' })).ts.host(), { state: 'signed_out' });
  assert.deepEqual(await make(() => ({ out: '{"BackendState":"Running","Self":{"DNSName":"Mac.tail1.ts.net."}}' })).ts.host(), { state: 'ok', name: 'mac.tail1.ts.net' });
  const no = make((a) => (a.includes('status') ? { out: '{}' } : { err: new Error('x'), stderr: 'Serve is not enabled on your tailnet.\nTo enable, visit:\n  https://login.tailscale.com/f/serve?node=abc\n' }));
  assert.deepEqual(await no.ts.serve(), { ok: false, link: 'https://login.tailscale.com/f/serve?node=abc' });
  const taken = make((a) => (a.includes('status') ? { out: '{"Web":{"mac.tail1.ts.net:443":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:3000"}}}}}' } : {}));
  assert.deepEqual(await taken.ts.serve(), { ok: true, https: 8443 });
  for (const x of [no, taken]) assert.ok(!x.calls.some((c) => /funnel/i.test(c)));
});

test('what each setup state shows, and turning it off closes everything', async () => {
  for (const [host, state] of [[{ state: 'missing' }, 'no_tailscale'], [{ state: 'signed_out' }, 'signed_out']]) { const r = await rig({ ts: { host: async () => host } }); await r.m.start(); assert.equal(r.m.view().state, state); assert.notEqual(r.config.mobileOn, true); }
  const h = await rig({ ts: { serve: async () => ({ ok: false, link: 'https://login.tailscale.com/f/serve' }) } }); await h.m.start(); assert.equal(h.m.view().state, 'needs_https'); await h.m.stop();
  const r = await rig(); await r.m.start(); await r.m.stop();
  assert.equal(r.m.view().state, 'off'); assert.equal(r.config.mobileOn, false);
  await assert.rejects(r.call('/'));
});

test('what he says at the Mac', () => {
  assert.equal(parseMobile('Jarvis, set up the phone app.'), 'on'); assert.equal(parseMobile('turn off my phone app'), 'off');
  assert.equal(parseMobile('new phone app code'), 'code'); assert.equal(parseMobile('forget the phone app'), 'forget');
  for (const s of ['pair my phone', 'open the phone app store', 'make a phone app for my game', 'what is a phone app']) assert.equal(parseMobile(s), null);
});
// The phone app fits the iPhone: iOS may call the page a status bar shorter than the screen, and then nothing may sit in the strip below it.
test('the phone app fills the screen and stays in place', async () => {
  const { PAGES } = await import('../mobilepage.mjs'), read = (p) => { const x = PAGES[p]; return String(typeof x === 'string' ? x : x.body ?? x[1]); }, css = read('/app.css'), js = read('/app.js');
  assert.match(css, /min-height: calc\(100% \+ env\(safe-area-inset-top\)\)/); assert.match(css, /html\.short \{ --sb: 0px; \}/); assert.equal(css.match(/env\(safe-area-inset-bottom\)/g).length, 1); assert.match(js, /touchmove[\s\S]{0,400}passive: false/);
});

test('controlling the Mac: a paired phone, its own switch, and the page is there', async (t) => {
  const r = await rig(); t.after(() => r.m.stop()); await r.m.start(); const send = (cookie, headers) => r.call('/api/pad', { method: 'POST', cookie, headers, body: JSON.stringify({ list: [{ m: 'click' }] }) });
  assert.equal((await send()).status, 401); const cookie = await r.pair(); r.config.mobileScreen = true; const no = await send(cookie); assert.equal(no.status, 403); assert.match(no.json.error, /Let my phone control this Mac/); assert.equal(r.m.view().control, false);
  assert.notEqual((await send(cookie, { 'x-jarvis': '' })).status, 200); assert.match(PAGES['/'][1], /id="pad"/); new Function(PAGES['/pad.js'][1]);
});

test('closing a camera question stops the Mac look and makes room for the next question', {timeout:5000}, async t => {
  const started = Promise.withResolvers(), cancelled = Promise.withResolvers();
  const r = await rig({arlens:{
    async run(o, jpg, signal) {
      if (o.q === 'second') return {say:'Ready',marks:[]};
      started.resolve();
      return new Promise((_,reject) => signal.addEventListener('abort',()=>{
        cancelled.resolve();
        reject(signal.reason);
      }));
    },
  }});
  t.after(()=>r.m.stop());
  await r.m.start();
  const cookie = await r.pair(), body = Buffer.concat([Buffer.from([255,216]),Buffer.alloc(600)]);
  const headers = q => ({cookie,'x-jarvis':'1','x-text':encodeURIComponent(JSON.stringify({do:'said',q}))});
  const c = new AbortController();
  const pending = fetch(`http://127.0.0.1:${r.m.port}/api/lens`,{method:'POST',headers:headers('first'),body,signal:c.signal});
  await started.promise;
  c.abort();
  await assert.rejects(pending,{name:'AbortError'});
  await cancelled.promise;
  const reply = await r.call('/api/lens',{method:'POST',headers:headers('second'),body});
  assert.equal(reply.json.say,'Ready');
  assert.deepEqual(r.turns,[]);
});
