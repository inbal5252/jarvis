// Display names and exact Composio toolkit names. Nothing connects just by appearing here.
export const APP_CATALOG = [
  ['gmail','Gmail','Communication'],['calendar','Google Calendar','Planning','googlecalendar'],
  ['outlook','Outlook','Communication'],['slack','Slack','Communication'],['discord','Discord','Communication'],
  ['telegram','Telegram','Communication'],['whatsapp','WhatsApp','Communication'],
  ['notion','Notion','Work'],['linear','Linear','Work'],['github','GitHub','Work'],
  ['trello','Trello','Work'],['asana','Asana','Work'],['clickup','ClickUp','Work'],['todoist','Todoist','Planning'],
  ['drive','Google Drive','Files','googledrive'],['dropbox','Dropbox','Files'],['box','Box','Files'],
  ['googledocs','Google Docs','Files'],['googlesheets','Google Sheets','Files'],['airtable','Airtable','Work'],
  ['figma','Figma','Creative'],['youtube','YouTube','Creative'],['spotify','Spotify','Creative'],['zoom','Zoom','Communication'],
].map(([id,name,group,toolkit])=>({id,name,group,toolkit:toolkit??id,...(id==='whatsapp'?{note:'Business accounts only. Personal WhatsApp is not supported.'}:{})}));

// A local per-app stop. Checked at the lowest shared execution seam, including background reads.
// Remote code cannot be reliably attributed to one app, so it is blocked while any app is off.
export function appCallGuard(disabled,server,name,args={}) {
  const off=APP_CATALOG.filter(a=>disabled?.[a.id]===true);
  if(!off.length)return;
  const isComposio=String(server).toLowerCase()==='composio';
  const all=JSON.stringify({name,args}).toUpperCase();
  for(const app of off){
    const direct=[app.id,app.toolkit,app.name.toLowerCase().replaceAll(' ','-')].includes(String(server).toLowerCase());
    const hit=isComposio&&(new RegExp('(?:^|[^A-Z0-9])'+app.toolkit.toUpperCase()+'(?:_|[^A-Z0-9]|$)').test(all)||/COMPOSIO_REMOTE_(?:WORKBENCH|BASH_TOOL)/.test(name));
    if(direct||hit)throw Error(app.name+' is switched off in Connections. Turn it on there to use it.');
  }
}

export function connectionRows({rows=[],disabled={},checked={},checking=new Set()}={}) {
  const bridge=rows.find(r=>r.name==='composio');
  return APP_CATALOG.map(app=>{
    const own=rows.find(r=>r.name!=='composio'&&[app.id,app.toolkit,app.name.toLowerCase().replaceAll(' ','-')].includes(r.name.toLowerCase()));
    const off=disabled[app.id]===true||own?.enabled===false;
    // A server listing tools is not proof that a user is signed into the app.
    const proof=checked[app.id],fresh=proof&&Date.now()-proof.at<5*60_000;
    const state=off?'off':checking.has(app.id)?'checking':own?.state==='needs-login'?'needs_sign_in':own?.state==='connected'?(fresh&&proof.connected?'connected':'unverified'):own?'unavailable':bridge?.enabled&&bridge.state==='connected'?(fresh?(proof.connected?'connected':'unverified'):'unverified'):'not_connected';
    return {...app,enabled:!off,state,checkedAt:proof?.at??null};
  });
}

export function installedAppName(file,name){return file===name+'.app'||new RegExp('^'+name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+' \\d+\\.app$').test(file);}
