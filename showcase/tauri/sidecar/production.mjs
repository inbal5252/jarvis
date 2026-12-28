import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { renderMotion } from './motion.mjs';
import { probe } from './videotools.mjs';
import { suffix,saveOutput } from './ondevice.mjs';
import { clip } from './phrases.mjs';
const exec=promisify(execFile);
const mesh=fileURLToPath(new URL('./jarvis-mesh',import.meta.url));
export const photoInstructions='In Finder select 20–150 overlapping JPG, HEIC or PNG photos of one stationary object from different angles. Then type “Camera to 3D”. Photos stay on the Mac.';
export async function reconstruct(d,signal){
  const files=[...new Set(await d.selection())];
  if(files.length<20||files.length>150||files.some(f=>!/\.(jpe?g|png|heic)$/i.test(f)||d.checkRead(f).level!=='safe'))return photoInstructions;
  const dir=path.join(d.dir,'Models'), out=path.join(dir,'Scan-'+suffix()+'.usdz');
  if(d.checkWrite(out).level!=='safe')return 'That output folder is protected.';
  await fs.mkdir(dir,{recursive:true});
  if((await fs.lstat(dir)).isSymbolicLink())return 'Use the regular Models folder.';
  const work=await fs.mkdtemp(path.join(dir,'.scan-'));
  try{
    await fs.mkdir(path.join(work,'images'));
    let bytes=0;
    for(const [i,f] of files.entries()){
      signal.throwIfAborted();
      const stat=await fs.lstat(f);
      if(!stat.isFile()||stat.size>40000000||(bytes+=stat.size)>1200000000||d.checkRead(await fs.realpath(f)).level!=='safe')return photoInstructions;
      await fs.copyFile(f,path.join(work,'images',i+path.extname(f)));
    }
    const opts={cwd:work,signal,timeout:30*60000,maxBuffer:1024*1024};
    await exec(mesh,[],opts);
    const model=path.join(work,'model.usdz');
    if((await fs.stat(model)).size<1024)throw Error('Empty scan');
    signal.throwIfAborted();
    await fs.link(model,out);
    await d.file('models-made').save({file:out});
    d.tell({title:'Your 3D model is ready',body:'Reconstructed '+files.length+' views. Open the USDZ to check the geometry.'});
    return '';
  }catch(e){
    signal.throwIfAborted();
    return /unsupported|ENOENT/.test(String(e))?'Object Capture is unavailable here.':'Reconstruction did not complete. Check photo overlap, lighting, storage and background detail.';
  }finally{await fs.rm(work,{recursive:true,force:true});}
}
export async function directFilm(d, brief, signal, supplied){
  const data=supplied??await d.local('project','Storyboard a 4-scene captioned film on '+JSON.stringify(brief)+'. Each title is its full spoken line, 4 to 9 words. Each body describes the visual beat. No unsupported claims.',signal);
  const scenes=data.sections.slice(0,5).map(s=>({line:clip(s.title.replace(/[\\{}\[\]<>#*]/g,' ').replace(/\s+/g,' '),78),desc:clip(s.body,250)})).filter(s=>s.line);
  if(!scenes.length)throw Error('No scenes');
  const dir=path.join(d.dir,'Videos');
  if(d.checkWrite(path.join(dir,'film.mp4')).level!=='safe')throw Error('Blocked');
  await fs.mkdir(dir,{recursive:true});
  if((await fs.lstat(dir)).isSymbolicLink())throw Error('Blocked');
  const work=await fs.mkdtemp(path.join(dir,'.narrate-'));
  try{
    let slot=4;
    const narration=[];
    for(const [i,s] of scenes.entries()){
      signal.throwIfAborted();
      const file=path.join(work,i+'.aiff');
      await exec('/usr/bin/say',['-r','165','-o',file,'--',s.line],{signal,timeout:15000});
      const {s:duration}=await probe(file,{signal});
      slot=Math.max(slot,Math.ceil(duration+.5));narration.push(file);
    }
    const seconds=slot*scenes.length;
    if(seconds>45)throw Error('Lines too long');
    const plan={lines:scenes.map(s=>s.line),seconds,shape:/vertical|reel|tall/i.test(brief)?'tall':'wide',theme:/bold|launch|sports|energy/i.test(brief)?'pulse':'orbit',sound:true};
    const movie=await renderMotion(plan,{dir,checkWrite:d.checkWrite,signal,narration,progress:()=>{}});
    const script=await saveOutput(d,'Videos','Storyboard-'+movie.id.slice(0,8)+'.md',
      ['# '+data.title,...scenes.map((s,i)=>'## '+i*slot+' s · '+s.line+'\n\n'+s.desc)].join('\n\n'),signal);
    const store=d.file('video-edits'),old=store.load();
    await store.save({...old,edits:[{...movie,script,at:Date.now()},...(old.edits??[])].slice(0,30)});
    return {...movie,script};
  }finally{await fs.rm(work,{recursive:true,force:true});}
}
