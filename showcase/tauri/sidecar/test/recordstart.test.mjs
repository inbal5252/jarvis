import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {createMacParts} from '../recallwire.mjs';
function fixture(){
 const child=new EventEmitter();child.stdout=new PassThrough();child.stdin=new PassThrough();
 child.kill=()=>{child.killed=true;child.emit('close',0);};
 child.stdin.on('finish',()=>setImmediate(()=>child.emit('close',0)));
 const mac=createMacParts({helper:'/local/helper',spawnIt:()=>child,chrome:{look:async()=>null},recordStartMs:10});
 const say=e=>child.stdout.write(JSON.stringify(e)+'\n');
 return {child,mac,say};
}
{
 const f=fixture(),events=[];let started=false;
 const p=f.mac.record(e=>events.push(e),()=>{}).then(r=>{started=true;return r;});
 await Promise.resolve();assert.equal(started,false,'watching is not claimed before native readiness');
 f.say({ev:'ready'});const rec=await p;f.say({ev:'click',app:'Calculator',label:'7'});
 assert.equal(events.length,1);assert.equal(events[0].label,'7');await rec.stop();
}
{
 const f=fixture(),p=f.mac.record(()=>{},()=>{});f.say({ev:'error',error:'no-access'});
 await assert.rejects(p,/event monitor/);assert.equal(f.child.killed,true);
}
{
 const f=fixture(),p=f.mac.record(()=>{},()=>{});f.child.emit('close',1);
 await assert.rejects(p,/before it was ready/);
}
{
 const f=fixture();await assert.rejects(f.mac.record(()=>{},()=>{}),/ready in time/);assert.equal(f.child.killed,true);
}
console.log('Teach once readiness, access failure, early exit and startup timeout passed.');
