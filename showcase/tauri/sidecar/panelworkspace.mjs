// Local workspace data for the Mac panel. No model, network, browser or arbitrary-path interface.
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
const AREAS=['Builder','Models','Videos','Goal reports','Reports','Lessons'];
const MAX_NOTE=32000;
export function createPanelWorkspace(d) {
  let cache={notes:[],files:[],at:0},refreshing=null,saving=Promise.resolve();
  const files=new Map();
  const idOf=p=>createHash('sha256').update(p).digest('hex').slice(0,20);
  async function allowed(file){
    if(d.checkRead(file).level!=='safe')return false;
    const relative=path.relative(d.dir,file);
    if(relative.startsWith('..')||path.isAbsolute(relative))return false;
    let current=d.dir;
    for(const part of ['',...relative.split(path.sep)]){
      if(part)current=path.join(current,part);
      const stat=await fs.lstat(current).catch(()=>null);
      if(!stat||stat.isSymbolicLink())return false;
    }
    return true;
  }
  async function scan(){
    const out=[],next=new Map();let seen=0;
    async function visit(dir,area,depth){
      if(!await allowed(dir))return;
      const entries=await fs.readdir(dir,{withFileTypes:true}).catch(()=>[]);
      for(const entry of entries){
        if(++seen>600)return;
        if(entry.name.startsWith('.')||entry.isSymbolicLink())continue;
        const file=path.join(dir,entry.name);
        if(entry.isDirectory()){if(depth<2)await visit(file,area,depth+1);continue;}
        if(!entry.isFile()||! /\.(?:html?|usdz|glb|gltf|obj|stl|mp4|mov|webm|pdf|pptx|md|txt)$/i.test(entry.name)||!await allowed(file))continue;
        const stat=await fs.lstat(file).catch(()=>null);if(!stat?.isFile()||stat.isSymbolicLink())continue;
        const id=idOf(file);next.set(id,file);out.push({id,name:entry.name,folder:area,at:stat.mtimeMs,size:stat.size});
      }
    }
    for(const area of AREAS)await visit(path.join(d.dir,area),area,0);
    files.clear();for(const [id,file] of next)files.set(id,file);
    return out.sort((a,b)=>b.at-a.at).slice(0,100);
  }
  async function refresh(){
    if(refreshing)return refreshing;
    refreshing=Promise.all([d.knowledge.list({source:'note',limit:300}),scan()]).then(([notes,recent])=>{
      cache={notes:notes.map(n=>({id:n.id,text:n.text,at:n.at})),files:recent,at:Date.now()};d.changed();return cache;
    }).finally(()=>{refreshing=null;});return refreshing;
  }
  async function saveNote({id,text}){
    if(typeof text!=='string'||!text.trim()||text.length>MAX_NOTE)throw Error('Write a note of up to 32,000 characters.');
    if(d.secret?.(text))throw Error('Keep passwords and access keys in your password manager.');
    const run=async()=>{
      if(id&&!(await d.knowledge.list({source:'note',limit:10000})).some(n=>n.id===id))throw Error('That note no longer exists. Reload Notes first.');
      const saved=await d.knowledge.remember({...(id?{id}:{}),text:text.trim(),source:'note'},{localOnly:true});
      if(typeof saved!=='string')throw Error(saved?.reason||'The note could not be saved.');
      if(refreshing)await refreshing;
      await refresh();return saved;
    };
    const result=saving.then(run);saving=result.catch(()=>{});return result;
  }
  async function openFile(id){
    const file=files.get(id);
    if(!file||!await allowed(file))throw Error('Reload Files and choose a file from the list.');
    const stat=await fs.lstat(file).catch(()=>null);if(!stat?.isFile()||stat.isSymbolicLink())throw Error('That file is no longer available.');
    await d.open(file);return true;
  }
  return {refresh,saveNote,openFile,view:()=>structuredClone(cache)};
}
