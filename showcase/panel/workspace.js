// The everyday Mac workspace. Values and actions belong to the sidecar; empty screens stay empty.
(() => {
  window.PanelWorkspace = ({el,icon,send,act,show,get,voiceSettings,settings,legacy,fill}) => {
    let selected=null,noteDraft='',noteEditor=null,search='',fileFolder='All';
    const levels=Array(32).fill(0),levelHeight=v=>(2+Math.max(0,Math.min(1,v))*42)+'px';
    const text=(tag,value,cls='')=>el(tag,{className:cls,textContent:value});
    const button=(label,fn,cls='')=>el('button',{type:'button',className:'workspace-button '+cls,on:{click:fn}},label);
    const heading=(title,sub,action)=>el('header',{className:'workspace-heading'},el('div',{},text('h2',title),sub?text('p',sub):null),action);
    const empty=message=>text('p',message,'workspace-empty');
    const section=(title,...content)=>el('section',{className:'workspace-section'},text('h3',title),...content);
    const date=t=>t?new Date(t).toLocaleDateString(undefined,{month:'short',day:'numeric'}):'';
    const jobs=()=>get().jobs??[];
    const data=()=>get().workspaceData??{notes:[],files:[]};
    const dash=()=>get().workspaceHome??get().dash??{};
    const status=()=>get().localWork||get().status?.text||'Ready';
    const refresh=()=>send({type:'panel_workspace',action:'refresh'});
    const ask=t=>{show('chat');fill(t);};
    const switcher=(name,on,fn)=>el('button',{type:'button',className:'workspace-switch',role:'switch','aria-label':name,'aria-checked':String(!!on),on:{click:fn}});
    const row=(main,secondary,control)=>el('div',{className:'workspace-row'},el('div',{},text('p',main),secondary?text('small',secondary):null),control);
    function approvals(){return (get().asks??[]).map(a=>section(a.review?.title??'Your approval',...(a.review?.fields?.length?a.review.fields.map(f=>el('div',{className:'workspace-approval-field'},text('small',f.label),text('p',f.text))):[text('p',a.text)]),...a.choices.map((label,choice)=>button(a.review?(choice===0?(a.review.button||(a.review.kind==='calendar'?'Add to calendar':'Send email')):'Cancel'):label,()=>send({type:'panel_approval',id:a.id,choice}),choice===0?'primary':''))));}
    function work(){const s=get();return section('Working on',s.localWork?text('p',s.localWork):empty('Nothing running.'),s.localWork?button('Stop',()=>act('stop')):null,...(s.card?[legacy.card()]:[]));}
    function today(){const s=get(),items=(s.commitments??[]).filter(c=>!c.due||new Date(c.due).toDateString()===new Date().toDateString()||c.overdue);return section('Today',...(items.length?items.slice(0,5).map(c=>row(c.text,c.when,button('Done',()=>act('done:'+c.id)))):[empty('Nothing due today.')]),...(dash().calendar?.value??[]).filter(e=>new Date(e.start).toDateString()===new Date().toDateString()).slice(0,3).map(e=>row(e.title,new Date(e.start).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}))));}
    function music(){const m=dash().music?.value;return section('Now playing',m?.track?row(m.track,[m.artist,m.state==='paused'?'Paused':''].filter(Boolean).join(' · ')):empty('Nothing playing.'));}
    function rail(){return el('aside',{className:'workspace-rail',id:'workspace-chat-rail'},...approvals(),today(),music(),work());}
    function notes(){
      const all=data().notes.filter(n=>!search||n.text.toLowerCase().includes(search.toLowerCase()));
      if(!noteEditor){noteEditor=el('textarea',{id:'workspace-note','aria-label':'Note',placeholder:'Write a note…',maxLength:32000,on:{input:e=>{noteDraft=e.target.value;}}});}
      const choose=n=>{selected=n.id;noteDraft=n.text;noteEditor.value=noteDraft;legacy.render('workspace-note');};
      const fresh=()=>{selected=null;noteDraft='';noteEditor.value='';legacy.render('workspace-note');};
      const q=el('input',{type:'search',value:search,placeholder:'Search notes','aria-label':'Search notes',on:{input:e=>{search=e.target.value;legacy.render('workspace-note-search');}},id:'workspace-note-search'});
      return [heading('Notes','Saved on this Mac',button('New note',fresh)),el('div',{className:'workspace-notes'},el('aside',{},q,...all.map(n=>button(n.text.split('\n')[0].slice(0,90)||'Note',()=>choose(n),selected===n.id?'selected':'')),!all.length?empty('No notes found.'):null),el('div',{className:'workspace-note-editor'},noteEditor,el('footer',{},text('span',selected?'Editing saved note':'New note'),button('Save note',()=>send({type:'panel_workspace',action:'save_note',id:selected,text:noteDraft}),'primary'))))];
    }
    function tasks(){
      const s=get(),base=new Date();base.setHours(0,0,0,0);const day=t=>Math.floor((new Date(t).setHours(0,0,0,0)-base)/86400000);
      const buckets=[['Today',c=>!c.due||day(c.due)<=0],['Tomorrow',c=>c.due&&day(c.due)===1],['Later',c=>c.due&&day(c.due)>1]];
      return [heading('Tasks',null,button('New task',()=>ask('Remind me to '))),el('div',{className:'workspace-task-columns'},...buckets.map(([title,filter])=>section(title,...((s.commitments??[]).filter(filter).map(c=>row(c.text,c.when,el('input',{type:'checkbox','aria-label':'Complete '+c.text,on:{change:()=>act('done:'+c.id)}})))),!(s.commitments??[]).some(filter)?empty('Nothing here.'):null))),work(),section('Done today',...(s.doneToday?.length?s.doneToday.map(c=>row(c.text,date(c.at))):[empty('No completed tasks today.')]))];
    }
    function prepared(){
      const cards=get().dash?.prepared??[];
      return section('Needs you',...(cards.length?cards.map(c=>el('div',{className:'workspace-prepared'},text('h4',c.title),text('p',c.note),...(c.buttons??[]).map(b=>button(b.label,()=>send({type:'dash',do:'more',area:'prepared',what:b.do}))),...(c.starts??[]).map(b=>button(b.text,()=>ask(b.fill))))):[empty('Nothing waiting for you.')]));
    }
    function overview(){
      const s=get(),d=dash();
      return [heading('Overview',new Date().toLocaleDateString(undefined,{weekday:'long',month:'long',day:'numeric'})),el('div',{className:'workspace-overview'},today(),...approvals(),prepared(),
        section('Automations',text('p',jobs().filter(j=>!j.paused).length+' enabled'),button('Open workflows',()=>show('workflows'))),
        section('Inbox',...(d.mail?.value?.length?d.mail.value.slice(0,3).map(m=>row(m.subject||m.title,m.from)):[empty(d.mail?.state==='not_connected'?'Mail is not connected.':'No mail loaded.')])),
        section('This week',...(s.commitments??[]).filter(c=>c.due&&c.due<Date.now()+7*86400000).slice(0,5).map(c=>row(c.text,date(c.due)))),
        section('Connected apps',...(s.appConnections??[]).filter(c=>c.enabled&&c.state==='connected').map(c=>row(c.name,'Available')),button('Open connections',()=>show('appconnections'))))];
    }
    function workflows(){return [heading('Workflows','Your saved scheduled work',button('New workflow',()=>ask('Schedule a recurring task: '))),...(jobs().length?jobs().map(j=>section(j.title,row(j.paused?'Paused':'Enabled',[j.repeat,j.next].filter(Boolean).join(' · '),switcher(j.title,!j.paused,()=>act('job:'+(j.paused?'resume:':'pause:')+j.id))),j.last?text('p',j.last):empty('No run recorded yet.'),j.bad?text('p','The last run needs attention.'):null,button('Run now',()=>act('job:run:'+j.id)))):[empty('No scheduled workflows yet.')]),section('Waiting',get().localWork?text('p',get().localWork):empty('Nothing waiting.')),button('Teach a workflow',()=>ask('Teach once'))];}
    function filesPage(){
      const list=data().files.filter(f=>fileFolder==='All'||f.folder===fileFolder);
      const folders=['All',...new Set(data().files.map(f=>f.folder))];
      const rows=list.map(f=>el('tr',{},text('td',f.name),text('td',f.folder),text('td',date(f.at)),el('td',{},
        button('Open',()=>send({type:'panel_workspace',action:'open_file',id:f.id})),
        button('Ask',()=>ask('Tell me about my '+f.folder+' file '+f.name)))));
      const table=el('table',{},el('thead',{},el('tr',{},...['Name','Folder','Modified',''].map(t=>text('th',t)))),el('tbody',{},...rows));
      const side=el('aside',{},...folders.map(folder=>button(folder,()=>{fileFolder=folder;legacy.render();},fileFolder===folder?'selected':'')));
      return [heading('Files','Recent things made by Jarvis on this Mac',button('Refresh',refresh)),el('div',{className:'workspace-files'},side,el('div',{},table,!list.length?empty('No generated files here yet.'):null))];
    }
    function voice(){const s=get(),speaking=s.interaction?.state==='speaking',listening=s.openLine?.on||s.interaction?.state==='listening';return [heading('Voice',listening?'Listening':speaking?'Speaking':'Ready'),el('div',{className:'workspace-voice'},el('div',{className:'workspace-voice-main'},el('div',{className:'workspace-orb','data-mood':speaking?'speaking':listening?'listening':'idle','aria-hidden':'true'}),el('div',{className:'workspace-waveform','aria-label':'Live audio level'},...levels.map(v=>{const bar=el('i');bar.style.height=levelHeight(v);return bar;})),text('p',listening?'I’m listening.':'Start a conversation.'),button(listening?'Stop listening':'Talk freely',()=>act('openline'),'primary'),el('div',{className:'workspace-transcript'},...(s.chat?.messages??[]).slice(-6).map(m=>text('p',m.text,m.role==='user'?'me':'')))),el('aside',{className:'workspace-voice-settings'},...voiceSettings()))];}
    function connections(){
      const apps=get().appConnections??[],groups=[...new Set(apps.map(a=>a.group))];
      const labels={connected:'Connected · checked recently',not_connected:'Not connected',unverified:'Sign-in not checked',needs_sign_in:'Sign in again',off:'Off in Jarvis',unavailable:'Unavailable',checking:'Checking sign-in…'};
      const appRow=a=>{
        const details=el('div',{},text('p',a.name),text('small',labels[a.state]??'Not checked'),a.note?text('small',a.note):null);
        const controls=el('div',{},
          el('button',{type:'button',className:'workspace-button',disabled:a.state==='checking',on:{click:()=>send({type:'panel_connection',app:a.id,action:'check'})}},a.state==='checking'?'Checking…':'Check'),
          a.state!=='connected'?button('Connect',()=>send({type:'panel_connection',app:a.id,action:'connect'})):null,
          switcher('Use '+a.name,a.enabled,()=>send({type:'panel_connection',app:a.id,action:'toggle',on:!a.enabled})));
        return el('div',{className:'workspace-row'},el('img',{src:'app-icons/'+a.toolkit+'.svg',alt:'',loading:'lazy'}),details,controls);
      };
      const list=el('div',{className:'workspace-apps'},...groups.map(group=>section(group,...apps.filter(a=>a.group===group).map(appRow))));
      return [heading('Connections','Turning an app off stops Jarvis using it. Sign-in stays yours.'),list,section('Other connections',button('Manage servers',()=>show('connections')))];
    }
    function settingsPage(){const s=get();return [heading('Settings'),section('Startup',s.login?row('Open Jarvis at login',null,switcher('Open at login',s.login.on,()=>act('login'))):empty('Startup controls are unavailable.')),section('Conversation',row('Wake word',s.voice?.wakeName?s.voice.wakeName:null,switcher('Wake word',s.voice?.wakeWord,()=>act('wakeword'))),row('Double clap in standby',null,switcher('Double clap in standby',s.standbyClap!==false,()=>act('standbyclap'))),button('Voice and listening',()=>show('listening')),button('Voice settings',()=>show('speaking'))),section('Appearance',row('Orb size',null,el('div',{},...['small','default','large'].map(orbSize=>button(orbSize==='default'?'Medium':orbSize[0].toUpperCase()+orbSize.slice(1),()=>send({type:'panel_personalize',orbSize}),s.workspaceAppearance?.orbSize===orbSize?'selected':'')))),row('Accent color',null,el('div',{},...['blue','ice','teal','violet'].map(accent=>button(accent[0].toUpperCase()+accent.slice(1),()=>send({type:'panel_personalize',accent}),s.workspaceAppearance?.accent===accent?'selected':'')))),button('Character and window',()=>show('appearance'))),section('Quick actions',...(s.quickActions??[]).map(a=>row(a.title,null,el('div',{},button('Use',()=>send({type:'quick_action',id:a.id})),switcher(a.title,a.on,()=>send({type:'quick_action_toggle',id:a.id,on:!a.on})))))),section('Controls',button('Shortcuts',()=>show('shortcuts')),button('Permissions and privacy',()=>show('general'))),section('All tools',...legacy.areas().map(([id,name])=>button(name,()=>{send({type:'dash',do:'area',area:id});if(get().dash)get().dash.area=id;show('home');legacy.render();}))),section('Advanced',button('AI and connected services',()=>show('model')),button('Abilities',()=>show('abilities')),button('Recent activity',()=>show('activity')),button('About Jarvis',()=>show('about')))];}
    const pages={notes,tasks,overview,workflows,files:filesPage,voice,appconnections:connections,workspaceSettings:settingsPage};
    const NAV=[['chat','Chat','chat'],['voice','Voice','mic'],['notes','Notes','memory'],['tasks','Tasks','list'],['overview','Overview','home'],['workflows','Workflows','abilities'],['files','Files','folder'],['appconnections','Connections','connect'],['standby','Standby','moon'],['workspaceSettings','Settings','gear']];
    let navigation=null;
    function chrome(tab){
      const frame=document.getElementById('frame');if(!frame)return;
      frame.classList.add('workspace-ui');
      const colors={blue:'64,155,255',ice:'131,222,255',teal:'61,209,191',violet:'151,157,255'};
      frame.style.setProperty('--workspace-color',colors[get().workspaceAppearance?.accent]??colors.blue);
      frame.style.setProperty('--workspace-orb-scale',({small:.8,default:1,large:1.25})[get().workspaceAppearance?.orbSize]??1);
      if(!navigation){navigation=el('nav',{className:'workspace-nav','aria-label':'Jarvis workspace'},...NAV.map(([id,label,pic])=>el('button',{type:'button','data-workspace-page':id,on:{click:()=>{if(id==='standby')send({type:'dash',do:'standby',on:true});else show(id);}}},icon(pic),text('span',label))),el('footer',{className:'workspace-profile'}));document.querySelector('.side').append(navigation);}
      navigation.querySelector('footer').textContent=get().dash?.user||get().userName||'';
      navigation.querySelectorAll('[data-workspace-page]').forEach(n=>{const selected=n.dataset.workspacePage===tab||(n.dataset.workspacePage==='workspaceSettings'&&!NAV.some(([id])=>id===tab));if(selected)n.setAttribute('aria-current','page');else n.removeAttribute('aria-current');});
      frame.dataset.workspacePage=tab;
      const existing=document.getElementById('workspace-chat-rail');if(tab==='chat'){const next=rail();if(existing)existing.replaceWith(next);else document.getElementById('pane-chat')?.append(next);}else existing?.remove();
    }
    return {pages,chrome,refresh,saved:id=>{selected=id;},rail,meter:v=>{levels.shift();levels.push(v);document.querySelectorAll('.workspace-waveform i').forEach((bar,i)=>{bar.style.height=levelHeight(levels[i]);});}};
  };
})();
