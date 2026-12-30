import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import { createTaskNarration } from '../conversation.mjs';
import { stockRefusal, pendingStockOpening } from '../refusal.mjs';

for (const s of ["I'm just a language model", 'I am only a language mode.', 'As a large language model, I cannot do that.']) assert.ok(stockRefusal(s));
for (const s of ['A language model predicts tokens.', "I can't send that without your approval.", 'I am an AI assistant.']) assert.ok(!stockRefusal(s));
for (const s of ["I'm", "I'm just a langu", 'as a language mo']) assert.ok(pendingStockOpening(s));
assert.ok(!pendingStockOpening("I'm checking the export."));

function fixture(speak) {
  let t=0, allowed=true; const events=[], logs=[], ctl=new AbortController();
  const n=createTaskNarration({speak,emit:r=>events.push(r),signal:ctl.signal,allowed:()=>allowed,now:()=>t,timer:()=>()=>{},log:(...x)=>logs.push(x)});
  return {n,events,logs,ctl,time:v=>t=v,allow:v=>allowed=v};
}
const reply={text:'The page is still loading, so I’m waiting for its response.',audio:[{pcm:Buffer.alloc(32),rate:24000}]};
{
  const facts=[],f=fixture(async x=>(facts.push(x),reply));
  f.n.start('a','Reading a page'); f.time(6500); await f.n.tick();
  assert.equal(f.events.length,1); assert.equal(facts[0].active[0].elapsedSeconds,6);
  f.time(22000); await f.n.tick(); assert.equal(f.events.length,1,'identical commentary is not repeated');
  f.n.end('a',false); f.time(40000); await f.n.tick(); assert.equal(f.events.length,1,'finished work cannot keep speaking'); f.n.stop();
}
{
  let resolve,signal;const f=fixture((_,s)=>(signal=s,new Promise(r=>resolve=r)));
  f.n.start('a','Rendering');f.time(7000);const tick=f.n.tick();
  f.n.end('a',false);resolve(reply);await tick;
  assert.ok(signal.aborted);assert.equal(f.events.length,0,'a result that overtook narration discards it before playback');f.n.stop();
}
{
  let resolve;const f=fixture(()=>new Promise(r=>resolve=r));f.n.start('a','Searching');f.time(7000);const tick=f.n.tick();
  f.ctl.abort();resolve(reply);await tick;assert.equal(f.events.length,0,'Stop prevents late speech');
}
{
  let calls=0;const f=fixture(async()=>{calls++;return reply;});f.n.start('a','Waiting');f.allow(false);f.time(7000);await f.n.tick();assert.equal(calls,0,'approval waits stay quiet');f.n.stop();
}
for (const text of ['I found your answer and finished the task.', 'The export is almost ready.', 'It is 80% complete.', "I'm monitoring the situation closely to see how things develop.", "I'm figuring out how to proceed."]) {
  const f=fixture(async()=>({...reply,text}));f.n.start('a','Rendering');f.time(7000);await f.n.tick();assert.equal(f.events.length,0,'activity alone cannot justify an invented outcome');f.n.stop();
}
console.log('conversation tests passed');

// The native build can finish between polling ticks while an update is being generated.
{
  let resolve;const f=fixture(()=>new Promise(r=>resolve=r));
  f.n.start('builder','Building a preview');f.time(7000);const pending=f.n.tick();
  f.allow(false);resolve(reply);await pending;
  assert.equal(f.events.length,0,'changed live facts discard commentary even before the next end() poll');f.n.stop();
  const source=readFileSync(new URL('../sidekick.mjs',import.meta.url),'utf8');
  const code=source.slice(source.indexOf('  const currentActivities ='),source.indexOf('  const n = createTaskNarration({',source.indexOf('  const currentActivities =')));
  const tracked=new Map([['builder','Building a preview']]);let rows=[{id:'builder',label:'Building a preview'}];
  const context=vm.createContext({Map,tracked,goingOn:()=>rows});
  vm.runInContext(code+';globalThis.current=currentActivities;',context);
  assert.equal(context.current(),true);rows=[];assert.equal(context.current(),false);
  rows=[{id:'builder',label:'Checking the preview'}];assert.equal(context.current(),false);
  assert.match(source,/allowed: \(\) => currentActivities\(\)/);
}

{
  let resolve,signal;const f=fixture((_,s)=>(signal=s,new Promise(r=>resolve=r)));
  f.n.start('builder','Drafting');f.time(7000);const pending=f.n.tick();
  f.n.start('builder','Checking the preview');resolve(reply);await pending;
  assert.equal(signal.aborted,true);assert.equal(f.events.length,0,'a stage change cancels commentary about the old stage');f.n.stop();
}
