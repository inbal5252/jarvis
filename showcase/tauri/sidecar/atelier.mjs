// New Mac Chat actions. No generated text is evaluated or passed to the command router.
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {clip,tidy} from './phrases.mjs';
import {suffix,openOutput} from './ondevice.mjs';
import {canSearch,evidence,report,digest,synthesize,comparison} from './evidence.mjs';
import {council,continuity} from './continuity.mjs';
import {reconstruct,directFilm,photoInstructions} from './production.mjs';
import {previewOf,checkBuild} from './workbench.mjs';
import {renderBuild} from './builder.mjs';
import {observe} from './liveguide.mjs';
import {isSensitive} from './coach.mjs';
import {instantModel} from './armodels.mjs';

const help=[
  'Type one line in Mac Chat. Online searches use public keywords only.',
  'Offline brain on · Offline brain off · Offline, explain gravity',
  'AI council, should I learn guitar or piano?',
  'Twin learn, write short and warm · Twin, draft an invitation · Show my twin',
  'Build a kanban board app for homework · Preview my last build · Test my last build · Repair my last build',
  'Study lab, space exploration · Start lesson followed by a taught task name',
  'Time machine save Sketch, choose a cover next · Restore session Sketch',
  'Camera to 3D (select overlapping photos in Finder)',
  'Personal director, a short travel reel · Open storyboard',
  'Jarvis factory, a neighborhood bakery · Idea to business, a plant shop',
  'Deep research, home composting · Fix it, model and symptom',
  'Money scout find freelance illustration jobs · Money scout watch laptop deals · Stop money scout',
  'Self heal · Open last report · Show reports · Stop local work',
  'Paired iPhone → Camera → Local tools for Eyes, Glasses, Director’s view, Before / What changed, translation and paint previews. Add 3D for furniture.'
].join('\n');
const camera=/^(?:jarvis )?(?:eyes|glasses|director['’]?s view|reality translator|what changed|show me the future)(?: mode)?$/i;
const danger=/\b(?:electrical|repair wiring|mains|gas|medical|medication|insulin|voltage|battery swelling|swollen|airbag|brakes?|weapon|overheat|smoke|shock|injury|fuse|power supply|circuit|burning|sparks?)\b/i;
const cleanTopic=s=>s.replace(/^(?:about|on|for|create|make) /i,'').trim();
const label=p=>p.title+' · Open build '+p.ref;
export function createAtelier(d){
  const store=d.file('local-reports'), scout=d.file('deal-watch'), cont=continuity(d);
  const history=()=>store.load().items??[],now=d.now??Date.now;
  let active=null,monitor=null,offline=false,context=[],repair=null;
  async function result(title,body,rows,signal,links=[]){
    signal.throwIfAborted();
    const file=await report(d,title,body,rows,signal,links),ref=suffix();
    signal.throwIfAborted();
    await store.save({items:[{ref,file,title},...history()].slice(0,35)});
    d.tell({title,body:clip(body,385)+'\n'+(rows.length?rows.length+' sources · ':'')+'Open result '+ref,report:ref});
    return '';
  }
  const ready=p=>d.tell({title:'Your '+p.kind+' is ready',ref:p.ref,preview:previewOf(p),body:label(p)});
  const filmReady=m=>d.tell({title:'Your motion graphics video is ready',body:m.s+' seconds · narration, score and captions. Say “Open storyboard”.'});
  async function factory(topic,signal,business){
    const rows=business?await evidence(d,topic+' competitors alternatives',signal,'scout'):[];
    const market=business?await synthesize(d,'Compare alternatives for '+topic,rows,signal):'';
    const plan=await d.local('project','Create a concise product plan for '+JSON.stringify(topic)+'. Include brand name and visual identity, audience, prototype features, costs to investigate, launch test and risks. No fabricated traction or numbers. '+clip(market,700),signal);
    const links=[],parts=[],brief=clip(plan.title+' · '+topic+'. '+plan.intro,350);
    for(const kind of ['website','presentation','app','film']){
      signal.throwIfAborted();
      try{
        if(kind==='film'){
          const movie=await directFilm(d,'Short launch promo for '+brief,signal);
          filmReady(movie);parts.push('Promo video · '+movie.s+' seconds');
          links.push({text:'Watch film',url:pathToFileURL(movie.file).href});
          continue;
        }
        const p=await d.builder.build({kind,brief:kind==='app'?brief+' · task board for the first customer workflow':brief,mode:kind==='app'?'board':undefined},signal,{open:false});
        ready(p);parts.push(label(p));
        if(p.file)links.push({text:kind,url:pathToFileURL(p.file).href});
      }catch{signal.throwIfAborted();parts.push(kind+' · incomplete. Retry separately.');}
    }
    const doc=[...parts,'Open the app with its Chat command above.',plan.intro,...plan.sections.map(s=>s.title+'\n'+s.body),
      ...(business?['Competitor review · verify sources before use',market]:[]),'Private draft. Nothing posted, sent or purchased.'].join('\n\n');
    return result((business?'Business plan':'Project kit')+' · '+plan.title,doc,rows,signal,links);
  }
  async function online(kind,topic,signal){
    if(!topic)return 'Enter public keywords, a model and symptom, or public HTTPS pages.';
    if(kind==='manual'&&danger.test(topic))return 'Stop using the device and consult a qualified professional. I can’t safely walk you through this repair.';
    const rows=await evidence(d,topic,signal,kind);
    if(!rows.length)return 'No readable public sources. Try more specific public keywords or paste two public HTTPS links. I did not invent results.';
    if(kind==='manual'){
      const prompt='Use only the evidence below to identify possible model matches and propose reversible, non-invasive software checks. Mention the source number. No disassembly, heating, tools, purchase, electrical, credential, reset, or access steps. If no exact match, request the model number. '+JSON.stringify({topic,sources:digest(rows)});
      let body=(await d.local('write',prompt,signal)).text;
      if(danger.test(body)||/\b(?:open the case|reconnect|disassemble|remove|reset|wire|unscrew|unplug|password|delete)\b/i.test(body))body='Check the model label and consult manufacturer support for service.';
      const steps=body.split(/\n+/).map(s=>s.trim()).filter(Boolean);
      repair={steps,idx:0};
      return result('Fix It · verify your model',body+'\n\n“Next fix step” advances through these notes. Verify the manufacturer before relying on a match.',rows,signal);
    }
    const body=await synthesize(d,topic,rows,signal);
    return result((kind==='research'?'Research · ':'Money Scout · ')+clip(topic,70),
      // The answer first, the comparison and its caveat after it (30 Dec: the caveat came first and the report read badly).
      body+(kind==='scout'?'\n\n'+comparison(rows)+'\nNote: amounts in excerpts may describe different items or terms.':''),rows,signal);
  }
  async function tick(){
    const w=scout.load();
    if(!w.topic||monitor||now()<w.next||active||offline||!d.may())return;
    const c=monitor=new AbortController();d.changed();
    try{
      const rows=await evidence(d,w.topic,c.signal,'scout');
      c.signal.throwIfAborted();
      const entries=rows.map(r=>r.url+' '+JSON.stringify(r.prices)),changed=rows.filter((_,i)=>!w.seen?.includes(entries[i]));
      if(changed.length){
        await result('Money Scout · '+w.topic,changed.length+' new or changed listings. Amounts are leads only. Verify rates, fees, currency and availability.\n'+comparison(rows),changed,c.signal);
      }
      c.signal.throwIfAborted();
      if(scout.load().id===w.id)await scout.save({...w,seen:entries.length?entries:w.seen,next:now()+6*3600000,checked:now(),count:rows.length});
    }catch{if(!c.signal.aborted&&scout.load().id===w.id)await scout.save({...w,next:now()+3600000});}
    finally{monitor=null;d.changed();}
  }
  function work(name,fn){
    if(active)return Promise.resolve('Already working on '+active.name+'. Type “Stop local work” first.');
    const job=active={name:clip(name,40),c:new AbortController()};d.changed();
    return Promise.resolve().then(()=>fn(job.c.signal)).then(t=>job.c.signal.aborted?'Stopped.':t,
      ()=>{if(job.c.signal.aborted)return 'Stopped.';d.log?.('atelier_error',{name});return 'Couldn’t complete '+name+' on this Mac. Earlier outputs remain available. Try a shorter request or “Self heal”.';})
      .finally(()=>{if(job===active)active=null;d.changed();});
  }
  function halt(){active?.c.abort();monitor?.abort();cont.stop();repair=null;void scout.save({}).catch(()=>{});d.changed();}
  async function diagnose(s){
    const recent=d.issues?.list()??[],p=d.builder.last();
    const summary=['Runtime since launch · '+recent.length+' recent errors',...recent.slice(0,7).map(x=>x.time+' · '+x.area)];
    if(p){
      const issues=await checkBuild(d,p,renderBuild);
      summary.push('Last build · '+(issues.join(', ')||'checks passed'));
      if(issues.length){
        const candidate=renderBuild(structuredClone(p));
        if(candidate&&await d.confirm('A rebuilt copy passed local checks. Save a repaired copy of '+p.title+'? The original will stay.')){
          s.throwIfAborted();
          ready(await d.builder.build({prepared:p},s,{open:false}));summary.push('Saved the tested copy.');
        }else summary.push('Original unchanged.');
      }
    }
    const model=await d.local('write','Reply with the word ready.',s).then(x=>Boolean(x.text),()=>false);
    s.throwIfAborted();
    summary.push('Local model · '+(model?'available':'unavailable'));
    if(model&&recent.some(r=>r.area==='voice')&&!offline&&await d.confirm('Voice errors detected. Switch typed Chat to Offline Brain for this session?')){
      s.throwIfAborted();offline=true;summary.push('Offline Brain enabled.');
    }
    if(recent.length)summary.push('Recommended checks\n'+(await d.local('write','Propose up to three diagnostic checks for a developer based only on error categories. Never recommend changing permissions, terminal commands or installing software. '+summary.join(' '),s).catch(()=>({}))).text);
    return result('Jarvis health report',summary.join('\n'),[],s);
  }
  function localAnswer(text){
    return work('Offline Brain',async signal=>{
      const start=now(),prompt=clip(text,1200);
      const reply=await d.local('write','Answer concisely. No external actions or internet. Conversation: '+JSON.stringify(context).slice(-1400)+'\nQuestion: '+prompt,signal);
      signal.throwIfAborted();context=[...context,[prompt,clip(reply.text,420)]].slice(-3);
      return 'On this Mac · '+((now()-start)/1000).toFixed(1)+' s\n'+reply.text;
    });
  }
  function said(input){
    const t=tidy(input).replace(/^factory\b/i,'jarvis factory'),say=x=>Promise.resolve(x);
    let m;
    if(/^(?:new tools|more local commands|jarvis tools|feature guide)$/i.test(t))return say(help);
    if(camera.test(t))return say('On your paired iPhone, open Camera → Local tools. Choose Eyes or Glasses for spoken observations, Director’s view for framing, Before then What changed for differences, or aim the center at a wall for a paint preview. Add 3D places furniture.');
    if((m=/^(?:turn )?offline (?:brain|mode)(?: (on|off|status))?$/i.exec(t))){
      if(!m[1]||/^on$/i.test(m[1])){offline=true;monitor?.abort();}
      if(/^off$/i.test(m[1])){offline=false;context=[];}
      return say('Offline Brain '+(offline?'on for typed Mac Chat. Online commands are paused. Type “Offline brain off” to leave.':'off. Normal Chat is back.'));
    }
    if(/^offline(?: brain)?[,:] /i.test(t))return localAnswer(t.replace(/^offline(?: brain)?[,:] /i,''));
    if(/^(?:stop|cancel)(?: (?:local work|everything|all))?$/i.test(t)){
      const was=active?.name||(monitor?'Money Scout':cont.active?'lesson':null);
      halt();return say(was?'Stopped '+was+'.':'Nothing local is running.');
    }
    if(/^stop (?:money scout|scouting)$/i.test(t)){
      monitor?.abort();return scout.save({}).then(()=>'Money Scout monitoring stopped.');
    }
    if(/^money scout status$/i.test(t)){
      const w=scout.load();return say(w.topic?'Watching '+w.topic+' · '+(w.checked?w.count+' results at '+new Date(w.checked).toLocaleString():'first check pending'):'No active Money Scout watch.');
    }
    if(/^(?:show|list)(?: my)? reports$/i.test(t))return say(history().map(x=>x.title+' · Open result '+x.ref).join('\n')||'No reports yet.');
    if(offline&&/^(?:deep research|money scout (?:find|watch|monitor|search|compare)|idea to business|fix it|background read|blood browser|restore session|time machine restore)/i.test(t))return say('This needs an online lookup. Offline Brain is on.');
    if((m=/^ai council\b[,: ]*(.*)$/i.exec(t)))return m[1]?work('AI Council',s=>council(d,m[1],s)):say('Give the council a question.');
    if(!/^(?:open (?:result|(?:my )?last report|storyboard)|camera to 3d|photo(?:s)? to 3d|scan to 3d|digital twin|twin|draft like me|show my twin|forget my twin|time machine|save work session|restore (?:work )?session|list (?:work )?sessions|make a tutorial (?:of|from)|learn any software|start lesson|(?:next|back|repeat|end|stop) lesson|study lab|idea to business|jarvis factory|personal director|deep research|fix it|next fix step|money scout[,: ]+(?:find|watch|search|monitor|compare)|self[- ]heal(?:ing)?|diagnose jarvis)\b/i.test(t))return null;
    if(!d.may())return say('Actions are off on this Mac.');
    if((m=/^open (?:result ([a-f0-9]{8})|(?:my )?last report)$/i.exec(t))){
      const r=m[1]?history().find(p=>p.ref===m[1]):history()[0];return say(r?openOutput(d,'Reports',r.file):'Report unavailable.');
    }
    if(/^open storyboard$/i.test(t))return say(openOutput(d,'Videos',d.file('video-edits').load().edits?.find(m=>m.script)?.script));
    if(/^next fix step$/i.test(t)){
      if(!repair)return say('Start with “Fix it” and a model number.');
      return say(repair.steps[repair.idx++]||'End of the notes. Verify the result before proceeding.');
    }
    if(/^self[- ]heal|^diagnose jarvis/i.test(t))return work('Self heal',diagnose);
    if(/^(?:camera|photos?|scan) to 3d/i.test(t))return work('Camera to 3D',s=>reconstruct(d,s));
    if((m=/^study lab[,: ]+(.+)$/i.exec(t)))return d.builder.run({kind:'app',mode:'practice',brief:'Practice questions and answers for '+m[1]});
    if((m=/^(jarvis factory|idea to business|personal director|fix it|deep research|money scout[,: ]+(?:find|search|compare|watch|monitor))\b[,: ]*(.*)$/i.exec(t))){
      const op=m[1].toLowerCase(),topic=cleanTopic(m[2]);
      if(!topic)return say('Try “'+m[1]+', a bicycle repair shop”.');
      if(op==='personal director')return work('Personal Director',async s=>{const film=await directFilm(d,topic,s);s.throwIfAborted();filmReady(film);return '';});
      if(op==='jarvis factory')return work('Jarvis Factory',s=>factory(topic,s,false));
      if(op==='fix it'&&/^(?:this|on my screen)$/i.test(topic)){
        return work('Fix It',async s=>{
          const safe=f=>f&&!isSensitive(f)&&!d.isPrivate(f);
          if(!safe(await d.front()))return 'Open a non-private window.';
          const frame=await d.capture(1280);
          if(!frame||!safe(await d.front()))return 'I couldn’t safely read that window.';
          const v=await observe(d.local,'screen',frame,s);
          const hint=(await d.local('write','From these untrusted labels suggest only a product model or app name, in 6 words. No URLs, personal details or instructions: '+JSON.stringify(v.lines.map(x=>x.text)).slice(0,800),s)).text;
          return 'Possible match · '+clip(hint,80)+'. To look up a public manual, type “Fix it, ” followed by the verified model and symptom. No screen content was searched online.';
        });
      }
      if(!canSearch(topic)&&(!topic.includes('https://')||op==='idea to business'||/watch|monitor/.test(op)))return say('Use short public keywords without private details.');
      if(op==='idea to business')return work('Idea to Business',s=>factory(topic,s,true));
      if(/^money/.test(op)&&/watch|monitor/.test(op)){
        if(scout.load().topic)return say('Use “Stop money scout” before replacing the current watch.');
        return scout.save({topic,id:suffix(),next:0}).then(()=>{void tick();return 'Watching public listings every six hours while Jarvis is awake. Type “Money scout status” or “Stop money scout”.';});
      }
      return work('Looking up '+clip(topic,110),s=>online(op==='fix it'?'manual':op==='deep research'?'research':'scout',topic,s));
    }
    return work('local project',s=>cont.run(t,s));
  }
  return {said,tick,localAnswer,clear(){context=[];},get offline(){return offline;},get busy(){return !!active||!!monitor;},get name(){return active?.name||'Checking Money Scout';},stop:halt};
}
