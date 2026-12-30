import assert from 'node:assert/strict';
import { test } from 'node:test';
import os from 'node:os';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createBuilder, parseBuild, renderBuild, composeBuild } from '../builder.mjs';
import { createGoalMode, parseGoalMode } from '../goalmode.mjs';
import { createLiveGuide } from '../liveguide.mjs';
import { createArLens } from '../arlens.mjs';
import { createCoach } from '../coach.mjs';
import { createApps, checkPage } from '../applibrary.mjs';
import { checkWrite, checkRead } from '../safety.mjs';
import { LENS_JS } from '../mobilelens.mjs';

const data={title:'Garden',intro:'Grow herbs.',sections:[{title:'Mint',body:'Keep it in a pot.'},{title:'Basil',body:'Try a sheltered spot.'}]};
async function rig(t) {
  let s={};
  const dir=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'jarvis-modes-')));
  const apps=createApps({dir:path.join(dir,'Library'),open:()=>{}});
  t.after(async()=>{apps.close();await fs.rm(dir,{recursive:true,force:true});});
  const messages=[],opened=[];
  return {dir,apps,checkWrite:f=>checkWrite(f,dir),checkRead:f=>checkRead(f,dir),messages,opened,
    may:()=>true,tell:m=>messages.push(m),open:f=>opened.push(f),load:()=>s,save:async v=>{s=v;},changed(){},local:async()=>data};
}
const settle=async predicate=>{for(let i=0;i<100&&!predicate();i++)await new Promise(r=>setTimeout(r,5));assert.ok(predicate());};

test('plain requests, time budgets and older routes do not conflict',()=>{
  assert.equal(parseGoalMode('keep working on the plan until Friday'),null);
  assert.equal(parseGoalMode('Goal mode for three hours, write a story').duration,180);
  assert.equal(parseGoalMode('work on my plan for 2 hours').goal,'my plan');
  assert.equal(parseGoalMode('Goal mode, build a website').duration,120);
  assert.equal(parseBuild('make a motion graphics video about a website'),null);
  assert.equal(parseBuild('create a presentation on moss').kind,'presentation');
  assert.equal(parseBuild('Jarvis, build me an app to track ideas').brief,'track ideas');
  assert.equal(parseBuild('build a landing page for bikes').kind,'website');
  assert.equal(parseBuild('open the website'),null);
});

