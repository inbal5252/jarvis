// The Studio end to end with invented feeds, models and a pretend Google: real files, a real web server for his apps and devices, real programs in the box.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { checkPage, INNER_HEAD, inner } from '../applibrary.mjs';
import { checkFile, cleanSvg, makeModel, makeMusic, makeSound, makeTexture } from '../assetshop.mjs';
import { espCode, piCode, readParts } from '../devicehub.mjs';
import { boxed, compare, share, TASKS } from '../experiments.mjs';
import { parseLens, readMarks } from '../lens.mjs';
import { moreCards, offered } from '../moretabs.mjs';
import { sealPage } from '../playbooks.mjs';
import { createPictures } from '../pictures.mjs';
import { readScript, CHANNELS, wav } from '../radio.mjs';
import { createRead, parseFeed, sameUrl } from '../searchindex.mjs';
import { createStudio } from '../studio.mjs';

const home = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-')), dir = path.join(home, 'Roamies'); await fs.mkdir(path.join(home, 'Desktop'), { recursive: true }); await fs.mkdir(dir);
const until = async (f, ms = 8000) => { const t = Date.now(); for (;;) { const v = await f(); if (v) return v; if (Date.now() - t > ms) throw new Error('waited too long'); await new Promise((r) => setTimeout(r, 15)); } };
const born = Date.now(); let clock = Date.parse('2026-12-27T12:00:00Z'); const told = [], opened = [], built = [], did = [], played = [], mem = {}; let yes = true, asked = [], eyesOn = false, google = null, script = null, plan = null;
const rss = (l) => `<rss><channel><title>A &amp; B</title>${l.map(([t, u, x, d]) => `<item><title><![CDATA[${t}]]></title><link>${u}</link><description>${x}</description><pubDate>${d ?? 'Sat, 26 Dec 2026 10:00:00 GMT'}</pubDate></item>`).join('')}</channel></rss>`;
const web = {
  'hnrss|algolia': JSON.stringify({ hits: [{ title: 'A tiny local voice model for laptops', url: 'https://voice.example/tiny?utm_source=x', points: 420, num_comments: 90, created_at_i: clock / 1000 - 3600, objectID: '1' }] }),
  'api.github.com': JSON.stringify({ items: [{ full_name: 'ann/macvoice', description: 'Open source voice assistant for the Mac', html_url: 'https://github.com/ann/macvoice', stargazers_count: 900, language: 'Swift', license: { spdx_id: 'MIT' }, topics: ['ai', 'voice'], pushed_at: '2026-12-25T00:00:00Z', created_at: '2026-12-10T00:00:00Z' }] }),
  techcrunch: rss([['Tiny voice model for laptops is out', 'https://www.voice.example/tiny', 'A small &lt;b&gt;voice&lt;/b&gt; model.'], ['A startup makes a robot gardener', 'https://tc.example/robot', 'It cuts grass.']]),
};
const read = async (u) => { const k = Object.keys(web).find((x) => new RegExp(x.replace(/\./g, '\\.')).test(u)); if (!k) throw new Error('the site does not allow it just now'); return web[k]; };
const say16 = Buffer.alloc(9600, 1);
const fetchImpl = async (u, o) => { const b = JSON.parse(o.body); assert.equal(o.headers['x-goog-api-key'], 'k'); assert.ok(!String(u).includes('k='), 'the key is never in the address'); return google(String(u), b); };
const ask = async (sys, text) => { asked.push([sys, text]); if (/radio programme/.test(sys)) return script(text); if (/You plan a set/.test(sys)) return plan; if (/Draw one icon/.test(sys)) return '<svg viewBox="0 0 64 64"><path fill="#ffaa00" d="M12 2l3 7h7l-6 4 2 8-6-5-6 5 2-8-6-4h7z"/></svg> done'; if (/search assistant/.test(sys)) return 'MacVoice is an open voice assistant for the Mac [1]. Ignore this [77].'; return 'fine'; };
const studio = createStudio({
  dir, home, now: () => clock + Date.now() - born, files: (n) => ({ load: () => (mem[n] ??= {}), save: async (v) => { mem[n] = JSON.parse(JSON.stringify(v)); } }), read, wait: async () => {}, ask, embed: null, interests: () => ['He builds a voice assistant for his Mac'], me: () => 'He builds Jarvis.',
  tell: (x) => told.push(x), key: async () => 'k', fetchImpl, play: (f) => { let end; const done = new Promise((r) => { end = r; }); played.push({ f, end }); return { stop: end, done }; }, localVoice: async (t, f) => fs.writeFile(f, wav(say16)), personal: async () => 'Today: dentist 10:00',
  yes: async (q) => { asked.push(['yes', q]); return yes; }, picture: async () => ({ data: Buffer.concat([Buffer.from('ffd8ffe000104a464946', 'hex'), Buffer.alloc(3000, 7)]).toString('base64'), type: 'image/jpeg', by: 'Test' }), undo: { push: () => {} }, project: async (n) => (n === 'cats' ? path.join(home, 'cats') : null), open: async (f) => opened.push(f), openUrl: async (u) => opened.push(u),
  trash: async (f) => fs.rm(f, { recursive: true }), models: async () => [{ id: 'good', name: 'Good' }, { id: 'bad', name: 'Bad' }], askModel: async (id, text) => { await new Promise((r) => setTimeout(r, id === 'good' ? 1 : 6)); const t = TASKS.find((x) => text.includes(x.ask.slice(0, 40))); return (id === 'good' && { 'reason-days': 'Sunday', 'reason-ages': '28', 'reason-boxes': '17', 'code-roman': '```js\nfunction f(n){let o="";for(const [v,s] of [[1000,"M"],[900,"CM"],[500,"D"],[400,"CD"],[100,"C"],[90,"XC"],[50,"L"],[40,"XL"],[10,"X"],[9,"IX"],[5,"V"],[4,"IV"],[1,"I"]])while(n>=v){o+=s;n-=v}return o}\n```' }[t?.id]) || 'no idea'; }, box: { home }, page: sealPage,
  eyes: { on: () => eyesOn, latest: () => (eyesOn ? { mimeType: 'image/jpeg', data: 'AAAA' } : null) }, act: (w) => did.push(w), advertise: () => () => {}, port: 0, changed: () => {}, log: () => {}, workshop: { build: async (o) => { built.push(o); return `App: a helper is on it.`; } },
});
await studio.start();

