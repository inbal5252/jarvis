// Additional local app templates. Only escaped text enters markup. All scripts are fixed.
import {checkPage} from './applibrary.mjs';
import {existsSync} from 'node:fs';
export function extras(mode,sections,esc){
  if(mode==='board')return `<style>.board{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px}.lane{padding:12px;background:#fff9;border-radius:16px}.task{padding:12px;background:white;border-radius:9px;box-shadow:0 3px 10px #2319050c;margin-top:12px;overflow-wrap:anywhere}.task button{padding:6px 10px;font-size:14px;margin:8px 4px 0 0}</style>
<form><input required maxlength="120" aria-label="Task" placeholder="New task"><button disabled>Add</button></form>
<p role="status"></p><div class="board">${['Planned','Doing','Done'].map((s,i)=>'<div class="lane"><b>'+s+'</b><div id="lane'+i+'"></div></div>').join('')}</div>
<script>
let items=[],queue=Promise.resolve();
const form=document.querySelector('form'),entry=form.querySelector('input'),statusLine=document.querySelector('[role=status]');
function update(){
  const snapshot=JSON.parse(JSON.stringify(items));
  statusLine.textContent='Saving…';
  queue=queue.then(()=>jarvis.save(snapshot)).then(()=>statusLine.textContent='Saved',()=>statusLine.textContent='Save failed. Keep this open.');
  paint();
}
function paint(){
  for(const div of document.querySelectorAll('.lane>div'))div.replaceChildren();
  for(const item of items){
    const box=document.createElement('div');box.className='task';box.textContent=item.text;box.append(document.createElement('br'));
    for(const n of [-1,1]){
      if(item.lane+n<0||item.lane+n>2)continue;
      const b=document.createElement('button');b.textContent=n===1?'Forward →':'← Back';
      b.onclick=()=>{item.lane+=n;update()};box.append(b);
    }
    document.querySelector('#lane'+item.lane).append(box);
  }
}
form.onsubmit=e=>{e.preventDefault();if(!entry.value.trim())return;items.push({text:entry.value.trim(),lane:0});entry.value='';update()};
jarvis.load().then(v=>{items=Array.isArray(v)?v.filter(Boolean).map(x=>({text:String(x.text||''),lane:[0,1,2].includes(x.lane)?x.lane:0})):[];paint();form.querySelector('button').disabled=false});
</script>`;
  if(mode==='timer')return `<p><label>Focus minutes <input type="number" min="1" max="120" value="25"></label></p>
<h2><output>25:00</output></h2><button id="begin">Start</button> <button id="reset">Reset</button><p role="status"></p>
<script>
const input=document.querySelector('input'),clock=document.querySelector('output'),begin=document.querySelector('#begin');
let remaining=1500,until=0,completed=0;
function show(){clock.textContent=Math.floor(remaining/60)+':'+String(remaining%60).padStart(2,'0')}
function report(){document.querySelector('[role=status]').textContent=completed+' sessions completed'}
function reset(){until=0;remaining=60*Math.max(1,Math.min(120,Math.round(+input.value||25)));begin.textContent='Start';show()}
input.onchange=reset;document.querySelector('#reset').onclick=reset;
begin.onclick=()=>{if(!remaining)reset();until=until?0:Date.now()+remaining*1000;begin.textContent=until?'Pause':'Start'};
setInterval(()=>{if(!until)return;remaining=Math.max(0,Math.ceil((until-Date.now())/1000));show();
if(!remaining){until=0;begin.textContent='Start';completed++;report();jarvis.save({completed})}},250);
jarvis.load().then(x=>{completed=Number(x?.completed)||0;report()});</script>`;
  if(mode==='practice')return `<p id="count"></p>${sections.map((s,i)=>`<section ${i?'hidden':''}><h2>${esc(s.title)}</h2><p hidden>${esc(s.body)}</p></section>`).join('')}
<button id="hint">Show answer</button> <button id="miss">Practice again</button> <button id="got">Got it</button>
<script>
const cards=[...document.querySelectorAll('section')],count=document.querySelector('#count');
let todo=cards.map((_,i)=>i);
function show(){cards.forEach((s,i)=>{s.hidden=todo[0]!==i;s.querySelector('p').hidden=true});count.textContent=todo.length?todo.length+' to practice':'Finished. Start again when ready.';
document.querySelector('#got').textContent=todo.length?'Got it':'Restart'}
document.querySelector('#hint').onclick=()=>{if(todo.length)cards[todo[0]].querySelector('p').hidden=false};
document.querySelector('#miss').onclick=()=>{if(todo.length)todo.push(todo.shift());show()};
document.querySelector('#got').onclick=()=>{if(todo.length)todo.shift();else todo=cards.map((_,i)=>i);show();jarvis.save({todo})};
jarvis.load().then(v=>{if(Array.isArray(v?.todo)&&v.todo.every(i=>Number.isInteger(i)&&cards[i]))todo=v.todo;show()});</script>`;
  return '';
}
export function inspectBuild(p,html){
  const errors=checkPage(html);
  if(!html.includes('<main')||!html.includes('</body>'))errors.push('Incomplete page');
  const ids=[...html.matchAll(/ id="([^"]+)"/g)].map(m=>m[1]);
  for(const [,id] of html.matchAll(/href="#([^"]+)"/g))if(!ids.includes(id))errors.push('Broken internal link');
  if(new Set(ids).size!==ids.length)errors.push('Duplicate controls');
  if(p.kind==='presentation'&&(!ids.includes('next')||!ids.includes('prev')))errors.push('Missing slide navigation');
  if(p.kind==='app'&&!html.includes('<button'))errors.push('Missing interaction');
  return errors;
}
export const previewOf=p=>({kind:p.kind,title:p.title,intro:p.intro,items:p.sections.slice(0,5).map(s=>s.title)});
export async function checkBuild(d,p,render){
  if(!p)return ['No build yet'];
  try{
    if(p.file){
      if(!existsSync(p.file)||d.checkRead(p.file).level!=='safe')return ['Missing or unavailable output'];
      const fs=await import('node:fs/promises');
      const html=await fs.readFile(p.file,'utf8');
      const errors=inspectBuild(p,html);
      if(html!==render(p))errors.push('Saved page differs from the checked version');
      return errors;
    }
    const a=(await d.apps.load()).find(x=>x.id===p.id);
    if(!a)return ['App missing from the library'];
    return [...inspectBuild(p,await d.apps.page(a)),...(a.errors??[]).map(()=> 'An app runtime error was recorded')];
  }catch{return ['Could not verify the saved output'];}
}