test('a multi-hour goal checkpoints work, fills a review gap, reports once and opens its file',async t=>{
  let now=0,reviews=0;
  const d=await rig(t);
  Object.assign(d,{now:()=>now,local:async(mode,prompt)=>{
    if(mode==='plan')return {tasks:['draft','examples']};
    if(mode==='review')return {summary:'A draft and examples.',finished:++reviews>1,gap:'FAQ'};
    assert.equal(mode,'write');return {text:prompt.match(/deliverable: (.*?)\./)[1]+' text'};
  }});
  const g=createGoalMode(d);
  await g.run(parseGoalMode('goal mode for 3 hours, explain plants'));
  await settle(()=>d.load().goalMode?.todo);
  for(let i=0;i<7&&g.busy;i++){now+=21*60000;await g.tick();}
  assert.equal(g.busy,false);
  assert.equal(d.messages.length,1);
  assert.equal(d.load().goalMode.state,'finished');
  assert.ok(now>2*3600000);
  await g.run({op:'report'});
  assert.match(await fs.readFile(d.opened[0],'utf8'),/draft text[\s\S]*examples text[\s\S]*FAQ text/);
  await g.tick();assert.equal(d.messages.length,1);
});
test('pause cancels, persists, resumes with remaining budget after restart and stops on deadline',async t=>{
  const d=await rig(t);let now=0,signal;
  d.now=()=>now;
  d.local=(_,__,s)=>new Promise((resolve,reject)=>{signal=s;s.addEventListener('abort',()=>reject(s.reason));});
  const a=createGoalMode(d);
  await a.run(parseGoalMode('goal mode for 60 minutes, draft a plan'));
  now=120000;
  await a.run({op:'pause'});
  assert.ok(signal.aborted);
  assert.equal(d.load().goalMode.remaining,58*60000);
  now+=3600000;
  d.local=async()=>({tasks:['one']});
  const b=createGoalMode(d);
  await b.run({op:'resume'});await settle(()=>d.load().goalMode.todo);
  now+=59*60000;await b.tick();
  assert.equal(d.load().goalMode.state,'time up');
  assert.equal(d.messages.length,1);
});
test('Builder escapes model content, checks previews and stores functional apps in the existing library',async t=>{
  const d=await rig(t),b=createBuilder(d);
  const hostile='</title><script>throw 123</script>';
  const html=renderBuild({...data,title:hostile,kind:'website',brief:'moss'});
  assert.doesNotMatch(html,/<script>throw/);assert.match(html,/Content-Security-Policy/);
  const signal=new AbortController().signal;
  for(const kind of ['website','presentation','app']){
    const p=await b.build({kind,brief:'garden'},signal);
    const text=p.file?await fs.readFile(p.file,'utf8'):await d.apps.page(d.apps.list()[0]);
    assert.deepEqual(checkPage(text),[]);
    assert.match(text,kind==='app'?/jarvis.save/:kind==='website'?/href="#more"/:/ArrowRight/);
  }
  assert.equal(d.apps.list().length,1);
  assert.deepEqual(d.apps.list()[0].asks,[]);
  const blocked=createBuilder({...d,checkWrite:()=>({level:'block'})});
  await assert.rejects(blocked.build({kind:'website',brief:'test'},signal),/Protected/);
  const ctl=new AbortController();ctl.abort();
  await assert.rejects(b.build({kind:'website',brief:'test'},ctl.signal),/aborted/);
});
const view={lines:[{text:'Preferences',x:.02,y:.04,w:.3,h:.12}],tags:[]};
const steps=[{action:'Open Preferences.',target:'Preferences',evidence:'Appearance'},{action:'Choose a color.'}];
test('Live Guide reacts to a safe screen, waits for Next and stops with the normal coach',async()=>{
  let f={app:'Finder'},captures=0;
  const d={coach:createCoach({capture:async()=>assert.fail(),front:async()=>f}),front:async()=>f,isPrivate:()=>false,may:()=>true,
    local:async m=>m==='guide'?{steps}:view,capture:async()=>{captures++;return 'image';},changed(){},hint(){}};
  const g=createLiveGuide(d);
  assert.match(await g.said('live guide, choose a color'),/Step 1 of 2.*Preferences/);
  assert.match(await g.said('check it'),/Step 1/);
  assert.match(await g.said('next'),/Step 2/);
  assert.match(await g.said('back'),/Step 1/);
  d.coach.stop();assert.equal(g.said('next'),null);
  f={app:'Passwords'};const n=captures;
  assert.match(await g.said('live guide, choose a color'),/non-private/);
  assert.equal(captures,n);assert.equal(d.coach.on,false);
});
test('local camera walkthrough uses fresh frames, with no Gemini key, no guesses and no private content',async()=>{
  const frames=[];
  const lens=createArLens({key:()=>assert.fail(),local:async (m,img)=>{
    if(m==='guide')return {steps};
    frames.push(img);return frames.length===3?{lines:[{text:'Password'}]}:view;
  }});
  const g=await lens.run({do:'localGuide',q:'choose a color'},Buffer.from('one'));
  assert.ok(g.guide.local);
  const r=await lens.run({do:'localCheck',part:'Preferences'},Buffer.from('two'));
  assert.equal(r.marks[0].label,'Preferences');assert.equal(r.ok,'cannot tell');
  assert.notEqual(frames[0],frames[1]);
  await assert.rejects(lens.run({do:'localCheck'},Buffer.from('private')),/private/);
  assert.equal((await lens.run({do:'localGuide',q:'repair gas line'},Buffer.from('x'))).guide,undefined);
  new Function(LENS_JS);
});

