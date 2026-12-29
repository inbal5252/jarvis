import assert from 'node:assert/strict';
import { GeminiLive, liveEvents, livePlayback } from '../geminilive.mjs';

let release, updates=0, tools=0;
class WS {
  constructor(){this.l={};this.readyState=0;queueMicrotask(()=>{this.readyState=1;this.emit('open',{});});}
  addEventListener(k,f){(this.l[k]??=[]).push(f);}
  emit(k,e){for(const f of this.l[k]??[])f(e);}
  server(m){this.emit('message',{data:JSON.stringify(m)});}
  close(){this.readyState=3;}
  send(x){const m=JSON.parse(x);queueMicrotask(()=>{
    if(m.setup)return this.server({setupComplete:{}});
    if(m.toolResponse){
      this.server({serverContent:{modelTurn:{parts:[{inlineData:{mimeType:'audio/pcm;rate=24000',data:Buffer.alloc(24,2).toString('base64')}}]},outputTranscription:{text:'The local preview passed its checks.'}}});
      return this.server({serverContent:{turnComplete:true}});
    }
    if(m.clientContent?.turnComplete)this.server({toolCall:{functionCalls:[{id:'work',name:'build_preview',args:{}}]}});
  });}
}
const audio=[],events=[],ctl=new AbortController();
const s=new GeminiLive({getKey:async()=> 'test-only',model:'gemini-4-live',WebSocketImpl:WS,
  narrate:async(facts,signal)=>{
    updates++;assert.ok(!signal.aborted);assert.equal(facts.active.length,1);
    setTimeout(()=>release({text:'Preview checked.',isError:false}),0);
    return {text:'The preview is still being checked before I can show you the result.',audio:[{pcm:Buffer.alloc(32,1),rate:24000}]};
  }});
try{
  const player=livePlayback({id:'owned-task',emit:m=>audio.push(m),stop:()=>{}});
  for await(const e of liveEvents(s,'Build a preview.',{signal:ctl.signal,player,runTool:async()=>{tools++;return new Promise(r=>release=r);}}))events.push(e);
  player.end();
  assert.equal(tools,1,'commentary cannot repeat or execute the task');
  assert.equal(updates,1);
  const spoken=events.filter(e=>e.type==='text_delta').map(e=>e.text).join('');
  assert.match(spoken,/still being checked[\s\S]*passed its checks/);
  assert.ok(audio.filter(m=>m.pcm).every(m=>m.id==='owned-task'),'progress and result use one stream ownership');
  assert.equal(audio.filter(m=>m.pcm).length,2,'the complete progress sentence and the final answer both reach playback');
  assert.equal(audio.at(-1).end,true);
}finally{ctl.abort();s.close();}
console.log('task conversation integration passed');
