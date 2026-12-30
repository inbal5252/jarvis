import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createPanelWorkspace} from '../panelworkspace.mjs';
import {APP_CATALOG,appCallGuard,connectionRows} from '../appcatalog.mjs';
const root=await fs.mkdtemp(path.join(os.tmpdir(),'jarvis-workspace-'));
try{
  const notes=[{id:'n1',text:'First note',source:'note',at:1},{id:'fact',text:'A fact',source:'user',at:2}],opens=[],saves=[];
  await fs.mkdir(path.join(root,'Builder','one'),{recursive:true});
  await fs.writeFile(path.join(root,'Builder','one','index.html'),'<h1>Hello</h1>');
  await fs.symlink('/etc/passwd',path.join(root,'Builder','private.txt'));
  const d={dir:root,checkRead:p=>({level:p.startsWith(root)?'safe':'block'}),changed:()=>{},secret:t=>t.includes('SECRET'),open:p=>opens.push(p),knowledge:{list:async({source})=>notes.filter(n=>n.source===source),remember:async(item,options)=>{saves.push({item,options});const id=item.id??'n2';notes.push({...item,id,at:3});return id;}}};
  const w=createPanelWorkspace(d);await w.refresh();
  assert.equal(w.view().files.length,1);assert.equal(w.view().notes.length,1);
  assert.equal(await w.saveNote({text:'New local note'}),'n2');assert.deepEqual(saves[0].options,{localOnly:true});
  await assert.rejects(w.saveNote({id:'fact',text:'Replace a fact'}),/no longer exists/);
  await assert.rejects(w.saveNote({text:'SECRET password'}),/password manager/);
  await assert.rejects(w.openFile('../../etc/passwd'),/Reload Files/);
  const id=w.view().files[0].id;await w.openFile(id);assert.equal(opens.length,1);
  await fs.rename(path.join(root,'Builder'),path.join(root,'old'));
  await fs.symlink(path.join(root,'old'),path.join(root,'Builder'));
  await assert.rejects(w.openFile(id),/Reload Files/);
  const v=w.view();v.notes.length=0;assert.ok(w.view().notes.length);
}finally{await fs.rm(root,{recursive:true,force:true});}
assert.ok(APP_CATALOG.length>=20);assert.equal(new Set(APP_CATALOG.map(a=>a.id)).size,APP_CATALOG.length);
const rows=[{name:'composio',enabled:true,state:'connected'}];
assert.equal(connectionRows({rows}).find(a=>a.id==='gmail').state,'unverified');
assert.equal(connectionRows({rows,checked:{gmail:{at:Date.now(),connected:true}}}).find(a=>a.id==='gmail').state,'connected');
assert.equal(connectionRows({rows,disabled:{gmail:true},checked:{gmail:{at:Date.now(),connected:true}}}).find(a=>a.id==='gmail').state,'off');
assert.equal(connectionRows({rows,checked:{gmail:{at:Date.now()-360000,connected:true}}}).find(a=>a.id==='gmail').state,'unverified');
assert.throws(()=>appCallGuard({gmail:true},'composio','COMPOSIO_MULTI_EXECUTE_TOOL',{tools:[{tool_slug:'GMAIL_FETCH_EMAILS'}]}),/Gmail is switched off/);
assert.throws(()=>appCallGuard({gmail:true},'composio','COMPOSIO_REMOTE_WORKBENCH',{code:'anything'}),/switched off/);
assert.throws(()=>appCallGuard({spotify:true},'spotify','play_music'),/Spotify/);
assert.doesNotThrow(()=>appCallGuard({gmail:true},'composio','COMPOSIO_MULTI_EXECUTE_TOOL',{tools:[{tool_slug:'GOOGLECALENDAR_EVENTS_LIST'}]}));
assert.doesNotThrow(()=>appCallGuard({},'composio','COMPOSIO_MULTI_EXECUTE_TOOL',{tools:[{tool_slug:'GMAIL_FETCH_EMAILS'}]}));
console.log('Local workspace and per-app blocking passed');

const {approvalReview}=await import('../approvalreview.mjs');
const mail=approvalReview('composio tool',JSON.stringify({tools:[{tool_slug:'GMAIL_SEND_EMAIL',arguments:{recipient_email:'reader@example.com',subject:'A test',body:'Unsent content'}}]}));
assert.equal(mail.kind,'email');assert.equal(mail.fields.find(f=>f.label==='Message').text,'Unsent content');
assert.equal(approvalReview('composio',JSON.stringify({tools:[{tool_slug:'GMAIL_FETCH_EMAILS',arguments:{query:'send reply'}}]})),null);
const calendar=approvalReview('calendar create event',JSON.stringify({title:'Local review',start:'2027-01-01T15:00:00'}));assert.equal(calendar.kind,'calendar');assert.equal(calendar.fields[0].text,'Local review');

const batch=approvalReview('composio',JSON.stringify({tools:[{tool_slug:'GMAIL_FETCH_EMAILS',arguments:{query:'nothing to approve'}},{tool_slug:'GMAIL_SEND_EMAIL',arguments:{body:'First'}},{tool_slug:'GMAIL_SEND_EMAIL',arguments:{body:'Second'}}]}));assert.equal(batch.kind,'multiple');assert.equal(batch.fields.length,2);assert.ok(batch.fields.some(f=>f.text==='Second'));
assert.equal(approvalReview('gmail: send_message',JSON.stringify({body:'x'.repeat(17000)})).tooLong,true);

const {installedAppName}=await import('../appcatalog.mjs');assert.equal(installedAppName('Google Chrome 2.app','Google Chrome'),true);assert.equal(installedAppName('Google Chrome Helper.app','Google Chrome'),false);
{let release,first=true;const notes=[];const w=createPanelWorkspace({dir:'/nonexistent-test-workspace',checkRead:()=>({level:'block'}),changed(){},knowledge:{list:()=>{if(first){first=false;return new Promise(r=>release=r);}return Promise.resolve(notes);},remember:async item=>{notes.push({...item,id:'new'});return 'new';}}});
const initial=w.refresh(),saved=w.saveNote({text:'New during refresh'});await Promise.resolve();release([]);await Promise.all([initial,saved]);assert.equal(w.view().notes[0].text,'New during refresh');}
