import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseVideo, createVideoEditor } from '../videoeditor.mjs';
import { motionArt, renderMotion } from '../motion.mjs';
import { checkWrite } from '../safety.mjs';
import { ff, hasTools, probe } from '../videotools.mjs';

test('motion graphics requests are separate from editing clips', async () => {
  const p = parseVideo('Jarvis, make me a silent 12-second vertical pulse motion graphics video saying “One” then “Two”');
  assert.deepEqual(p,{do:'motion',lines:['One','Two'],theme:'pulse',shape:'tall',seconds:12,sound:false,about:false});
  assert.equal(parseVideo('make a motion graphics video about tides').about,true);
  assert.deepEqual(parseVideo('make a minimal square animated intro titled Hello').lines,['Hello']);
  assert.equal(parseVideo('stop the animation').do,'stop');
  assert.equal(parseVideo('make me a ten second motion graphics video about Saturn').seconds,10);
  assert.equal(parseVideo('make a list of motion graphics styles'),null);
  assert.equal(parseVideo('How do I make a motion graphics video?'),null);
  const art = await motionArt({...p,seconds:4,lines:['One{\\p1}\nDialogue: fail']});
  assert.doesNotMatch(art,/One\{|\nDialogue: fail/);
  const text = art.split('\n').filter(l=>l.startsWith('Dialogue: 2,')).slice(0,3).map(l=>l.split('}').at(-1)).join(' ');
  assert.equal(text,'One p1 Dialogue: fail');
  await assert.rejects(renderMotion(p,{dir:'/tmp',checkWrite:()=>({level:'block'})}),/can’t save/);
});
test('clip-free MP4 plays, changes over time, appears in Studio and needs no key', {timeout:60000, skip:!hasTools()}, async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'motion-'));
  try {
    let state, opened;
    const done = Promise.withResolvers();
    const e = createVideoEditor({
      dir,load:()=>state,save:async s=>{state=s;},open:f=>{opened=f;},tell:done.resolve,
      key:async()=>assert.fail('quoted text stays local'),checkWrite:f=>checkWrite(f,dir),
    });
    assert.ok(e.cards().some(c=>c.title==='Motion graphics'));
    const q = 'Make a square 4 second motion graphics video titled “Lift off”';
    assert.match(await e.said(q,{phone:true}),/Mac only/);
    assert.match(await e.said(q),/4-second/);
    const message = await done.promise;
    assert.equal(message.title,'Your motion graphics video is ready',message.body);
    assert.equal(state.edits[0].file,opened);
    assert.equal(e.done()[0].lines[0].text,'Lift off');
    const m = await probe(opened);
    assert.deepEqual([m.w,m.h,m.sound,m.fps],[1080,1080,true,30]);
    const frame = t=>ff(['-ss',t,'-i',opened,'-frames:v','1','-vf','scale=128:128','-pix_fmt','rgb24','-f','rawvideo','-']);
    assert.notDeepEqual(await frame('1'),await frame('2'));
    assert.match(await e.said(q),/4-second/);
    assert.equal(e.stop(),true);
    for (let i=0; i<100 && e.busy;i++) await new Promise(r=>setTimeout(r,25));
    assert.equal(e.busy,null);
    assert.deepEqual(await fs.readdir(dir),[path.basename(opened)]);
  } finally {await fs.rm(dir,{recursive:true,force:true});}
});
