import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const src=readFileSync(new URL('../sidekick.mjs',import.meta.url),'utf8');
const guard=src.match(/function onVoice\(m\) \{([\s\S]*?)  \/\/ Open conversation:/)[1];
function setup(){
  let finish,active=true;const seen=[],sent=[];
  const shell={standbyTake:false,standbyVoiceGate:null,standby:{get active(){return active;},trigger:()=>new Promise(r=>finish=ok=>{active=false;r(ok);})},seen,send:m=>sent.push(m),voiceConfig:()=>sent.push('config')};
  shell.onVoice=vm.runInNewContext(`(function onVoice(m){${guard}seen.push(m.type);})`,shell);
  return{shell,seen,sent,finish:ok=>finish(ok)};
}
const tick=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
let t=setup();t.shell.onVoice({type:'voice_state',state:'listening',mode:'wake'});t.shell.onVoice({type:'voice',text:'my question'});t.shell.onVoice({type:'voice_state',state:'idle'});
assert.deepEqual(t.seen,[],'no turn before the Mac lock check');assert.equal(t.shell.standbyTake,true,'keep an already-started wake utterance alive without changing listening preferences');
t.finish(true);await tick();assert.deepEqual(t.seen,['voice_state','voice','voice_state'],'wake utterance and final words retain their order');
t=setup();t.shell.onVoice({type:'voice_state',state:'listening',mode:'wake'});t.shell.onVoice({type:'voice',text:'must never run'});t.finish(false);await tick();assert.deepEqual(t.seen,[]);assert.equal(t.shell.standbyTake,false);assert.equal(t.sent[0].type,'listen_cancel');
console.log('standby voice lock check and utterance ordering passed');
