// One immediate goal. Uses the same local store, Command screen, working light and
// notifications as keepworking.mjs. It cannot launch agents, run commands or use the web.
import { clip, tidy } from './phrases.mjs';
import { openOutput, saveOutput, suffix } from './ondevice.mjs';
import { parseBuild } from './builder.mjs';

const minutes = {one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,a:1,an:1};
const span = /\bfor (?:up to |the next )?(\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|an?) (hours?|hrs?|minutes?|mins?)\b/i;
export function parseGoalMode(text) {
  const t = tidy(text);
  if (/^(?:goal (?:mode )?(?:status|progress)|how(?:'s| is) (?:my |the )?goal(?: mode)?(?: going)?)$/i.test(t)) return {op:'status'};
  if (/^(?:(?:open|show|read)(?: me)? )?(?:my |the )?(?:last )?goal (?:mode )?report$/i.test(t)) return {op:'report'};
  const op = /^(stop|end|cancel|pause|resume|continue) (?:the |my )?goal(?: mode)?$/i.exec(t)?.[1];
  if (op) return {op:/pause/i.test(op)?'pause':/continue|resume/i.test(op)?'resume':'stop'};
  const length = span.exec(t);
  const prefix = /^(?:(?:start|run|use|enter) )?(?:goal mode|go(?:al)?[- ]mode|gold mode|work on (?:this |my |the )?goal)\b[:, ]*/i; // "go mode": how speech heard it on 30 Dec
  if (!prefix.test(t) && !(length && /^(?:keep )?work (?:on |for )/i.test(t))) return null;
  const n = length ? minutes[length[1].toLowerCase()] ?? Number(length[1]) : 2;
  const duration = n * (/^m/i.test(length?.[2]) ? 1 : 60);
  const goal = t.replace(prefix,'').replace(span,'').replace(/^(?:keep )?work +on +/i,'').replace(/^(?:keep )?work +/i,'').replace(/^[\s,:-]*(?:(?:on|to) )?/i,'').replace(/[,\s]+$/,'');
  return {op:'start',goal:clip(goal,850),duration};
}
const running = g => g?.state === 'working';
const label = g => !g?.goal ? 'No goal yet.' : `${g.state} · ${g.parts.length} parts saved · ${g.current || g.summary || g.goal}`;
const folder='Goal reports';
export function createGoalMode(d) {
  const now=d.now ?? Date.now;
  let g=d.load().goalMode, task=null, timer, saving=Promise.resolve();
  const save=()=>{
    const copy=structuredClone(g);
    saving=saving.catch(()=>{}).then(()=>d.save({goalMode:copy}));
    d.changed();
    return saving;
  };
  function schedule() {
    clearTimeout(timer);
    if (!running(g)) return;
    timer=setTimeout(()=>void tick(),Math.min(1500,Math.max(0,g.until-now())));
    timer.unref?.();
  }
  const fileText=(state,summary)=>[
    '# '+g.goal,'Status — '+state,summary,
    g.preview ? 'Builder — '+g.preview : '',
    '## Work completed', ...g.parts.map(p=>'### '+p.task+'\n\n'+p.text),
    g.todo?.length ? '## Remaining\n'+g.todo.map(t=>'- '+t).join('\n') : '',
    'Prepared locally. Facts and claims have not been checked against live sources. No external actions were taken.',
  ].filter(Boolean).join('\n\n');
  async function finish(state,summary,signal) {
    const report=await saveOutput(d,folder,'Goal-'+g.id+'.md',fileText(state,summary),signal);
    signal.throwIfAborted();
    Object.assign(g,{state,summary,report,current:''});
    await save();
    if (!signal.aborted) d.tell({title:state==='finished'?'Goal report ready':'Goal mode stopped',body:clip(summary,160)+' Say “open my goal report”.'});
  }
  async function advance(signal) {
    const prompt = `Goal: ${JSON.stringify(g.goal)}. Work offline using only the supplied information. Make explicit assumptions. No external actions. `;
    if (g.ready) {
      const request=parseBuild(g.goal);
      if (!g.preview && request?.op==='make' && request.brief) {
        const brief=g.parts.slice(-8).map(p=>p.task+' — '+clip(p.text,420)).join('\n');
        const p=await d.builder.build({...request,brief:request.brief+'\nUse this work: '+clip(brief,2100)},signal,{open:false});
        signal.throwIfAborted();
        g.preview=p.file || 'Studio → Apps → '+p.title;
        await save();
      }
      return finish(g.ready,g.summary,signal);
    }
    if (!g.todo) {
      const plan=await d.local('plan',prompt+'Plan the work you can actually write now. Make each task a different concrete deliverable, not a request for someone else to do research.',signal);
      signal.throwIfAborted();
      const tasks=[...new Set(plan.tasks?.map(t=>clip(t,260)).filter(Boolean))].slice(0,9);
      if (!tasks.length) throw new Error('Empty plan');
      g.todo=tasks;
    } else if (g.todo.length) {
      const job=g.todo[0];
      const recent=g.parts.slice(-4).map(p=>p.task+'\n'+clip(p.text,640)).join('\n');
      const r=await d.local('write',prompt+`\nPrior work: ${JSON.stringify(recent)}\nNow produce this deliverable: ${job}. Write the actual usable material in Markdown, under 220 words. Do not repeat earlier work or just give a plan.`,signal);
      signal.throwIfAborted();
      if (!r.text?.trim()) throw new Error('Empty draft');
      if (g.parts.some(p=>p.text===r.text)) return finish('partial','I stopped because further work was repeating earlier results.',signal);
      g.parts.push({task:job,text:r.text.slice(0,5500)});
      g.todo.shift();
    } else {
      const brief=g.parts.slice(-8).map(p=>p.task+' — '+clip(p.text,350)).join('\n');
      const request=parseBuild(g.goal);
      const scope=request?.op==='make'?'Evaluate only the WRITTEN CONTENT. Builder will handle layout and implementation separately.':'';
      const review=await d.local('review',prompt+`\nReview this work: ${JSON.stringify(brief)}. ${scope} Only flag a gap if another concrete written deliverable would materially improve the result. Do not prolong a complete job.`,signal);
      signal.throwIfAborted();
      g.summary=clip(review.summary,550) || 'The local work is ready.';
      const gap=clip(review.gap,260);
      if (review.finished || !gap) g.ready='finished';
      else if (g.parts.some(p=>p.task.toLowerCase()===gap.toLowerCase()) || g.parts.length>=300) {
        g.ready='partial';
        g.summary+=' Still open: '+gap;
      } else g.todo.push(gap);
    }
    g.current=g.ready?'Preparing final files':g.todo[0] || 'Reviewing the work';
    g.failures=0;
    await save();
  }
  async function tick() {
    if (!running(g) || task) return;
    clearTimeout(timer);
    const c=task=new AbortController();
    const left=g.until-now();
    let limit;
    try {
      if (!d.may()) { g.state='paused'; g.remaining=Math.max(left,0); await save(); return; }
      if (left<=0) return await finish('time up',`Time is up. I saved ${g.parts.length} completed parts and listed what remains.`,c.signal);
      limit=setTimeout(()=>c.abort(),left);
      await advance(c.signal);
    } catch {
      if (!c.signal.aborted && running(g)) {
        if (++g.failures>=2) {
          g.state='paused';g.remaining=Math.max(0,g.until-now());
          d.tell({title:'Goal paused',body:'I couldn’t finish the next local step. Check Apple Intelligence or storage, then say “resume goal mode”.'});
        }
        await save().catch(()=>{});
      }
    } finally {clearTimeout(limit);task=null;schedule();}
  }
  async function run(c) {
    if (c.op==='status') return label(g);
    if (c.op==='report') return !d.may()?'Actions are off.':g?.report?openOutput(d,folder,g.report):label(g);
    if (c.op==='stop'||c.op==='pause') {
      if (!running(g) && !(g?.state==='paused' && c.op==='stop')) return 'No goal is running.';
      clearTimeout(timer);task?.abort();
      if (running(g)) g.remaining=Math.max(0,g.until-now());
      g.state=c.op==='stop'?'stopped':'paused';
      await save();
      return 'Goal '+g.state+'.';
    }
    if (!d.may()) return 'Actions are off on this Mac.';
    if (running(g)) return 'Already working on '+g.goal+'. Say “stop goal mode” first.';
    if (c.op==='resume') {
      if (g?.state!=='paused') return 'No paused goal.';
      g.until=now()+g.remaining;g.state='working';g.failures=0;
    } else {
      if (!c.goal) return 'Give me one goal, for example “Goal mode for two hours, draft a launch plan for my bakery”.';
      if (g?.state==='paused') return 'Resume or stop your paused goal first.';
      if (!(c.duration>=1 && c.duration<=480)) return 'Choose between one minute and eight hours.';
      g={id:suffix(),goal:c.goal,state:'working',current:'Planning',until:now()+c.duration*60000,parts:[],todo:null,failures:0};
    }
    await save();
    void tick();
    const count=Math.ceil((g.until-now())/60000);
    return 'I’ll work on this Mac for up to '+count+' minute'+(count===1?'':'s')+' and report back when I finish.';
  }
  return {run,tick,get busy(){return running(g);},status:()=>label(g),activity:()=>g?.current?g.current+' — '+clip(g.goal,110):'Working on '+clip(g?.goal||'your goal',110),card:()=>({
    title:'Goal mode',zone:'main',aside:g?.state||'On this Mac',
    note:g?.goal?g.goal:'Give me one goal. I’ll draft, review and report back. Two hours by default, up to eight.',
    lines:g?[{text:label(g),sub:running(g)?'Until '+new Date(g.until).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}):''}]:[],
    starts:running(g)||g?.state==='paused'?[]:[{text:'Start a goal',fill:'Goal mode for 2 hours, '}],
    buttons:[...(running(g)?[{label:'Pause',do:'goal:pause'}]:g?.state==='paused'?[{label:'Resume',do:'goal:resume'}]:[]),
      ...(running(g)||g?.state==='paused'?[{label:'Stop',do:'goal:stop',stop:true}]:[]),...(g?.report?[{label:'Open report',do:'goal:report'}]:[])]
  })};
}