import { createDesk, savings } from '../localdesk.mjs';
import { createLocalChat } from '../localchat.mjs';
import { chatMessages } from '../chatfeed.mjs';
import { backgroundRead } from '../blood.mjs';
import { DrawArgs } from '../draw.mjs';
test('local chat stays separate, and each build has its own Open action',async()=>{
  const messages=[],chat=createLocalChat({changed(){},messages:()=>messages});
  assert.equal(chat.receive('hi',()=>null),false);
  chat.receive('Test',()=>Promise.resolve('OK'));
  await new Promise(r=>setImmediate(r));
  chat.note({title:'Your website is ready',body:'A',ref:'12345678'});
  chat.note({title:'Your presentation is ready',body:'B',ref:'23456789'});
  assert.deepEqual(chat.view(chatMessages).map(m=>m.open).filter(Boolean),['build-12345678','build-23456789']);
  assert.deepEqual(messages,[]);
});
test('Watch and act fires just once on an app transition or two confirmed observations',async()=>{
  let app='Notes',state={},text='waiting';const heard=[];
  const desk=createDesk({file:()=>({load:()=>state,save:async s=>{state=s;}}),front:async()=>({app}),may:()=>true,changed(){},isPrivate:()=>false,secret:()=>false,
    capture:async()=>'frame',local:async()=>({lines:[{text}]}),tell:m=>heard.push(m.body)});
  await desk.said('Watch and act, when I open Calculator, tell me to check totals');
  await desk.tick();assert.deepEqual(heard,[]);
  app='Calculator';await desk.tick();await desk.tick();assert.deepEqual(heard,['Time to check your totals.']); // said as a person would (30 Dec)
  await desk.said('Watch and act, when Ready appears, tell me to start');
  await desk.tick();text='Ready';await desk.tick();assert.equal(heard.length,1);
  await desk.tick();assert.equal(heard.length,2);assert.ok(!desk.watching);
  await desk.said('Watch and act, when I open Mail, send a message');assert.ok(!desk.watching);
  await desk.said('One-word routine Orbit: tell me hello, then tell me bye');assert.equal(await desk.said('Orbit'),'hello\nbye');
  await desk.said('Teach once Morning: tell me good morning');assert.equal(await desk.said('Morning'),'good morning');
  assert.match(await desk.said('Teach once Test: buy an apple'),/Use a reminder/);
});
test('public URLs only, annual expense conversion, and numeric drawing IDs',async()=>{
  for(const url of ['https://127.0.0.1','file:///etc/hosts','https://example.org/?secret=token','https://user@example.org/'])await assert.rejects(backgroundRead(url,new AbortController().signal));
  assert.match(savings('Tea $10 monthly, Coffee $24 yearly'),/144.00/);
  assert.match(savings('Tea $10 monthly, Coffee €24 yearly'),/currency/);
  const r=DrawArgs.parse({beats:[{say:'Two stages',marks:[{kind:'flow',nodes:[{id:0,text:'Start'},{id:1,text:'End'}],links:[{from:0,to:1}]}]}]});
  assert.equal(r.beats[0].marks[0].nodes[0].id,'0');
});

 test('Builder panel previews use sealed pages and app storage is confined to the selected build', async t=>{
  const d=await rig(t),b=createBuilder(d),sig=new AbortController().signal;
  const p=await b.build({kind:'website',brief:'garden'},sig,{open:false});
  const view=await b.panelPreview(p.ref);assert.match(view.html,/Content-Security-Policy/);assert.equal(d.opened.length,0);
  await assert.rejects(b.panelPreview('../../secret'),/no longer/);
  const a=await b.build({kind:'app',brief:'garden'},sig,{open:false});
  const av=await b.panelPreview(a.ref);assert.match(av.html,/parent.postMessage/);assert.equal(av.ref,a.ref);
  await b.panelAction(a.ref,'save',{items:['mint']});assert.deepEqual(await b.panelAction(a.ref,'load'),{items:['mint']});
  await assert.rejects(b.panelAction(a.ref,'ai','do something'),/only/);
 });

test('a declined guide can use a local text model; cancellation never falls through',async()=>{
  const {guideFallback,planGuide}=await import('../liveguide.mjs');let calls=0;
  const local=guideFallback(async()=>{throw Error('declined');},async()=>{calls++;return JSON.stringify({steps});});
  assert.equal((await planGuide(local,'choose a color',view,new AbortController().signal)).steps.length,2);
  const c=new AbortController();c.abort();await assert.rejects(local('guide','task',c.signal));assert.equal(calls,1);
  await assert.rejects(local('screen','image',new AbortController().signal));assert.equal(calls,1);
});

test('a stuck guide planner is aborted before trying its local fallback',async()=>{
 const {guideFallback}=await import('../liveguide.mjs');let aborted=false;
 const keep=setTimeout(()=>{},100);
 try{const run=guideFallback((mode,value,signal)=>new Promise((ok,no)=>signal.addEventListener('abort',()=>{aborted=true;no(signal.reason);},{once:true})),async()=>JSON.stringify({steps:[{action:'Check the visible window'}]}),{planMs:10});
 const result=await run('guide','goal',new AbortController().signal);assert.equal(aborted,true);assert.equal(result.steps.length,1);
 }finally{clearTimeout(keep);}
});

