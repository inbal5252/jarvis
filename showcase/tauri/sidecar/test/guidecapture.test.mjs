import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const tools=readFileSync(new URL('../tools.mjs',import.meta.url),'utf8');
const begin=tools.indexOf('  let coachShots = 0;');
const end=tools.indexOf('// ---------- typing rules',begin);
const calls=[];
const ctx=vm.createContext({CAN_RUN:true,process:{pid:1},path:{join:(...x)=>x.join('/')},os:{tmpdir:()=>'/tmp'},fs:{readFile:async()=>Buffer.from('image'),unlink:()=>Promise.resolve()},hands:async(...a)=>calls.push(a)});
vm.runInContext(tools.slice(begin,end)+';globalThis.capture=coachShot;',ctx);
await ctx.capture(1440,'front');await ctx.capture(480);await ctx.capture(480,'app:unknown');
assert.deepEqual(calls.map(x=>x[2]),['front','screen','screen'],'Guide can capture the actual app; ordinary screen watches retain whole-screen capture');
const sidekick=readFileSync(new URL('../sidekick.mjs',import.meta.url),'utf8');
const row=sidekick.split('\n').find(s=>s.includes('const rows = goingOn().filter(x => x.label'));
const rows=vm.runInNewContext(row+';rows',{goingOn:()=>[
 {id:'liveGuide',label:'Live Guide — Step 1 of 2. Click Next'},
 {id:'localDesk',label:'Watch and act'},
 {id:'builder',label:'Building a preview'}],labels:{liveGuide:'Guide',localDesk:'Local',builder:'Builder'}});
assert.deepEqual(Array.from(rows,x=>x.id),['builder'],'waiting for the user is not narrated as active work');
console.log('Guide window capture and quiet user-wait stages passed.');
