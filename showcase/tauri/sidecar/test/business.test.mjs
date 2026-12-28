import test from 'node:test';
import assert from 'node:assert/strict';
import {businessRecords,amount,period} from '../deals.mjs';
import {createBusiness} from '../outreach.mjs';
import {DrawArgs,checkDraw} from '../draw.mjs';
import {createFinisher,suspicious} from '../finisher.mjs';
import {createAtelier} from '../atelier.mjs';
import {createLocalChat} from '../localchat.mjs';
import fs from 'node:fs';
import vm from 'node:vm';

function rig(extra={}){
 let data={},tick=Date.now(),confirmations=[],sent=[],told=[];
 const store={load:()=>data,save:async v=>{data=structuredClone(v)}};
 const d={file:()=>store,now:()=>tick,may:()=>true,local:async()=>({text:'I propose the supplied scope. Please confirm the details.'}),
 changed(){},offline:()=>false,mailReady:()=>true,confirm:async t=>{confirmations.push(t);return true},tell:x=>told.push(x),
 send:async x=>{sent.push(x);return {id:'message-test'}},call:async()=> 'Calling your configured phone.',...extra};
 return {b:createBusiness(d),d,store,confirmations,sent,told,advance:n=>tick+=n};
}
test('quotes and unpaid invoices do not count as receipts, currencies stay separate, refunds and duplicate entries work',async()=>{
 const {b}=rig();
 await b.said('Add deal Sample Brand');
 await b.said('Quote Sample Brand $400 for one Reel, one revision, no paid usage');
 assert.match(await b.said('My deals'),/quoted USD 400.00/);
 assert.match(await b.said('How much did I make this month?'),/no payments/);
 assert.match(await b.said('Track earnings $400 from Sample Brand'),/payment received/);
 assert.match(await b.said('Track earnings $400 from Sample Brand'),/one entry/);
 await b.said('Track refund $50 to Sample Brand');
 await b.said('Track earnings €120 from Sample Brand');
 const summary=await b.said('How much did I make this month?');
 assert.match(summary,/USD 350.00/);assert.match(summary,/EUR 120.00/);
 assert.equal(b.book.read().receipts.length,3);
 assert.throws(()=>amount('$','10.009'));
 assert.match(await b.said('Mark deal Sample Brand paid'),/Track earnings/);
});
test('calendar periods use local boundaries and a rolling 48 hours',()=>{
 const now=+new Date(2026,11,28,15,30),[week]=period('this week',now),[month]=period('this month',now),[rolling]=period('last 48 hours',now);
 assert.equal(week,+new Date(2026,11,28));assert.equal(month,+new Date(2026,11,1));assert.equal(rolling,now-48*3600000);
});
async function makeDraft(b){
 await b.said('Add deal Sample Brand');
 await b.said('Contact Sample Brand at person@example.com');
 await b.said('Draft email to Sample Brand about a product demonstration');
}
test('rejection sends nothing, approval covers exact content and successful send cannot repeat',async()=>{
 let allow=false;
 const r=rig({confirm:async t=>{r.confirmations.push(t);return allow}});
 await makeDraft(r.b);
 assert.match(await r.b.said('Send the draft to Sample Brand'),/Not sent/);assert.equal(r.sent.length,0);
 allow=true;
 assert.match(await r.b.said('Send the draft to Sample Brand'),/Gmail accepted/);
 assert.equal(r.sent.length,1);assert.match(r.confirmations[1],/person@example.com/);assert.match(r.confirmations[1],/Subject/);
 assert.match(await r.b.said('Send the draft to Sample Brand'),/won.t send it again/);assert.equal(r.sent.length,1);
});
test('an edited draft invalidates pending approval and unconfirmed delivery blocks retries',async()=>{
 const r=rig({confirm:async()=>{
   await r.b.book.mutate(data=>{data.drafts[0].body='Changed'});
   return true;
 }});
 await makeDraft(r.b);
 assert.match(await r.b.said('Send the draft to Sample Brand'),/changed or expired/);assert.equal(r.sent.length,0);
 const f=rig({send:async()=>{throw Error('network failed')}});
 await makeDraft(f.b);
 assert.match(await f.b.said('Send the draft to Sample Brand'),/Delivery is unknown/);
 assert.match(await f.b.said('Send the draft to Sample Brand'),/won.t send it again/);
});
test('Stop interrupts draft generation; offline and disconnected email send nothing',async()=>{
 let started;
 const wait=new Promise(r=>started=r);
 const r=rig({local:async(m,p,s)=>{started();return new Promise((_,no)=>s.addEventListener('abort',()=>no(s.reason)))}});
 await r.b.said('Add deal Sample Brand');
 const task=r.b.said('Draft email to Sample Brand about a demonstration');
 await wait;assert.ok(r.b.busy);r.b.stop();
 assert.equal(await task,'Stopped.');assert.equal(r.b.book.read().drafts.length,0);
 const f=rig({offline:()=>true});await makeDraft(f.b);
 assert.match(await f.b.said('Send the draft to Sample Brand'),/Offline/);assert.equal(f.sent.length,0);
});
test('follow-up reminders fire once and deal checklists persist',async()=>{
 const r=rig();
 await r.b.said('Add deal Sample Brand');
 await r.b.said('Deal task Sample Brand: prepare storyboard');
 await r.b.said('Done deal task Sample Brand: prepare storyboard');
 assert.match(await r.b.said('Deal with Sample Brand'),/✓ prepare storyboard/);
 await r.b.said('Follow up Sample Brand in 1 day');
 r.advance(2*86400000);await r.b.tick();await r.b.tick();assert.equal(r.told.length,1);
});
test('logged nested models and sibling flow nodes become valid drawings without creating invented geometry',()=>{
 const nested={beats:[{marks:[{kind:'model',model:{title:'Orbit',parts:[{shape:'sphere',size:.5,motion:{type:'spin',axis:[0,1,0],secs:2}}]}}]}]};
 const parsed=DrawArgs.parse(nested);assert.deepEqual(checkDraw(parsed),[]);assert.equal(parsed.beats[0].marks[0].parts[0].motion.axis,'y');
 const flow=DrawArgs.parse({beats:[{marks:[{kind:'flow',from:1,to:2,label:'Next'},{kind:'node',id:1,text:'Begin'},{kind:'node',id:2,text:'End'}]}]});
 assert.deepEqual(checkDraw(flow),[]);assert.equal(flow.beats[0].marks.length,1);assert.equal(flow.beats[0].marks[0].nodes[0].id,'1');
});
test('a failed action is recovered after judge timeout and a completed single effect is not repeated',async()=>{
 let worked=0;
 const f=createFinisher({judge:async()=>{throw Error('too slow')},name:()=> 'Owner',speak:async function*(text){yield {type:'text_delta',text}},
 work:async function*(){worked++;yield {type:'tool_call_start',toolCallId:'repair',name:'draw'};yield {type:'tool_call_end',toolCallId:'repair',result:'Drew the diagram',isError:false};yield {type:'text_delta',text:'The diagram is visible.'};}});
 const out=[];
 for await(const e of f.after({words:'Draw a diagram',reply:'I will draw it',calls:[{name:'draw',isError:true,result:'needs parts'}]},{}))out.push(e);
 assert.equal(worked,1);assert.match(out.at(-1).text,/visible/);
 assert.equal(suspicious({words:'Draw a diagram',reply:'I will draw it',calls:[{name:'draw',result:'Drew the diagram',isError:false}]}),null);
});
test('installed Chat command routing sends specific Money Scout phrases to Atelier and keeps generic expenses',async()=>{
 const src=fs.readFileSync(new URL('../sidekick.mjs',import.meta.url),'utf8');
 const code=src.match(/function localCommand\(text\)\{[\s\S]*?\n}/)[0],called=[];
 const route=vm.runInNewContext('('+code+')',{
 atelier:{said:t=>/^money scout (find|watch|status)/i.test(t)?(called.push('atelier'),Promise.resolve('research')):null},
 helpers:{direct:()=>{called.push('legacy');return Promise.resolve('expenses')}},
 business:{said:()=>null,summary:()=> 'sample ledger',book:{list:()=> 'sample deals'}}
 });
 for(const t of ['Money scout find freelance illustration jobs','Money scout watch laptop deals','Money scout status'])assert.match(await route(t),/^research/);
 assert.equal(await route('Money scout, music $10 monthly'),'expenses');
 assert.deepEqual(called,['atelier','atelier','atelier','legacy']);
});
test('Factory greeting is preserved and Stop clears persisted watches',async()=>{
 const stores={},a=createAtelier({file:n=>stores[n]??={load:()=>stores[n].value??{},save:async v=>{stores[n].value=v}},may:()=>true,changed(){},
 local:async(m,p,s)=>new Promise((_,no)=>s.addEventListener('abort',()=>no(s.reason)))});
 const work=a.said('Jarvis factory, a small bakery');assert.ok(work?.then);
 await new Promise(r=>setTimeout(r,5));a.stop();assert.equal(await work,'Stopped.');
 assert.deepEqual(stores['deal-watch'].value,{});
});

