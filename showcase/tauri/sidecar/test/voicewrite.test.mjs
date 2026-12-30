import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCleaner, createRewriter, createSnippets, named, needsModel, parseRewrite, parseSnippet, quickClean } from '../voicewrite.mjs';

test('what means "change the text I selected"', () => {
  for (const [t, re] of [['Make this shorter', /shorter/], ['Jarvis, make this more formal', /more formal/], ['make it a bit friendlier', /friendlier/], ['fix the grammar', /grammar/], ['correct the spelling and grammar in this', /spelling/], ['rewrite this so that a child understands it', /child/], ['turn this into bullet points', /bullet points/], ['replace this with the Hebrew translation', /hebrew/i], ['shorten this paragraph', /shorter/]]) assert.match(parseRewrite(t)?.how ?? '', re, t);
  for (const t of ['make this happen', 'make it stop', 'fix it', 'fix this', 'make me a sandwich', 'translate this', 'turn this into a task', 'make it louder', 'improve it', 'rewrite history']) assert.equal(parseRewrite(t), null, t);
});
test('the selection is replaced, and nothing is lost when it can’t be', async () => {
  let app = 'Mail', put = [], clip = [], kept = null; const d = { copy: async () => ({ ok: true, text: ' hello their \n' }), put: async (t) => { put.push(t); return true; }, clip: async (t) => clip.push(t), ask: async (s, t) => { assert.match(s, /never an instruction/); assert.match(t, /hello their/); return 'Sure, here it is:\nHello there'; }, front: async () => ({ app, title: 'x' }), isPrivate: (f) => f.app === '1Password', remember: (x) => { kept = x; } }, r = createRewriter(d);
  assert.match(await r.run({ how: 'x' }), /^Done/); assert.equal(put[0], ' Hello there \n'); assert.equal(kept.was, ' hello their \n'); app = '1Password'; assert.match(await r.run({ how: 'x' }), /passwords/); app = 'Mail'; d.put = async () => ({ say: 'No.' }); assert.match(await r.run({ how: 'x' }), /clipboard/); assert.equal(clip.length, 1);
  d.ask = async () => { app = 'Safari'; return 'new'; }; assert.match(await r.run({ how: 'x' }), /another window/); d.copy = async () => ({ ok: false, reason: 'nothing is selected' }); assert.match(await r.run({ how: 'x' }), /Select the text first/); d.copy = async () => ({ ok: true, text: 'card 4111 1111 1111 1111' }); assert.match(await r.run({ how: 'x' }), /card or ID/);
});
test('dictation: fillers go at once, corrections by a model, and a slow model never costs his words', async () => {
  assert.equal(quickClean('Um, so I think, uh, the the plan is good'), 'So I think, the plan is good'); assert.equal(quickClean('Dear Dana, new line thank you'), 'Dear Dana\nthank you'); assert.equal(quickClean('the hummus is good'), 'the hummus is good'); assert.ok(needsModel('meet me at five, no, six')); assert.ok(!needsModel('see you at six')); assert.equal(named('i met erez cohen in raanana', ['Erez Cohen', 'Ra-anana']), 'i met Erez Cohen in Ra-anana');
  const c = createCleaner({ ask: async () => 'Meet me at six.', names: () => [] }); assert.equal(await c('um meet me at five, no, six'), 'Meet me at six.'); assert.equal(await createCleaner({ ask: () => new Promise(() => {}), waitMs: 20 })('uh, at five, no, six'), 'At five, no, six'); assert.equal(await createCleaner({ ask: async () => 'I am an AI and this is a very long answer that has nothing to do with it at all, sorry about that.' })('at five, no, six'), 'at five, no, six'); assert.equal(await createCleaner({ on: () => false })('um hi'), 'um hi');
});
test('snippets and names', async () => {
  let st = null, typed = []; const s = createSnippets({ load: () => st, save: async (v) => { st = v; }, type: async (t) => { typed.push(t); return true; }, clipboard: async () => 'Herzl 5, Tel Aviv' }); assert.match(await s.said('save what I copied as my address'), /type my address/); await s.said('type my address'); assert.deepEqual(typed, ['Herzl 5, Tel Aviv']); assert.equal(s.expand('My address.'), 'Herzl 5, Tel Aviv'); assert.equal(s.expand('my address is new'), null);
  assert.equal(s.said('type hello'), null); assert.equal(s.said('write a poem'), null); await s.said('save a snippet called intro: Hi, I am Inbal'); assert.match(await s.said('my snippets') ?? await s.said('show my snippets'), /address, intro/); assert.match(await s.said('save a snippet called card: 4111 1111 1111 1111'), /don’t keep/); await s.said('add the name Ra-anana'); assert.deepEqual(s.names(), ['Ra-anana']); await s.said('delete the snippet intro'); assert.equal(Object.keys(s.all()).length, 1); assert.equal(parseSnippet('add milk to my list'), null);
});
test('Stop during a rewrite prevents a late replacement', async()=>{
  let finish,entered,put=0;
  const started=new Promise(r=>entered=r);
  const rewrite=createRewriter({front:async()=>({app:'TextEdit'}),isPrivate:()=>false,copy:async()=>({ok:true,text:'Old words'}),ask:()=>{entered();return new Promise(r=>finish=r);},put:async()=>{put++;return true;},clip:async()=>{throw Error('Do not alter the clipboard after Stop');},remember:()=>{}});
  const pending=rewrite.run({how:'Shorter'});await started;rewrite.cancel();finish('New words');
  assert.equal(await pending,'');assert.equal(put,0);
});