test('direct local replies speak once and a separately reported result is not repeated',async()=>{
 const {createLocalChat}=await import('../localchat.mjs');const heard=[];const chat=createLocalChat({changed(){},messages:()=>[],speak:t=>heard.push(t)});
 chat.receive('guide',()=>Promise.resolve('Step one.'));await new Promise(setImmediate);assert.deepEqual(heard,['Step one.']);
 let done;chat.receive('build',()=>new Promise(r=>done=r));chat.note({title:'Your website is ready',body:'Open it.',ref:'abcdef12'});done('Your website is ready');await new Promise(setImmediate);assert.equal(heard.length,1);
});

 test('Builder honors slide totals including the cover and recognizes a plain timer request',async()=>{
  const signal=new AbortController().signal, prompts=[];
  const d={local:async(_m,p)=>{prompts.push(p);return {...data,sections:Array.from({length:5},(_,i)=>({title:'Part '+i,body:'A fact.'}))};}};
  const p=await composeBuild(d,{kind:'presentation',brief:'solar system with four slides'},signal);
  assert.equal(p.sections.length+1,4);assert.match(prompts[0],/cover plus 3 content sections/);
  assert.match(renderBuild(p),/01 \/ 04/);
  assert.equal((await composeBuild(d,{kind:'app',brief:'local timer for studying'},signal)).mode,'timer');
  await assert.rejects(composeBuild(d,{kind:'presentation',brief:'13 slides'},signal),/1 and 12/);
  await assert.rejects(composeBuild({...d,local:async()=>data},{kind:'presentation',brief:'eight slides'},signal),/enough slides/);
 });

 test('Builder retries only an incomplete local draft, writes once, and never retries a cancelled draft',async t=>{
  const d=await rig(t),events=[];let calls=0;
  d.log=(k,v)=>events.push([k,v]);d.local=async()=>++calls===1?{title:'Incomplete',sections:[]}:data;
  const b=createBuilder(d);const p=await b.build({kind:'website',brief:'herbs'},new AbortController().signal);
  assert.equal(calls,2);assert.equal(d.load().history.length,1);assert.equal((await fs.readdir(path.dirname(p.file))).length,1);assert.equal(events[0][0],'builder_retry');
  const ctl=new AbortController();calls=0;d.local=async()=>{calls++;ctl.abort();throw Error('The draft was incomplete.');};
  await assert.rejects(b.build({kind:'website',brief:'cancel'},ctl.signal),/aborted/);assert.equal(calls,1);
 });
 test('Builder reports a fixed failure category without logging a private brief',async t=>{
  const d=await rig(t),events=[];d.log=(k,v)=>events.push([k,v]);d.local=async()=>{throw Error('Local processing is unavailable. Check that Apple Intelligence is available on this Mac.');};
  const b=createBuilder(d);await b.run({op:'make',kind:'website',brief:'private test words'});await settle(()=>!b.busy);
  assert.equal(events.at(-1)[1].reason,'local_unavailable');assert.doesNotMatch(JSON.stringify(events),/private test words/);assert.match(d.messages.at(-1).body,/Apple Intelligence is unavailable/);
 });

test('Guide uses compact local text plans and grounds unique short control labels',async()=>{
 const {guideFallback,evidence}=await import('../liveguide.mjs');let called;
 const run=guideFallback(async(mode,prompt)=>{called={mode,prompt};return {text:'```json\n{"steps":[{"action":"Press C","target":"C","evidence":"0"}]}\n```'};},()=>assert.fail('a valid local draft needs no fallback'));
 const p=await run('guide','Clear Calculator',new AbortController().signal);
 assert.equal(called.mode,'write');assert.equal(p.steps[0].target,'C');assert.match(called.prompt,/At most 3/);
 const c={text:'C',x:.2,y:.4,w:.1,h:.1};assert.equal(evidence({lines:[c]},{part:'C'}).seen,true);
 assert.equal(evidence({lines:[c,{...c,x:.5}]},{part:'C'}).seen,false,'ambiguous short labels are never guessed');
});
test('Guide timeouts name the actual failed stage in plain words and log no screen text',async()=>{
 const logs=[],d={coach:createCoach({}),front:async()=>({app:'Calculator'}),isPrivate:()=>false,may:()=>true,capture:async()=>'frame',changed(){},log:(k,v)=>logs.push([k,v]),local:async m=>{if(m==='screen')return {lines:[],tags:[]};throw new DOMException('The operation was aborted due to timeout','TimeoutError');}};
 const g=createLiveGuide(d);assert.match(await g.said('Live guide, clear Calculator'),/local guide planner took too long/);
 assert.equal(g.active,false);assert.equal(logs.at(-1)[1].stage,'planning');assert.doesNotMatch(JSON.stringify(logs),/clear Calculator/);
});