test('rate cards, reply sync and history preserve source labels without accepting an offer',async()=>{
 const r=rig({readReplies:async()=>[{id:'reply-1',subject:'A proposal',text:'Could you quote one product demo?'}]});
 await makeDraft(r.b);
 await r.b.said('Set rate Reel $400');
 assert.match(await r.b.said('My rates'),/USD 400.00/);
 assert.match(await r.b.said('Sync deal replies'),/Recorded 1/);
 assert.match(await r.b.said('Sync deal replies'),/Recorded 0/);
 await r.b.said('Draft reply to Sample Brand about one demo with one revision');
 assert.match(await r.b.said('Review my drafts'),/Re: A proposal/);
 assert.match(await r.b.said('Deal history Sample Brand'),/Gmail reply-1/);
 assert.notEqual(r.b.book.read().deals[0].stage,'agreed');
 assert.equal(r.sent.length,0);
});
test('a generated placeholder is replaced with a complete creator pitch before approval',async()=>{
 const r=rig({local:async()=>({text:'Hi [Name], put your name here and share it alongside your audience.'})});
 await makeDraft(r.b);
 const draft=r.b.book.read().drafts[0];
 assert.doesNotMatch(draft.body,/\[Name\]|your name|alongside your audience/);
 assert.match(draft.body,/Sample Brand/);
 assert.match(draft.body,/product demonstration/);
 assert.equal(r.sent.length,0);
});
test('plain questions about pending brand deals exclude completed payments',async()=>{
 const r=rig();await r.b.said('Add deal Sample Brand');
 assert.match(await r.b.said('What brand deals are pending?'),/Sample Brand/);
 await r.b.said('Track earnings $100 from Sample Brand');
 assert.equal(await r.b.said('What brand deals are pending?'),'No pending deals.');
});
test('a disconnected mail service keeps the draft and phone updates require approval',async()=>{
 const r=rig({mailReady:()=>false});await makeDraft(r.b);
 assert.match(await r.b.said('Send the draft to Sample Brand'),/unavailable/);assert.equal(r.sent.length,0);
 let calls=0;
 const f=rig({confirm:async()=>false,call:async()=>{calls++;return 'calling'}});
 assert.match(await f.b.said('Call my phone with my business update'),/cancelled/);assert.equal(calls,0);
 const g=rig({call:async summary=>{calls++;assert.match(summary,/Manually recorded/);return 'Calling your configured phone.'}});
 assert.match(await g.b.said('Call my phone and tell me how much I made'),/Calling/);assert.equal(calls,1);
});
