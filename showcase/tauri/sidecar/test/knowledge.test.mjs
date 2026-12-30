// Knowledge base: remember/forget/search (keyword, semantic with a fake embed, fallback), workspace scope, folder indexing, key hygiene.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'roamies-know-test-'));
process.env.HOME = TMP; process.env.USERPROFILE = TMP; process.env.ROAMIES_DATA_DIR = TMP;
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
const { createKnowledge, createGeminiEmbed } = await import('../knowledge.mjs');

// Fake embedding: one axis per concept, synonyms share an axis.
const CONCEPTS = [['dog', 'puppy', 'canine'], ['car', 'vehicle', 'automobile'], ['tax', 'invoice', 'receipt'], ['music', 'song']];
const embed = async (texts) => texts.map((t) => CONCEPTS.map((g) => g.reduce((n, w) => n + (String(t).toLowerCase().includes(w) ? 1 : 0), 0)));
const dirOf = (n) => path.join(TMP, n);
const mk = (n, over = {}) => createKnowledge({ dir: dirOf(n), embed, now: () => 1000, ...over });

// keyword
{
  const k = mk('a');
  await k.remember({ text: 'My puppy is called Rex', source: 'user' }, { workspaceId: 'everyday' });
  await k.remember({ text: 'The car needs an oil change', source: 'user' }, { workspaceId: 'everyday' });
  const r = await k.search('oil', { mode: 'keyword' });
  assert.equal(r.length, 1); assert.match(r[0].text, /oil change/); assert.equal(r[0].source, 'user'); assert.ok(r[0].id);
  assert.equal((await k.search('giraffe', { mode: 'keyword' })).length, 0);
  // semantic: "canine" finds the puppy note by meaning, no shared word
  const s = await k.search('canine', { mode: 'semantic' });
  assert.equal(s[0].text, 'My puppy is called Rex'); assert.equal(s.mode, 'semantic');
  const auto = await k.search('vehicle', { mode: 'auto' });
  assert.match(auto[0].text, /car needs/);
}
// fallback with a note
{
  const k = mk('b', { embed: async () => { throw new Error('rate limited'); } });
  await k.remember({ text: 'Lunch with Dana on Friday', source: 'user' }, {});
  const r = await k.search('Dana', { mode: 'semantic' });
  assert.equal(r.length, 1); assert.equal(r.mode, 'keyword'); assert.match(r.note, /keyword/i);
  const none = createKnowledge({ dir: dirOf('b2'), embed: null, now: () => 1 });
  await none.remember({ text: 'Plain note', source: 'user' }, {});
  const r2 = await none.search('plain', { mode: 'auto' });
  assert.equal(r2.length, 1); assert.equal(r2.mode, 'keyword');
}
// nothing stored without an explicit remember
{
  const k = mk('c');
  await k.search('anything', { mode: 'auto' });
  await k.search('anything', { mode: 'keyword' });
  assert.ok(!fs.existsSync(path.join(dirOf('c'), 'knowledge.jsonl')) || fs.readFileSync(path.join(dirOf('c'), 'knowledge.jsonl'), 'utf8').trim() === '');
  await assert.rejects(k.remember({ text: '  ', source: 'user' }, {}), /nothing/i);
}
// forget removes the item and its embedding, across a reload
{
  const k = mk('d');
  const id = await k.remember({ text: 'Secret garden plan, canine free', source: 'user' }, {});
  assert.ok(fs.readFileSync(path.join(dirOf('d'), 'embeddings.jsonl'), 'utf8').includes(id));
  assert.equal(await k.forget(id), true);
  assert.equal(await k.forget(id), false);
  assert.ok(!fs.readFileSync(path.join(dirOf('d'), 'embeddings.jsonl'), 'utf8').includes(id));
  assert.equal((await mk('d').search('garden', { mode: 'keyword' })).length, 0);
}
// workspace scope
{
  const k = mk('e');
  await k.remember({ text: 'Alpha project deadline is May', source: 'user' }, { workspaceId: 'coding' });
  await k.remember({ text: 'Alpha general note', source: 'user' }, { workspaceId: 'everyday' });
  const inCoding = await k.search('alpha', { mode: 'keyword', workspaceId: 'coding' });
  assert.equal(inCoding.length, 2);
  const inResearch = await k.search('alpha', { mode: 'keyword', workspaceId: 'research' });
  assert.deepEqual(inResearch.map((h) => h.text), ['Alpha general note']);
  assert.equal((await k.search('alpha', { mode: 'semantic', workspaceId: 'research' })).length <= 1, true);
}
// indexFolder
{
  const root = path.join(TMP, 'docs'); fs.mkdirSync(path.join(root, 'node_modules/x'), { recursive: true }); fs.mkdirSync(path.join(root, '.hidden'), { recursive: true }); fs.mkdirSync(path.join(root, '.ssh'), { recursive: true });
  fs.writeFileSync(path.join(root, 'notes.md'), 'The tax invoice for the automobile is in the blue folder.');
  fs.writeFileSync(path.join(root, '.dotfile.txt'), 'dot secret');
  fs.writeFileSync(path.join(root, '.hidden/a.txt'), 'hidden dir text');
  fs.writeFileSync(path.join(root, 'node_modules/x/i.js'), 'module text');
  fs.writeFileSync(path.join(root, '.ssh/id_rsa'), 'ZQXPRIVMARKER');
  fs.writeFileSync(path.join(root, 'passwords.txt'), 'hunter2');
  fs.writeFileSync(path.join(root, '.env'), 'X=1');
  fs.writeFileSync(path.join(root, 'cert.pem'), 'pem');
  fs.writeFileSync(path.join(root, 'key.txt'), 'AIzaSyA1234567890123456789012345678901234');
  fs.writeFileSync(path.join(root, 'big.txt'), 'x'.repeat(3000));
  fs.writeFileSync(path.join(root, 'bin.dat'), Buffer.from([1, 2, 0, 3, 4, 0, 5]));
  const k = mk('f');
  const r = await k.indexFolder(root, { maxBytes: 2000 });
  assert.equal(r.indexed, 1); assert.ok(r.skipped >= 8, `skipped ${r.skipped}`);
  const hits = await k.search('notes', { mode: 'keyword' });
  assert.equal(hits.length, 1); assert.match(hits[0].source, /notes\.md$/);
  for (const w of ['dot secret', 'module text', 'hunter2', 'ZQXPRIVMARKER', 'AIza', 'hidden dir']) assert.equal((await k.search(w, { mode: 'keyword' })).length, 0, w);
  // re-index replaces, not duplicates
  await k.indexFolder(root, { maxBytes: 2000 });
  assert.equal((await k.search('tax', { mode: 'keyword' })).length, 1);
  // maxFiles cap
  const many = path.join(TMP, 'many'); fs.mkdirSync(many);
  for (let i = 0; i < 10; i++) fs.writeFileSync(path.join(many, `f${i}.txt`), `file number ${i}`);
  assert.equal((await mk('g').indexFolder(many, { maxFiles: 3 })).indexed, 3);
  // a BLOCK folder is refused outright
  await assert.rejects(mk('h').indexFolder(path.join(TMP, '.ssh')), /ssh|protected|never/i);
}
// key never in URL or log
{
  const KEY = 'AIzaSyFAKEKEY0123456789012345678901234';
  const calls = [], logs = [];
  const orig = console.error; console.error = (...a) => logs.push(a.join(' '));
  const fetchImpl = async (url, init) => { calls.push({ url: String(url), init }); return { ok: true, status: 200, json: async () => ({ embeddings: JSON.parse(init.body).requests.map(() => ({ values: [1, 0] })) }) }; };
  const e = createGeminiEmbed({ getKey: async () => KEY, fetchImpl });
  assert.deepEqual(await e(['a', 'b']), [[1, 0], [1, 0]]);
  assert.equal(calls[0].init.headers['x-goog-api-key'], KEY);
  assert.ok(!calls[0].url.includes(KEY) && !calls[0].url.includes('key='), 'key not in URL');
  assert.ok(!String(calls[0].init.body).includes(KEY));
  // failures say what happened without the key
  await assert.rejects(createGeminiEmbed({ getKey: async () => null, fetchImpl })(['a']), /no (gemini )?key/i);
  const limited = createGeminiEmbed({ getKey: async () => KEY, fetchImpl: async () => ({ ok: false, status: 429, json: async () => ({}) }) });
  await assert.rejects(limited(['a']), (err) => /rate/i.test(err.message) && !err.message.includes(KEY));
  console.error = orig;
  assert.ok(!logs.join('\n').includes(KEY));
}
// indexFolder stays inside the real home folder
{
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'roamies-outside-'));
  process.on('exit', () => fs.rmSync(outside, { recursive: true, force: true }));
  fs.writeFileSync(path.join(outside, 'o.txt'), 'outside the home folder');
  fs.symlinkSync(outside, path.join(TMP, 'linkout'));
  const k = mk('s');
  await assert.rejects(k.indexFolder(path.join(TMP, 'linkout')), /home folder/);
  await assert.rejects(k.indexFolder(path.join(TMP, 'docs', '..', '..')), /./); // .. up and out
  await assert.rejects(k.indexFolder(outside), /home folder/);
  assert.equal((await k.search('outside', { mode: 'keyword' })).length, 0);
  // a symlinked file or folder inside the root pointing out is skipped
  const root = path.join(TMP, 'withlinks'); fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, 'in.txt', ), 'inside text');
  fs.symlinkSync(path.join(outside, 'o.txt'), path.join(root, 'l.txt'));
  fs.symlinkSync(outside, path.join(root, 'ldir'));
  assert.equal((await k.indexFolder(root)).indexed, 1);
  assert.equal((await k.search('outside', { mode: 'keyword' })).length, 0);
}
// crash safety: items and embeddings never leave the user stuck
{
  const k = mk('t');
  const id = await k.remember({ text: 'puppy photos album', source: 'user' }, {});
  const items = path.join(dirOf('t'), 'knowledge.jsonl'), vecsF = path.join(dirOf('t'), 'embeddings.jsonl');
  // crash after the item file was rewritten but before the embeddings were: the orphan embedding is dropped on load
  fs.writeFileSync(items, '');
  assert.equal((await mk('t').search('puppy', { mode: 'semantic' })).length, 0);
  assert.ok(!fs.readFileSync(vecsF, 'utf8').includes(id), 'orphan embedding cleaned');
  // crash before an embedding was written: the item is still found by keyword and embedded again by a meaning search
  const k2 = mk('t2');
  await k2.remember({ text: 'canine training notes', source: 'user' }, {});
  fs.writeFileSync(path.join(dirOf('t2'), 'embeddings.jsonl'), '');
  const r = await mk('t2').search('puppy', { mode: 'semantic' });
  assert.equal(r.length, 1); assert.equal(r.mode, 'semantic');
  assert.ok(fs.readFileSync(path.join(dirOf('t2'), 'embeddings.jsonl'), 'utf8').length > 0, 're-embedded');
  // no temp files left behind, and the files stay private
  assert.deepEqual(fs.readdirSync(dirOf('t2')).filter((n) => n.endsWith('.tmp')), []);
  await mk('t2').forget((await mk('t2').search('canine', { mode: 'keyword' }))[0].id);
  assert.equal(fs.statSync(path.join(dirOf('t2'), 'knowledge.jsonl')).mode & 0o777, 0o600);
}
// hard caps: an honest refusal, nothing grows
{
  const k = mk('u', { maxItems: 2 });
  assert.equal(typeof await k.remember({ text: 'one', source: 'user' }, {}), 'string');
  assert.equal(typeof await k.remember({ text: 'two', source: 'user' }, {}), 'string');
  const no = await k.remember({ text: 'three', source: 'user' }, {});
  assert.equal(no.ok, false); assert.match(no.reason, /full/);
  assert.equal((await k.search('three', { mode: 'keyword' })).length, 0);
  const root = path.join(TMP, 'capdir'); fs.mkdirSync(root);
  for (const n of ['a', 'b', 'c']) fs.writeFileSync(path.join(root, `${n}.txt`), `note ${n}`);
  const r = await mk('u2', { maxItems: 2 }).indexFolder(root);
  assert.equal(r.ok, false); assert.match(r.reason, /full/); assert.equal(r.indexed, 0);
  assert.equal((await mk('u2').search('note', { mode: 'keyword' })).length, 0);
  const big = mk('u3', { maxBytes: 200 });
  assert.equal((await big.remember({ text: 'x'.repeat(300), source: 'user' }, {})).ok, false);
  assert.match((await big.remember({ text: 'x'.repeat(300), source: 'user' }, {})).reason, /too big/);
}
// "Noted" never waits for the internet: a slow embedding goes on in the background, and is left out when the note was forgotten meanwhile
{
  let go; const k = mk('slow', { embed: () => new Promise((r) => { go = () => r([[1, 0]]); }) }), t0 = Date.now(), id = await k.remember({ text: 'the gym closes at nine', source: 'note' }); assert.ok(typeof id === 'string'); assert.ok(Date.now() - t0 < 1500, 'answered at once');
  assert.equal((await k.list({ source: 'note' })).length, 1); await k.forget(id); go(); await new Promise((r) => setTimeout(r, 30)); assert.ok(!fs.existsSync(path.join(dirOf('slow'), 'embeddings.jsonl')) || !fs.readFileSync(path.join(dirOf('slow'), 'embeddings.jsonl'), 'utf8').includes(id));
}
console.log('knowledge ok');

// A note typed in the local editor never sends its text for embeddings.
{let called=0;const k=mk('local-note',{embed:async()=>{called++;return [[1]];}});
const id=await k.remember({text:'Offline note',source:'note'},{localOnly:true});
assert.equal(called,0);assert.equal((await k.list({source:'note'}))[0].id,id);}

{const calls=[],k=mk('private-long-note',{embed:async texts=>{calls.push(...texts);return texts.map(()=>[1]);}});
const text='A long private note. '.repeat(600);const id=await k.remember({text,source:'note'},{localOnly:true});
assert.equal((await k.list({source:'note'}))[0].text,text.trim());await k.search('private',{mode:'semantic'});assert.ok(!calls.some(t=>t.includes('A long private note')));
const limited=createKnowledge({dir:dirOf('full-edit'),maxBytes:200,embed:null});await limited.remember({id:'one',text:'Original',source:'note'},{localOnly:true});
assert.equal((await limited.remember({id:'one',text:'x'.repeat(1000),source:'note'},{localOnly:true})).ok,false);assert.equal((await limited.list())[0].text,'Original');}
