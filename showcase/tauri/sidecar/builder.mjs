import fs from 'node:fs/promises';
import path from 'node:path';
import { extras,inspectBuild,checkBuild,previewOf } from './workbench.mjs';
// Private Builder. The local model supplies copy only. Code and layout come from this file.
import { clip, tidy } from './phrases.mjs';
import { sealPage } from './playbooks.mjs';
import { inner } from './applibrary.mjs';
import { openOutput, saveOutput, suffix } from './ondevice.mjs';

export function parseBuild(text) {
  const t = tidy(text);
  if (/^(?:test|check|fix|repair|preview) (?:my |the )?last build$/i.test(t))return {op:/^preview/i.test(t)?'preview':/^(?:fix|repair)/i.test(t)?'repair':'test'};
  if (/^(?:show|list)(?: me)? (?:my )?builds$/i.test(t)) return {op:'list'};
  const ref=/^open build ([a-f0-9]{8})$/i.exec(t);
  if (ref) return {op:'open',ref:ref[1]};
  if (/^(?:stop|cancel) (?:the )?(?:builder|build)$/i.test(t)) return {op:'stop'};
  // 1 Jan: "open last <kind>" names the kind, so another kind of build is never opened in its place.
  const old = /^(?:open|show)(?: me)? (?:my |the )?(last )?(build|presentation|slide ?deck|slideshow|slides|website|web page|landing page|app)( (?:that )?(?:you|we) (?:said (?:you|we) )?(?:just )?(?:made|built|created))?$/i.exec(t);
  if (old && (old[1]||old[3])) return {op:'open',...(/^build$/i.test(old[2])?{}:{kind:kindOf(old[2])})};
  // 1 Jan: "add images" had no route. Only words that can only mean a build, so "add milk to my list" stays elsewhere.
  const add = /^(?:(?:now|and|also|please|ok(?:ay)?|can you|could you)[, ]+)*(add (?:(?:some|more|a|an|another|two|three) )*(?:(?:images?|pictures?|photos?)(?: to it)?|(?:pages?|sections?|slides?)(?: (?:about|for|on) .+)?)|add .+? to (?:the|my) (?:last )?(?:build|website|presentation|landing page))$/i.exec(t.replace(/[.!]+$/,''));
  if (add) return {op:'change',what:add[1]};
  const change = /^(?:builder[, :]+(?:change|revise|update)|(?:change|revise|update) (?:my |the )?last build)[:, ]+(.+)/i.exec(t);
  if (change) return {op:'change',what:change[1]};
  const m = /^(?:(?:start )?builder\b[:, ]*|(?:build|make|design|create|prepare)(?: me)? |i (?:want|need) )(.+)/i.exec(t);
  if (!m) return null;
  const f = /^(?:(?:build|make|create)(?: me)? )?(?:an? |the |my )?(.{0,45}?\b)?(web ?site|landing page|web page|web app|app(?:lication)?|presentation|slide ?deck|slideshow|slides)\b(.*)$/i.exec(m[1]);
  if (!f || /(?:video|animation|motion graphics|3d model|goal mode|edit|icon|logo)\b/i.test(f[1] ?? '')) return null;
  const kind = kindOf(f[2]);
  const brief = ((f[1] ?? '') + f[3].replace(/^[, :]*(?:(?:on|about|for|that|to|called|which) )?/i,'')).trim();
  // 1 Jan: a site with pages or pictures, or a "full" one, is more than the one-page template can do (it answered in 2 s with one page).
  return {op:'make',kind,brief:clip(brief,900),...(kind==='website'&&bigSite(t)?{big:true}:{})};
}
const kindOf = w => /slide|presentation/i.test(w) ? 'presentation' : /^app|web app/i.test(w) ? 'app' : 'website';
const bigSite = t => /\b(?:multi(?:ple)?[- ]?pages?|(?:several|many|\d+|two|three|four|five|six)[- ]pages?|pages|images?|pictures?|photos?)\b|\b(?:full|complete|proper|professional|real)\b[^,.]{0,30}\b(?:web ?site|site|web page|landing page)\b/i.test(t);
const esc = t => String(t).replace(/[&<>"']/g, c => '&#'+c.charCodeAt(0)+';');
const pad = i => String(i).padStart(2,'0');
const theme = t => /dark|night|black/i.test(t)?['#e3f7ee','#479b7d','#162824'] : /pink|berry|rose/i.test(t) ? ['#471d36','#ffbaca','#fff6f4'] :
  /blue|ocean|space|tech|sea/i.test(t) ? ['#102953','#9be3fb','#f2f7ff'] :
  /green|garden|plant|nature|forest/i.test(t) ? ['#133d36','#c1ee8d','#fafbef'] : ['#391e18','#ffac6e','#fff8ea'];

function layout(p) {
  const [ink,accent,paper] = theme(p.brief);
  return `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(p.title)}</title>
<style>*{box-sizing:border-box}body{--ink:${ink};--accent:${accent};--paper:${paper};margin:0;color:var(--ink);background:var(--paper);font:17px/1.48 -apple-system,system-ui,sans-serif}main{margin:auto;max-width:1400px;padding:5vw}h1,h2{font:normal clamp(42px,6.2vw,104px)/1.04 Georgia,serif;letter-spacing:-.044em;margin:.4em 0;text-wrap:balance;overflow-wrap:anywhere}h2{font-size:clamp(28px,3vw,54px)}p{max-width:57ch;text-wrap:pretty;overflow-wrap:anywhere}small,nav{font:600 13px/1.4 system-ui;letter-spacing:.08em}nav,footer{display:flex;gap:14px;align-items:center;flex-wrap:wrap;justify-content:space-between}button,input,select,a{font:inherit;color:inherit}button,a,input,select{border-radius:12px;border:1px solid;padding:12px 18px;background:transparent;text-decoration:none;min-width:0}button,a{cursor:pointer}a:hover,button:hover,.primary{background:var(--accent);color:var(--ink)}button:disabled{opacity:.42;cursor:default}.hero{display:grid;grid-template-columns:1.35fr 1fr;gap:4vw;align-items:center;padding:6vw 0}.hero p{font-size:clamp(19px,1.6vw,30px);margin-bottom:2em}svg{width:100%;display:block;border-radius:50% 50% 12px 12px}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,270px),1fr));gap:3vw}article{border-top:1px solid;padding:1.5em 0}footer{margin-top:3em}body.deck{background:var(--ink);color:var(--paper)}.deck main{min-height:100svh;display:flex;flex-direction:column;justify-content:space-between}.deck small{color:var(--accent)}[hidden]{display:none!important}.app{max-width:850px}.app section{margin:1.6em 0;border-top:1px solid;padding:1.6em 0}form,.row{display:flex;gap:8px;flex-wrap:wrap;margin:.7em 0;align-items:center}input[type=text],.row span{flex:1;min-width:140px;overflow-wrap:anywhere}input[type=number]{max-width:130px}input[type=checkbox]{width:22px;height:22px;accent-color:var(--ink)}.row:has(:checked) span{text-decoration:line-through;opacity:.6}.row{padding:10px 0;border-bottom:1px solid #8885}output{font-size:24px}progress{width:100%;accent-color:var(--accent)}@media(max-width:680px){.hero{display:block}.hero svg{width:65%;margin:28px auto 0}.deck .hero svg{max-height:22vh}.deck nav{letter-spacing:0}.deck main{padding:7vw}.hero p{margin-bottom:1.4em}}@media print{.deck .hero[hidden],.deck .hero{display:grid!important;break-after:page;min-height:85vh}.deck .hero:last-of-type{break-after:auto}.deck nav,.deck progress,footer{display:none}.deck{color:#111!important;background:white!important}.deck small{color:#222}}</style>`;
}
// Layered geometric illustrations with a different composition on each slide.
const art = i => `<svg viewBox="0 0 400 420" aria-hidden="true" style="background:var(--accent)"><circle cx="${120+i*47%175}" cy="154" r="94" fill="var(--paper)"/><g transform="rotate(${i%2?9:-9} 200 235)">${Array.from({length:13},(_,n)=>`<path d="M-50 ${228+n*15} Q ${105+i*32%210} ${65+n*22} 460 ${248+n*14}" fill="none" stroke="var(--ink)" stroke-width="${4+n*.8}"/>`).join('')}</g></svg>`;

function slides(p) {
  const rows = [{title:p.title,body:p.intro}, ...p.sections];
  return `<body class="deck"><main><progress value="1" max="${rows.length}"></progress>${rows.map((s,i)=>`<section class="hero" ${i?'hidden':''}><div><small>${pad(i+1)} / ${pad(rows.length)}</small><h1>${esc(s.title)}</h1><p>${esc(s.body)}</p></div>${art(i)}</section>`).join('')}<nav><button id="prev" disabled>← Back</button><button onclick="print()">Print / PDF</button><button id="next" class="primary">Next →</button></nav></main>
<script>let i=0;const list=document.querySelectorAll('section'),left=document.querySelector('#prev'),right=document.querySelector('#next');
function move(n){i=Math.max(0,Math.min(list.length-1,i+n));list.forEach((el,j)=>el.hidden=i!==j);left.disabled=!i;right.disabled=i===list.length-1;document.querySelector('progress').value=i+1;scrollTo(0,0)}
left.onclick=()=>move(-1);right.onclick=()=>move(1);addEventListener('keydown',e=>{if(e.key==='ArrowRight')move(1);if(e.key==='ArrowLeft')move(-1)})</script>`;
}
function website(p) {
  return `<body><main id="top"><nav><b>${esc(p.title)}</b><a href="#more">Explore ↓</a></nav><section class="hero"><div><h1>${esc(p.title)}</h1><p>${esc(p.intro)}</p></div>${art(0)}</section><div class="grid" id="more">${p.sections.map((s,i)=>`<article><small>${pad(i+1)}</small><h2>${esc(s.title)}</h2><p>${esc(s.body)}</p></article>`).join('')}</div><footer><b>${esc(p.title)}</b><a href="#top">Back to top ↑</a></footer></main>`;
}
function app(p) {
  const start = `<body><main class="app"><h1>${esc(p.title)}</h1><p>${esc(p.intro)}</p>`;
  const extra=extras(p.mode,p.sections,esc);
  if(extra)return start+extra+'</main>';
  if (p.mode === 'cards') return start + `<output></output>${p.sections.map((s,i)=>`<section ${i?'hidden':''}><h2>${esc(s.title)}</h2><p hidden>${esc(s.body)}</p></section>`).join('')}<nav><button id="flip">Show answer</button><button id="advance" class="primary">Next card →</button></nav></main>
<script>const cards=document.querySelectorAll('section'),flip=document.querySelector('#flip');let i=0;
function show(){cards.forEach((c,j)=>{c.hidden=i!==j;c.querySelector('p').hidden=true});flip.textContent='Show answer';document.querySelector('output').value=(i+1)+' / '+cards.length}
flip.onclick=()=>{const a=cards[i].querySelector('p');a.hidden=!a.hidden;flip.textContent=a.hidden?'Show answer':'Hide answer'};
document.querySelector('#advance').onclick=()=>{i=(i+1)%cards.length;show()};show()</script>`;
  const count = p.mode === 'tracker';
  return start + `<section><output aria-live="polite"></output><form><input type="text" maxlength="120" required aria-label="New entry" placeholder="New entry">${count?'<input type="number" step="any" required aria-label="Amount" placeholder="Amount">':''}<select aria-label="Category">${p.sections.map(s=>`<option>${esc(s.title)}</option>`).join('')}</select><button class="primary" disabled>Add</button></form><div id="rows"></div><p id="status" role="status"></p></section></main>
<script>const form=document.querySelector('form'),rows=document.querySelector('#rows'),statusLine=document.querySelector('#status'),amount=form.querySelector('[type=number]');let data=[],queue=Promise.resolve();
function save(){const snapshot=JSON.parse(JSON.stringify(data));queue=queue.then(()=>jarvis.save(snapshot)).then(()=>statusLine.textContent='Saved',()=>statusLine.textContent='Could not save. Keep this page open.')}
function show(){rows.replaceChildren();document.querySelector('output').value=amount?'Total '+data.reduce((a,r)=>a+r.n,0).toLocaleString():data.filter(r=>r.done).length+' / '+data.length+' complete';
for(const r of data){const line=document.createElement('label'),s=document.createElement('span'),tag=document.createElement('small');line.className='row';s.textContent=r.text;tag.textContent=r.cat;
const box=document.createElement('input');box.type='checkbox';box.checked=!!r.done;box.onchange=()=>{r.done=box.checked;show();save()};line.append(box,s,tag);if(amount)line.append(document.createTextNode(r.n.toLocaleString()));rows.append(line)}}
form.onsubmit=e=>{e.preventDefault();if(!form.elements[0].value.trim())return;data.unshift({text:form.elements[0].value.trim(),cat:form.querySelector('select').value,n:amount?Number(amount.value):0});show();save();form.reset();form.elements[0].focus()};
jarvis.load().then(v=>{data=Array.isArray(v)?v:[];show();form.querySelector('button').disabled=false},()=>statusLine.textContent='Could not load your entries.')</script>`;
}
export function renderBuild(p) {
  const html = layout(p) + (p.kind === 'app' ? app(p) : p.kind === 'presentation' ? slides(p) : website(p)) + '</body>';
  if (inspectBuild(p,html).length) throw new Error('The preview did not pass its checks.');
  return p.kind === 'app' ? html : sealPage(html);
}
export async function composeBuild(d, c, signal) {
  const {brief,kind} = c;
  const mode = c.mode||(/kanban|project board|task board|pipeline|board app/i.test(brief)?'board':/pomodoro|\btimer\b|countdown/i.test(brief)?'timer':/practice|tutor|study lab/i.test(brief)?'practice':/flash ?cards?|quiz|study cards/i.test(brief) ? 'cards' : /expense|budget|amount|calorie|cost|spent|spending|savings|miles|weight|sales|finance|money|income|revenue|quantity|water intake/i.test(brief) ? 'tracker' : 'list');
  const words=['one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve'];
  const count = kind === 'presentation' && /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)[ -]slides?\b/i.exec(brief);
  const total = count ? Number(count[1]) || words.indexOf(count[1].toLowerCase()) + 1 : null;
  if (total !== null && (total < 1 || total > 12)) throw new Error('Choose between 1 and 12 slides for a local presentation.');
  const role = kind !== 'app' ? kind === 'website' ? 'a one-page website. Write engaging copy for visitors. Give distinct sections with real detail, no invented testimonials or contact information' :
    'a slide presentation. Write a cover then one section per remaining slide. Give concrete examples and a conclusion' :
    mode === 'timer'?'a focus timer. Provide focus habits':mode === 'board'?'a project board. Provide project milestones':mode === 'cards'||mode==='practice' ? 'a study app. Each section title is one concise question. Each body is the correct answer' :
    `a ${mode==='tracker'?'numeric tracker with a running total':'checklist with completion progress'}. Each section title is a short user-selectable category. No invented features`;
  const data = await d.local('project', `Write content for ${role}. Request: ${JSON.stringify(brief)}. ${total ? `Use exactly ${total} slides in total: the cover plus ${total-1} content sections.` : 'Return 3 to 6 sections unless otherwise specified.'}`,signal);
  let sections = data.sections?.slice(0,11).map(s=>({title:clip(s.title,90),body:clip(s.body,350)})).filter(s=>s.title&&s.body);
  if (!data.title || !sections?.length) throw new Error('The draft was incomplete.');
  if (total) {
    if (sections.length < total-1) throw new Error('The draft did not contain enough slides. Please try again.');
    sections = sections.slice(0,total-1);
  }
  return {kind,mode,brief,title:clip(data.title,75),intro:clip(data.intro,200),sections};
}

export function createBuilder(d) {
  let controller=null;
  const last=()=>d.load().last;
  const stop=()=>{ controller?.abort(); };
  async function build(c, signal, {open=true}={}) {
    let p=c.prepared;
    if (!p) for(let attempt=0;attempt<2;attempt++) {
      try {
        p=await composeBuild(d,attempt?{...c,brief:clip(c.brief,750)+' Use short concrete text without placeholders or code.'}:c,signal);
        renderBuild(p);break;
      } catch(e) {
        signal.throwIfAborted();
        if(attempt || !/draft was incomplete|enough slides|preview did not pass|on-device model could not complete/i.test(String(e?.message)))throw e;
        d.log?.('builder_retry',{kind:c.kind,reason:'incomplete_local_draft'});
      }
    }
    if(!['app','website','presentation'].includes(p.kind))throw Error('Invalid type');
    signal.throwIfAborted();
    const html=renderBuild(p);
    let result;
    if (p.kind==='app') {
      const a=await d.apps.put(html,{name:p.title,about:p.brief,id:c.id});
      result={...p,id:a.id};
    } else {
      const file=await saveOutput(d,'Builder',p.kind+'-'+suffix()+'.html',html,signal);
      result={...p,file};
    }
    signal.throwIfAborted();
    result.ref=suffix();
    const {title,kind,ref,file,id}=result;
    await d.save({last:result,history:[{title,kind,ref,file,id},...(d.load().history??[])].slice(0,25)});
    signal.throwIfAborted();
    if (open) await show(result);
    return result;
  }
  /** 1 Jan: is what this entry points to still there? Never say a build is open when it is gone. */
  async function there(p) {
    if (p.file) return fs.access(p.file).then(()=>true,()=>false);
    return (await d.apps.load()).some(a=>a.id===p.id);
  }
  async function show(p) {
    if (!p) return 'No build yet.';
    if (p.file && !await there(p)) return 'I can’t find the file for “'+p.title+'” any more, so there is nothing to open.';
    if (p.file) return openOutput(d,'Builder',p.file);
    const a=(await d.apps.load()).find(a=>a.id===p.id);
    return a ? d.apps.open(a) : 'That app is no longer in your library.';
  }
  /** A checked, local preview for the Mac panel. Never accepts a path or URL from the panel. */
  async function panelPreview(ref) {
    if (!d.may()) throw new Error('Actions are off on this Mac.');
    const p = (d.load().history ?? []).find(x => x.ref === ref);
    if (!p) throw new Error('That build is no longer in your library.');
    if (p.kind === 'app') {
      const a = (await d.apps.load()).find(x => x.id === p.id);
      if (!a) throw new Error('That app is no longer in your library.');
      return {kind:'app',title:a.name,ref,html:inner(await d.apps.page(a))};
    }
    if (!p.file || path.dirname(p.file)!==path.join(d.dir,'Builder') || !p.file.endsWith('.html') || d.checkRead(p.file).level !== 'safe') throw new Error('That saved preview is unavailable.');
    const info=await fs.lstat(p.file);if(info.isSymbolicLink()||info.size>2000000)throw new Error('That saved preview cannot be opened here.');
    return {kind:p.kind,title:p.title,html:sealPage(await fs.readFile(p.file,'utf8'))};
  }
  async function run(c) {
    if (c.op==='stop') {stop(); return 'Builder stopped.';}
    if (!d.may()) return 'Actions are off on this Mac.';
    const history=d.load().history??[];
    if (c.op==='list') return history.map(p=>p.title+' · '+p.kind+' · Open build '+p.ref).join('\n')||'No builds yet.';
    if (c.op==='open' && c.ref) return show(history.find(x=>x.ref===c.ref));
    if (c.op==='open') {
      for (const p of c.kind?history.filter(x=>x.kind===c.kind):[last(),...history]) if (p && await there(p)) return show(p);
      return 'I have no '+(c.kind||'build')+' saved, so there is nothing to open.';
    }
    // 1 Jan: the template has no pictures and only one page. A helper writes those as real files, or we say so.
    if (c.op==='make' && c.big) {
      const line=d.bigJob?.('Build this website as real files in ~/Roamies/Builder (a folder of its own), with the pages and pictures asked for, check they exist, then open it: '+c.brief);
      return line ? 'That needs more than my quick one-page maker, so a Builder helper is writing it. I’ll tell you when it’s done. '+line
        : 'My quick maker only does a one-page text site, and the Builder helper isn’t available, so I haven’t made it.';
    }
    if (controller) return 'I’m already building something. Say “stop builder” to cancel it.';
    if (['test','repair','preview'].includes(c.op)){
      const p=last();
      if(!p)return 'No build yet.';
      if(c.op==='preview'){
        d.tell({ref:p.ref,preview:previewOf(p),title:'Your '+p.kind+' is ready',body:'Preview · '+p.title});
        return '';
      }
      const issues=await checkBuild(d,p,renderBuild);
      if(!issues.length)return 'Saved build passed structure, script and navigation checks. Use Open to try it.';
      if(c.op==='test')return issues.join(' · ')+'. Try “Repair my last build”.';
      c={kind:p.kind,brief:p.brief,prepared:p};
    }
    if (c.op==='change') {
      const p=last(); if (!p) return 'No build to revise yet.';
      const what=clip(c.what,320);
      if (/\b(?:images?|pictures?|photos?|pages?)\b/i.test(what)) {
        const line=p.file&&await there(p)&&d.bigJob?.('Change the '+p.kind+' saved at '+p.file+' as asked: '+what+'. Keep its text, write the result as real files in a new folder in ~/Roamies/Builder, check any pictures exist, then open it.');
        return line ? 'A Builder helper is doing that to “'+p.title+'”. I’ll tell you when it’s done. '+line
          : 'My quick maker can’t add pictures or pages, and the Builder helper isn’t available for this, so nothing changed.';
      }
      c={kind:p.kind,id:p.id,brief:clip(p.brief,420)+' Current title '+p.title+'. Preserve these sections: '+clip(p.sections.map(s=>s.title).join(', '),220)+' Requested change: '+what};
      const rename=/^(?:rename(?: it)?(?: to)?|title) (.+)$/i.exec(what);
      if(rename)c.prepared={...p,title:clip(rename[1],75)};
      if(/^(?:make it |use |change (?:the )?colou?r to )?(dark|blue|green|pink)(?: mode| theme)?$/i.test(what))
        c.prepared={...p,brief:what+' '+p.brief.replace(/dark|night|black|pink|berry|rose|blue|ocean|space|tech|sea|green|garden|plant|nature|forest/gi,'')};
    }
    if (!c.brief) return 'What should the '+c.kind+' be about?';
    const ctl=controller=new AbortController();
    d.changed();
    void build(c,ctl.signal).then(p=>{
      if (!ctl.signal.aborted) d.tell({ref:p.ref,preview:previewOf(p),title:'Your '+p.kind+' is ready',body:p.title+(p.file?' is in Roamies → Builder.':' is in Studio → Apps.')});
    }).catch(e=>{if (!ctl.signal.aborted) {
      const text=String(e?.message??''), reason=/1 and 12 slides/.test(text)?'slide_count':/local processing is unavailable/i.test(text)?'local_unavailable':/on-device model could not complete/i.test(text)?'local_declined':/draft was incomplete|enough slides/.test(text)?'incomplete_draft':/Protected output folder/.test(text)?'protected_output':/preview did not pass/.test(text)?'validation':'save_or_build';
      d.log?.('builder_failed',{kind:c.kind,reason});
      const kept=last()?' Your previous build is still available.':'';
      const body={slide_count:'Choose between 1 and 12 slides, including the cover.',local_unavailable:'Apple Intelligence is unavailable right now.',local_declined:'The local model could not complete the draft after two attempts. Try a shorter description.',incomplete_draft:'The local model returned an incomplete draft twice.',protected_output:'The output folder is protected, so I did not write there.',validation:'The draft did not pass the preview checks.',save_or_build:'I couldn’t save a checked preview.'}[reason];
      d.tell({title:'Builder stopped',body:body+kept});
    }})
      .finally(()=>{controller=null;d.changed();});
    return 'I’m building a private '+c.kind+' preview on this Mac.';
  }
  return {run,build,stop,last,show,panelPreview,async panelAction(ref,k,v) { if(!d.may())throw new Error('Actions are off.'); const p=(d.load().history??[]).find(x=>x.ref===ref&&x.kind==='app'); const a=p&&(await d.apps.load()).find(x=>x.id===p.id); if(!a)throw new Error('Unknown build.'); return d.apps.panelAction(a,k,v); },get busy(){return !!controller;},card:()=>({title:'Builder',zone:'main',aside:'On this Mac',
    note:controller?'Making your preview…':'Create a private website, tracker, checklist, study app or slide deck.',
    starts:[{text:'Website',fill:'Build a website for '},{text:'App',fill:'Build an app to track '},{text:'Presentation',fill:'Make a presentation about '},...(last()?[{text:'Revise',fill:'Change my last build: '}]:[])],
    buttons:[...(controller?[{label:'Stop',do:'builder:stop',stop:true}]:[]),...(last()?[{label:'Open last build',do:'builder:open'}]:[])]})};
}
