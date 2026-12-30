// Exact explicit commands only. Execution uses the same checked tools as model calls.
import { parseOpen } from './phonehand.mjs';
import { parseWebFast } from './webfast.mjs';
const extra = /\b(?:then|also|after|before|tomorrow|later|don't|do not|send|delete|buy|pay|install|download|log ?in)\b|[;\n]/i;
export function parseQuickTask(said, hasApp = () => false) {
  const text = String(said ?? '').trim().replace(/[.!?]+$/, '');
  if (!text || text.startsWith('(') || text.length > 500 || extra.test(text)) return null;
  const app = parseOpen(text);
  if (app && !parseWebFast(text) && hasApp(app)) return { kind:'open', tool:'open', args:{target:app}, label:'Opening '+app };
  const click = /^in ([\p{L}\p{N} .&+'()_-]{1,60}),? (?:click|press) (?:the )?["“]([^"”\n]{1,64})["”](?: button)?$/iu.exec(text)
    ?? /^in ([\p{L}\p{N} .&+'()_-]{1,60}), (?:click|press) (?:the )?([\p{L}\p{N} ._+−%-]{1,40}) button$/iu.exec(text);
  if (click && hasApp(click[1]) && !/\b(?:and|or|it|this|that|first|last|next)\b/i.test(click[2])) return { kind:'screen', tool:'act_in_app', args:{target:click[1],steps:[{do:'click_text',text:click[2]}]}, label:'Pressing a button in '+click[1] };
  const search = /^(?:search|look on) (?:the )?web for (.{2,300})$/i.exec(text) ?? /^(?:find|look for)(?: me)? (?:(?:an?|the) )?((?:cheap(?:est)?|affordable|budget|lowest price|best price) .{2,180})$/i.exec(text);
  if (search && !/\b(?:and then|and (?:open|click|tell|show|explain|summari[sz]e))\b|[?\n;]/i.test(search[1])) return {kind:'search',tool:'web_search',args:{query:search[1]},label:'Searching the web'};
  return null;
}
const asText = value => typeof value==='string' ? value : Array.isArray(value) ? value.map(asText).join('\n') : value?.text ?? (typeof value?.content==='string' ? value.content : asText(value?.content ?? []));
export function quickSummary(plan,text) {
  if(plan.kind==='open'&&/^Opened\b/.test(text))return plan.args.target+' is running.';
  if(plan.kind==='screen') {
    if(/verified only that the window changed/.test(text))return 'The button press ran in '+plan.args.target+' and the window changed.';
    if(/not confirmed|not checked|could not|couldn't|did not|not run|blocked|not verified/i.test(text))return 'I could not verify that the button press worked. The details are in Chat.';
  }
  if(plan.kind==='search') {
    const titles=[...text.matchAll(/^\d+\. \[([^\]]+)\]/gm)].slice(0,2).map(m=>m[1].replace(/[\r\n]/g,' ').slice(0,100));
    if(titles.length)return 'Search results: '+titles.join('. ')+'. The source links are in Chat.';
  }
  return text.length>300?'The tool returned a result. The full details are in Chat.':text;
}
export function createQuickTasks({hasApp,tool,timed=(_name,fn)=>fn(),changed=()=>{},now=Date.now}) {
  let job=null;
  return {
    plan:text=>parseQuickTask(text,hasApp),
    async run(plan) {
      if(job)throw new Error('Another direct action is still running.');
      const mine=job={ctl:new AbortController(),at:now(),label:plan.label};changed();
      try {
        const result=await timed('quick.'+plan.kind,()=>tool(plan.tool,plan.args,{signal:mine.ctl.signal}));
        mine.ctl.signal.throwIfAborted();
        return asText(result).trim() || 'The tool returned no result. I could not verify completion.';
      } finally {if(job===mine)job=null;changed();}
    },
    stop(){job?.ctl.abort();},
    get busy(){return !!job;},
    get activity(){return job?{id:'quick',at:job.at,label:job.label,soon:true}:null;},
  };
}
