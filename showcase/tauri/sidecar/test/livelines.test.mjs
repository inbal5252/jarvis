import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../sidekick.mjs',import.meta.url),'utf8');
const body=source.slice(source.indexOf('let liveLineEpoch ='),source.indexOf('function speakLine('));
const players=[], events=[], scheduled=[];
let resolveMain;
const main=new Promise(r=>resolveMain=r);
const ctx={AbortController,Date,Promise,console,JSON,String,
 running:main,callQuiet:{line:()=>false},voiceBusy:false,liveSession:()=>({}),userName:'User',
 ui:()=>{},speech:{stop:()=>{}},clipWords:s=>s,logLine:()=>{},
 setInterval:()=>1,clearInterval:()=>{},setTimeout:(fn,ms)=>{scheduled.push({fn,ms});return scheduled.length;},clearTimeout:()=>{},
 livePlayback:()=>{const p={heard:false,abort(){this.aborted=true;},end(){this.ended=true;}};players.push(p);return p;},
 liveEvents:async function*(_s,_t,{signal}){events.push(signal);await new Promise(r=>signal.addEventListener('abort',r,{once:true}));}
};
vm.createContext(ctx);vm.runInContext(body,ctx);
const flush=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
vm.runInContext("sayLive('An earlier task finished.');sayLive('Another old update.');",ctx);
await flush();
assert.equal(events.length,1,'app speech starts independently of the main request queue');
assert.equal(ctx.running,main,'app speech cannot extend the main request queue');
vm.runInContext('cancelLiveLine()',ctx);
assert.equal(events[0].aborted,true,'a new request immediately aborts speech generation');
assert.equal(players[0].aborted,true,'buffered old speech is discarded immediately');
await flush();
assert.equal(events.length,1,'queued stale updates are skipped');
assert.equal(scheduled.filter(t=>t.ms===600).length,0,'deliberately cancelled speech is never retried');
vm.runInContext("sayLive('The new result.');",ctx);await flush();
assert.equal(events.length,2,'new results can still speak after interruption');
vm.runInContext('cancelLiveLine()',ctx);await flush();resolveMain();
assert.match(source,/function panelAsk[\s\S]*?cancelLiveLine\(\)/);
assert.match(source,/function enqueue[\s\S]*?cancelLiveLine\(\)/);
assert.match(source,/id === 'stop'[\s\S]*?cancelLiveLine\(\)/);
console.log('Live app lines cannot block requests; Stop cancels active and queued speech without retry.');

ctx.liveEvents=async function*(){};vm.runInContext("sayLive('A completed generated line.');",ctx);await flush();
const completed=players.at(-1);assert.equal(completed.ended,true);
vm.runInContext('cancelLiveLine()',ctx);assert.equal(completed.aborted,true,'a later request also cancels buffered audio after generation has ended');