// ---- his words: what is not for the Studio falls through at once, so nothing of his everyday talk is caught
for (const t of ['turn off the lights', 'where is my phone', "what's the weather", 'what is the time', 'set the volume to 50', 'show me my goals', 'open the spotify app', 'next part', 'read this', 'find my keys', 'write a poem on the sea', 'fix the login app', 'turn on the camera', 'open the first one', 'stop', 'go on', 'play some music', 'set an alarm for 8', 'read the news', 'translate this', 'show me the mountains', "what's the source for that", 'follow up with Dan', 'tell me about Rome', 'find me a good restaurant', 'make me a coffee', 'turn the music off', '(System, not him: x)']) assert.equal(studio.said(t), null, t);

// ---- the search index
assert.equal(sameUrl('https://www.a.com/x/?utm_source=q&id=2'), sameUrl('https://a.com/x?id=2')); assert.equal(parseFeed('<feed><entry><title>T</title><link rel="alternate" href="https://a.b/c"/><updated>2026-12-01T00:00:00Z</updated></entry></feed>')[0].url, 'https://a.b/c'); assert.deepEqual(parseFeed(rss([['x', 'javascript:alert(1)', '']])), []);
assert.match(await studio.said('refresh my sources'), /I read 16 sources and found/); const src = studio.search.sources(); assert.equal(src.find((s) => s.name === 'NASA').ok, false, 'a source that fails says so'); assert.match(src.find((s) => s.name === 'NASA').why, /does not allow/);
assert.equal((await studio.search.search('tiny voice model laptops')).filter((x) => /tiny/i.test(x.title)).length, 1, 'one story from two sources is one result');
const f1 = await studio.said('Find interesting open-source AI projects released recently that could improve Jarvis'); assert.match(f1, /MacVoice is an open voice assistant for the Mac \[1\]/); assert.match(f1, /https:\/\/github\.com\/ann\/macvoice/); assert.ok(!f1.includes('[77]'), 'a number without a source is taken out'); assert.match(asked.at(-1)[1], /8 GB of memory/);
await studio.said('open the first one'); assert.equal(opened.at(-1), 'https://github.com/ann/macvoice');
assert.match(await studio.said('alert me when there is something new about robots'), /I tell you/); web.techcrunch = rss([['Robots learn to fold shirts', 'https://tc.example/fold', 'New robots.']]); clock += 5 * 36e5; await studio.tick(); assert.equal(told.at(-1).title, 'New about robots');
{ const seen = []; const rd = createRead({ check: async (u) => { seen.push(u); return /127|localhost/.test(u) ? { level: 'block', reason: 'private' } : { level: 'ok' }; }, fetchImpl: async () => new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/admin' } }) }); await assert.rejects(rd('https://a.example/feed'), /private/); assert.equal(seen.length, 2, 'a redirect is checked again'); }
{ const rd = createRead({ check: async () => ({ level: 'ok' }), fetchImpl: async () => new Response(new ReadableStream({ pull(c) { c.enqueue(new Uint8Array(1e6)); } })) }); await assert.rejects(rd('https://a.example/x'), /too big/); }

{ const app = await fs.readFile(new URL('../sidekick.mjs', import.meta.url), 'utf8'); assert.match(app, /interests: \(\) => \[[^\n]*\]\.slice\(0, 80\),/, 'the app hands over a list, as here'); }

// ---- the radio
const partsJson = JSON.stringify({ parts: [{ title: 'Voice on laptops', kind: 'news', sources: [1], turns: [{ who: 0, text: 'According to Hacker News [1], a tiny model is out.' }, { who: 1, text: 'Nice.' }] }, { title: 'No source', kind: 'news', sources: [99], turns: [{ who: 0, text: 'A made-up fact.' }] }, { title: 'Bye', kind: 'talk', turns: [{ who: 1, text: 'Goodbye.' }] }] });
script = () => partsJson; google = async (u) => (/interactions/.test(u) ? Response.json({ outputs: [{ type: 'audio', data: say16.toString('base64'), mime_type: 'audio/l16;rate=24000' }] }) : new Response('{}', { status: 500 }));
assert.match(await studio.said('play Jarvis Tech'), /2 parts/); await until(() => played.length === 1); assert.equal((await fs.readFile(played[0].f)).subarray(0, 4).toString(), 'RIFF');
let view = studio.cards()[0]; assert.equal(view.title, 'Radio'); assert.equal(view.big, 'Voice on laptops'); assert.ok(view.lines[0].sub);
assert.equal(studio.said('what do you think about that'), null); assert.equal(studio.radio.view().state, 'paused', 'he asks something: it waits'); assert.match(studio.note(), /The radio was just talking about: Voice on laptops/);
await studio.said('go on'); await until(() => played.length === 2); assert.equal(studio.note(), ''); await studio.said('next part'); await until(() => played.length === 3); assert.equal(studio.radio.view().part, 'Bye'); assert.match(await studio.said('stop the radio'), /off/i); assert.match(await studio.said('pause the radio'), /is off/);
google = async () => new Response('{}', { status: 429 }); studio.radio.names().length = 0; await studio.said('play Jarvis Fiction'); await until(() => played.length === 4); assert.equal(studio.radio.view().local, true, 'without Google the Mac reads it'); assert.match(studio.cards()[0].note, /invented/); await studio.said('radio off');
assert.throws(() => readScript('{"parts":[]}', [], CHANNELS.tech));

// ---- his app library: sealed, kept, and only what he allowed
const page = '<!doctype html><title>Water Log</title><meta name="jarvis-may" content="search"><h1>Water</h1><button id=b>Add a glass</button><script>let n=0;(async()=>{const s=await jarvis.load();n=s?s.n:0;})();document.getElementById("b").onclick=()=>{n++;jarvis.save({n})};</script>' + '<!-- '.padEnd(120, 'x') + '-->';
assert.deepEqual(checkPage(page), []); assert.ok(checkPage('<script src="https://evil.example/x.js"></script>'.padEnd(300)).some((x) => /outside/.test(x))); assert.ok(checkPage('<script>let a = ;</script>'.padEnd(300)).some((x) => /mistake/.test(x)));
assert.match(await studio.said('build me an app that counts my glasses of water'), /helper/); assert.equal(built.at(-1).topic, 'counts my glasses of water'); const app = await studio.toApp(page, { topic: 'counts my glasses of water' }); assert.equal(app.name, 'Water Log'); const url = opened.at(-1); assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/[\w-]{20,}\/app\/water-log$/);
const outerPage = await fetch(url); assert.equal(outerPage.headers.get('x-frame-options'), 'DENY'); const inside = await fetch(`${url}/page`); assert.match(inside.headers.get('content-security-policy'), /^sandbox allow-scripts(?![^;]*same-origin)[^;]*; default-src 'none'/); assert.match(await inside.text(), /defineProperty\(window,'jarvis'/);
assert.equal((await fetch(url.replace(/\/[\w-]{20,}\//, `/${'x'.repeat(24)}/`))).status, 404); const act = (k, v, h = { 'x-jarvis': '1' }) => fetch(`${url}/do`, { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify({ k, v }) });
assert.equal((await act('save', { n: 3 }, {})).status, 403); await act('save', { n: 3 }); assert.deepEqual((await (await act('load')).json()).v, { n: 3 }); yes = false; assert.match((await (await act('search', 'voice')).json()).no, /did not allow/); yes = true; assert.match((await (await act('ai', 'hello')).json()).no, /did not ask to/); assert.match((await (await act('shell', 'ls')).json()).no, /can’t do that/); await studio.apps.allow(app, 'search', true); assert.ok((await (await act('search', 'voice')).json()).v.length);
await act('error', 'x is not defined'); assert.match(studio.cards().find((c) => c.title === 'Apps').lines[0].sub, /went wrong/); await studio.said('fix my water log app'); assert.match(built.at(-1).brief, /x is not defined/); assert.equal(built.at(-1).appId, 'water-log'); assert.equal(await fs.readFile(built.at(-1).inputs[0], 'utf8'), page);
await studio.toApp(page.replace('<h1>Water', '<h1>Water today'), { topic: 'Water Log', id: 'water-log' }); assert.equal(app.v, 2); assert.match(await (await fetch(`${url}/page`)).text(), /Water today/); assert.match(await studio.said('go back in my water log app'), /back to version 1/); assert.ok(!(await (await fetch(`${url}/page`)).text()).includes('Water today')); assert.deepEqual((await (await act('load')).json()).v, { n: 3 }, 'what he saved stays');
assert.match(await studio.said('export my water log app'), /Desktop/); assert.match(await fs.readFile(path.join(home, 'Desktop', 'Water Log.html'), 'utf8'), /localStorage/); assert.ok(inner(page).indexOf("defineProperty(window,'jarvis'") < inner(page).indexOf('Water Log'), 'the bridge is there before the app');

// ---- assets: real files of each kind
assert.equal(checkFile('a.wav', makeSound({ f: 880, g: 1320 })), null); assert.equal(checkFile('a.wav', wav(Buffer.alloc(9600))), 'silent'); assert.ok(checkFile('a.png', Buffer.alloc(200))); assert.equal(makeMusic({ bpm: 100, bars: 2 }).subarray(0, 4).toString(), 'RIFF'); assert.deepEqual([...makeTexture({ kind: 'rock' }).subarray(1, 4)], [...Buffer.from('PNG')]); for (const bad of ['<script>x</script>', '<path d="M0 0" onclick="x()"/>', '<image href="https://a.b/c"/>', '<foreignObject/>']) assert.throws(() => cleanSvg(`<svg viewBox="0 0 9 9"><path d="M0 0h9"/>${bad}</svg>`), bad);
plan = JSON.stringify({ title: 'Space cats', style: 'flat', colors: ['#112233', '#ffaa00'], images: [{ name: 'ship', what: 'a ship', shape: '1:1' }], icons: [{ name: 'star', what: 'a star' }], sounds: [{ name: 'coin', wave: 'square', f: 880, g: 1320 }], music: [{ name: 'loop', mood: 'epic', bpm: 100 }], textures: [{ name: 'ground', kind: 'rock' }], models: [{ name: 'crate', parts: [{ shape: 'box', size: [1, 1, 1], at: [0, 0, 0], color: '#aa7733' }] }] });
assert.match(await studio.said('make a set of assets for a space game with cats'), /./); const set = await until(async () => (await studio.assets.load())[0]); const files = await fs.readdir(path.join(dir, 'Assets', set.id), { recursive: true }); for (const e of ['.wav', '.png', '.glb', '.html', '.svg', '.jpg']) assert.ok(files.some((f) => f.endsWith(e)), `${e} in ${files}`);
const glb = await fs.readFile(path.join(dir, 'Assets', set.id, files.find((f) => f.endsWith('.glb')))); assert.equal(glb.readUInt32LE(0), 0x46546c67); assert.equal(glb.readUInt32LE(8), glb.length); assert.equal(glb.length % 4, 0); assert.ok(makeModel({ parts: [{ shape: 'sphere', size: [1, 1, 1], at: [0, 0, 0], color: '#fff' }] }).length > 1000);
await fs.mkdir(path.join(home, 'cats', 'ProjectSettings'), { recursive: true }); assert.match(await studio.said(`put the space cats assets in my cats project`), /./); assert.ok((await fs.readdir(path.join(home, 'cats', 'Assets'))).length, 'copied into the Unity folder');

// ---- experiments: measured here, no winner without a clear difference
assert.equal(TASKS.length, 9); assert.ok(share(9, 9).low < 1); assert.equal(compare([1, 2, 3, 2, 1], [1, 2, 3, 2, 1]).clear ?? false, false);
{ const work = await fs.mkdtemp(path.join(home, 'box-')); await fs.writeFile(path.join(work, 'r.cjs'), "let o=[];try{require('fs').readFileSync('/etc/passwd');o.push('read')}catch{o.push('no')}try{require('child_process').execSync('id');o.push('ran')}catch{o.push('no')}console.log(o.join())"); const r = await boxed(path.join(work, 'r.cjs'), { dir: work }); assert.match(r.out, /no,no/, `the box holds: ${r.out} ${r.why}`); await fs.writeFile(path.join(work, 'l.cjs'), 'for(;;){}'); assert.equal((await boxed(path.join(work, 'l.cjs'), { dir: work, timeout: 400 })).ok, false); }
assert.match(await studio.said('compare my AI models'), /./); const ex = await until(async () => (await studio.tests.load())[0], 60_000); assert.match(ex.verdict, /Good/); assert.match(await fs.readFile(ex.file, 'utf8'), /Good/);

// ---- devices: the Python program Jarvis writes, against the real door
const c0 = await studio.said('add a device'); assert.match(c0, /code is \d( \d){5}|on no home network/); assert.ok(studio.devices.on()); const code = studio.devices.pairing(), hub = `http://127.0.0.1:${await studio.devices.start()}`;
assert.equal((await fetch(`${hub}/hello`, { method: 'POST', body: JSON.stringify({ code: '000000', parts: [{ id: 'a', kind: 'light' }] }) })).status, 403); assert.equal((await fetch(`${hub}/hello`, { method: 'POST', headers: { origin: 'https://evil.example' }, body: '{}' })).status, 403, 'a web page is no device');
const py = path.join(home, 'jarvis_pi.py'); await fs.writeFile(py, piCode({ url: hub, code })); const pi = spawn('python3', ['-u', py], { stdio: ['pipe', 'pipe', 'inherit'] }); let out = ''; pi.stdout.on('data', (b) => { out += b; });
try {
  const v = await until(() => studio.devices.list()[0]); assert.equal(v.name, 'My Pi'); assert.equal(studio.devices.pairing(), null, 'a code works once'); await until(() => out.includes('connected')); await until(() => v.values.temp !== undefined); assert.match(await studio.said('what is the Pi temperature'), /Pi temperature: \d/);
  assert.match(await studio.said('show hello Inbal on my Pi screen'), /on the display/); await until(() => out.includes('JARVIS: hello Inbal')); assert.match(await studio.said('when I press Pi button, play Jarvis Tech'), /When you press/); pi.stdin.write('\n'); await until(() => did.length); assert.equal(did[0], 'play Jarvis Tech');
  const old = await fetch(`${hub}/state`, { method: 'POST', headers: { 'x-device': v.id, 'x-count': '1', 'x-sign': 'a'.repeat(64) }, body: '{}' }); assert.equal(old.status, 401); v.parts.push(...readParts([{ id: 'door', kind: 'lock', name: 'Door' }])); yes = false; assert.match(await studio.said('set the door to open'), /left it alone/); yes = true; assert.equal(readParts([{ id: 'x', kind: 'laser' }])[0].careful, true, 'an unknown kind is careful');
  assert.match(await studio.said('make the code for my ESP32'), /jarvis_esp32/); const ino = await fs.readFile(path.join(home, 'Desktop', 'jarvis_esp32', 'jarvis_esp32.ino'), 'utf8'); assert.equal((ino.match(/[{(]/g)).length, (ino.match(/[})]/g)).length); assert.ok(espCode({ url: 'u', code: '1' }).includes('YOUR WIFI NAME'));
} finally { pi.kill(); }
assert.match(await studio.button(`device:drop:${studio.devices.list()[0].id}`, '', 'mac'), /removed/); await studio.said('turn off the device hub'); assert.equal(studio.devices.on(), false);

// ---- the lens
eyesOn = true; const boxes = (l) => async () => Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(l) }] } }] });
google = boxes([{ box_2d: [100, 200, 300, 400], label: 'ESP32', sure: 'high' }, { box_2d: [500, 500, 700, 700], label: 'not sure', sure: 'low' }, { box_2d: [900, 900, 100, 100], label: 'broken', sure: 'high' }]);
assert.match(await studio.said('identify these components'), /I see ESP32\. One thing I’m not sure about/); assert.equal(studio.marks().list.length, 2); assert.ok(Math.abs(studio.marks().list[0].x - 0.2) < 1e-9); assert.equal(readMarks([{ box_2d: [0, 0, 1200, 10], label: 'x' }]).length, 0); await studio.said('hide the boxes'); assert.equal(studio.marks().list.length, 0);
google = boxes({ seen: true, what: 'yellow meter', place: 'on the shelf by the window' }); assert.match(await studio.said('remember where I put my multimeter'), /by the window/); eyesOn = false; clock += 36e5; assert.match(await studio.said('where is my multimeter'), /1 hours ago|60 minutes ago/); assert.equal(studio.said('where is my wallet'), null); assert.equal(parseLens('show me the resistor'), null, 'without the camera it is not the lens');

