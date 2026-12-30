// Structured, read-only previews. Every write in a batch is shown; reads never become approvals.
export function approvalReview(question, full='') {
  let data;try{data=JSON.parse(full);}catch{}
  const kind=name=>/^GOOGLECALENDAR_.*(?:CREATE_EVENT|EVENTS_INSERT|QUICK_ADD)/i.test(name)?'calendar':/^(?:GMAIL|OUTLOOK)_.*(?:SEND|REPLY|FORWARD)/i.test(name)?'email':null;
  const writes=(Array.isArray(data?.tools)?data.tools:[]).filter(t=>kind(String(t.tool_slug??'')));
  if(writes.length>1){
    const parts=writes.map(t=>approvalReview(t.tool_slug,JSON.stringify({tools:[t]})));
    return {kind:'multiple',title:'Review '+parts.length+' actions',button:'Approve '+parts.length+' actions',fields:parts.flatMap((p,i)=>p.fields.map(f=>({...f,label:(i+1)+'. '+f.label}))),tooLong:parts.some(p=>p.tooLong)};
  }
  const type=writes.length?kind(writes[0].tool_slug):/calendar.*(?:create|insert|add).*event/i.test(question)?'calendar':/\b(?:gmail|outlook)\b.*\b(?:send|reply|forward)[_\w]*/i.test(question)?'email':null;
  if(!type)return null;
  const args=writes[0]?.arguments??data??{},fields=[];let tooLong=false;
  const add=(label,keys)=>{const k=keys.find(k=>args[k]!=null);if(k){const value=typeof args[k]==='string'?args[k]:JSON.stringify(args[k]);if(value.length>16000)tooLong=true;fields.push({label,text:String(value).slice(0,16000)});}};
  if(type==='calendar'){add('Title',['summary','title','name']);add('Starts',['start_datetime','start','start_time']);add('Ends',['end_datetime','end','end_time']);add('Time zone',['timezone','time_zone']);add('Guests',['attendees']);add('Description',['description']);}
  else{add('To',['recipient_email','to','recipients','to_email']);add('Subject',['subject']);add('Message',['body','message_body','body_html','body_text','text','message']);add('Original message',['message_id','thread_id']);}
  return {kind:type,title:type==='calendar'?'Review calendar event':'Review email',fields,tooLong};
}
