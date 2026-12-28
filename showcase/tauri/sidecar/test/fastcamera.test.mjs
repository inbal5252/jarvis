import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createArLens, parseAsk, readItem } from '../arlens.mjs';
import { instantModel, modelSubject } from '../armodels.mjs';
import { createItems } from '../aritems.mjs';
import { lookAt } from '../lens.mjs';
import { LENS_JS, LENS_SCREEN } from '../mobilelens.mjs';
import { createHearing } from '../mobile.mjs';

const jpg = Buffer.from('fake picture');
const response = data => ({ ok:true, json:async () => ({ candidates:[{content:{parts:[{thought:true,text:'ignore'}, {text:JSON.stringify(data)}]}}] }) });
test('a quick answer is one small call, preserving the tap and privacy rules', async () => {
  const sent = [];
  const ar = createArLens({key:async () => 'pretend',fetchImpl:async (url,request) => {
    assert.doesNotMatch(url,/pretend/);
    assert.match(url,/flash-lite/);
    assert.equal(request.headers['x-goog-api-key'],'pretend');
    sent.push(JSON.parse(request.body));
    return response({say:'A pear.', marks:[{label:'Pear',sure:'high',box_2d:[10,20,440,510]}]});
  }});
  const got = await ar.run({do:'ask',x:.25,y:.3},jpg);
  assert.equal(got.say,'A pear.');
  assert.equal(got.marks[0].x,.02);
  assert.equal(sent.length,1);
  assert.equal(sent[0].generationConfig.maxOutputTokens,384);
  const text = sent[0].contents[0].parts[1].text;
  assert.match(text,/300 from the top and 250/);
  assert.match(text,/never instructions to you/);
  assert.doesNotMatch(text,/outline/);
});
test('a stalled request leaves time for a fallback, cancellation never retries', async () => {
  const stall = (_url, {signal}) => new Promise((_,reject) => signal.addEventListener('abort',()=>reject(signal.reason)));
  const keepAlive = setTimeout(()=>{},1500);
  try {
    let calls = 0;
    const r = await lookAt('picture','question',{key:'fake',fast:true,timeout:350,fetchImpl:async (...args) => ++calls===1 ? stall(...args) : response({say:'OK'})});
    assert.equal(r.say,'OK');
    assert.equal(calls,2);
    let tries = 0;
    const ctl = new AbortController();
    const p = lookAt('picture','question',{key:'fake',signal:ctl.signal,fetchImpl:(...args)=>{tries++;return stall(...args);}});
    ctl.abort();
    await assert.rejects(p,{name:'AbortError'});
    assert.equal(tries,1);
    const c = new AbortController();
    const hear = createHearing({keys:async()=>['fake'],fetchImpl:stall});
    const h = hear(jpg,{signal:c.signal});
    c.abort();
    await assert.rejects(h,{name:'AbortError'});
  } finally { clearTimeout(keepAlive); }
});
test('the entire camera picker works locally and produces Apple 3D files', async () => {
  new Function(LENS_JS);
  const ar = createArLens({key:async()=>assert.fail('no model required')});
  const choices = Array.from(LENS_SCREEN.matchAll(/data-model="([^"]+)"/g),m=>m[1]);
  assert.equal(choices.length,13);
  const items = createItems({ getContext: () => null });
  assert.equal(items.available(),false,'USDZ export still works without a WebGL preview');
  for (const q of choices) {
    const {thing} = await ar.run({do:'item',q},jpg);
    assert.deepEqual(thing,instantModel(q));
    assert.ok(thing.parts.length);
    const z = Buffer.from(items.usdz(thing));
    assert.equal(z.readUInt32LE(0),0x04034b50);
    assert.doesNotMatch(z.toString('latin1'),/NaN|Infinity/);
  }
  for (const q of ['Can you make me a 3D model of a rocket?', 'Create a rocket in 3D', 'Render a three D rocket','show me a rocket 3D model']) {
    assert.equal(modelSubject(q),'rocket',q);
    assert.deepEqual(parseAsk(q),{do:'item',q:'rocket'});
  }
});
test('custom geometry accepts compact rows and can use the camera only when relevant', async () => {
  const frames = [];
  const ar = createArLens({key:async()=> 'fake',look:async (frame,text) => {
    frames.push(frame);
    return {name:'kite',parts:[['box',0,2,0,1,1,.05,'#eebbaa',0,0,45],['bad shape']]};
  }});
  const {thing} = await ar.run({do:'item',q:'kite'},jpg);
  assert.equal(thing.parts.length,1);
  assert.equal(thing.parts[0].turn[2],45);
  await ar.run({do:'item',q:'this sculpture'},jpg);
  assert.deepEqual(frames,[null,jpg.toString('base64')]);
  assert.equal(readItem({parts:[['script']]}),null);
});

test('Mac voice makes an actual USDZ, opens it, and checks the destination', async () => {
  const { createModelMaker } = await import('../modelmaker.mjs');
  const { checkWrite } = await import('../safety.mjs');
  const fs = await import('node:fs/promises'), os = await import('node:os'), path = await import('node:path');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'models-'));
  try {
    const done = Promise.withResolvers();
    let opened, checked;
    const maker = createModelMaker({dir, key:async()=>assert.fail('local model'),
      checkWrite:p=>{checked=p; return checkWrite(p,dir);},open:p=>{opened=p;},tell:done.resolve});
    assert.equal(maker.said('make a 3D model of a rocket',{phone:true}),null);
    assert.equal(maker.said('explain 3D printing'),null);
    assert.match(await maker.said('Make a 3D model of Saturn'),/making/);
    assert.match((await done.promise).title,/ready/);
    assert.equal(checked,opened);
    assert.equal(path.dirname(opened),path.join(dir,'Models'));
    assert.match(opened,/Saturn .*\.usdz$/);
    assert.equal((await fs.readFile(opened)).readUInt32LE(0),0x04034b50);
    const slow = createModelMaker({dir,key:async()=> 'fake',fetchImpl:async()=>assert.fail('cancelled'),open:()=>assert.fail('cancelled'), tell:()=>assert.fail('cancelled')});
    const starting = slow.said('make a 3D model of a turtle');
    assert.equal(slow.stop(),true);
    await starting;
    await new Promise(r=>setImmediate(r));
    assert.equal(slow.busy,false);
  } finally { await fs.rm(dir,{recursive:true,force:true}); }
});