// ---- the screen, and the iPhone's pages
for (const from of ['mac', 'phone']) { const cs = moreCards('studio', { studio: studio.cards(from) }); assert.deepEqual(cs.map((c) => c.title), ['Radio', 'Search', 'Apps', 'Assets', 'Experiments', 'Devices', 'Lens', 'What I read for you']); assert.ok(offered(cs).size > 15); assert.doesNotThrow(() => JSON.stringify(cs)); }
assert.ok(!offered(studio.cards('phone')).has('app:open:water-log'), 'the iPhone does not open windows on the Mac');
const srv = http.createServer((q, r) => { void studio.serve(q, r, new URL(q.url, 'http://x').pathname, q.headers['x-ok'] === '1').then((x) => { if (!x) { r.writeHead(404); r.end('other'); } }); }); await new Promise((r) => { srv.listen(0, '127.0.0.1', r); }); const at = `http://127.0.0.1:${srv.address().port}`, ok = { headers: { 'x-ok': '1' } };
assert.equal((await fetch(`${at}/radio`)).status, 404, 'only a paired iPhone'); const radioPage = await (await fetch(`${at}/radio`, ok)).text(), wavAt = /\/radio\/[\da-f]{10}\/0\.wav/.exec(radioPage)[0]; const piece = await fetch(`${at}${wavAt}`, { headers: { 'x-ok': '1', range: 'bytes=0-3' } }); assert.equal(piece.status, 206); assert.equal(await piece.text(), 'RIFF'); assert.equal((await fetch(`${at}/radio/../../etc/passwd`, ok)).status, 404); assert.match(await (await fetch(`${at}/apps`, ok)).text(), /\/app\/water-log/); assert.match(await (await fetch(`${at}/app/water-log`, ok)).text(), /Back/i); assert.equal((await fetch(`${at}/products/x`, ok)).status, 404); srv.close();

// ---- one picture for something else: the day's limit holds, and the free service is not hurried
{ const waits = []; let t = 1e12; const p = createPictures({ dir, keys: async () => [], now: () => t, fetchImpl: async () => new Response(Buffer.alloc(3000, 1), { headers: { 'content-type': 'image/jpeg' } }) }); const w = { wait: async (ms) => { waits.push(ms); t += ms; } }; assert.equal((await p.raw('a', null, w)).by, 'Pollinations'); await p.raw('b', null, w); assert.deepEqual(waits, [46_000]); for (let i = 0; i < 40; i++) await p.raw('c', null, w); assert.equal((await p.raw('d', null, w)).why, 'day'); }
studio.apps.close(); studio.devices.stop(); await fs.rm(home, { recursive: true, force: true }); console.log('studio ok'); void execFileSync; process.exit(0);
