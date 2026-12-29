// Panel-only history for local operations. Never appended to model sessions.
export function createLocalChat({changed, messages}) {
  let rows=[];
  const push=(role,text,open,preview)=>{
    if (!text) return;
    if (open) for (const r of rows) if(r.open===open) delete r.open;
    rows.push({role,text:String(text).slice(0,64000),open,...(preview?{preview}:{}),at:messages().length});
    rows=rows.slice(-30);changed();
  };
  function receive(t,run){
    const result=run(t);
    if(!result)return false;
    push('user',t);
    const pending=setTimeout(()=>push('assistant','Working on this Mac…'),1000);
    void Promise.resolve(result).then(line=>push('assistant',line),()=>push('assistant','I couldn’t complete this locally.')).finally(()=>clearTimeout(pending));
    return true;
  }
  return {
    receive,
    note({title,body,ref,preview,report}) {
      const open=report?'result-'+report:/^Your (website|app|presentation) is ready$/.test(title)?('build-'+ref):title==='Your motion graphics video is ready'?'video':title==='Your 3D model is ready'?'model':/^Goal (report ready|mode stopped)$/.test(title)?'report':undefined;
      push('assistant',(title && title !== 'Progress' ? title+'\n' : '')+body,open,preview);
    },
    clear(){rows=[];},
    view(format,pending){
      if(!rows.length)return format(messages(),{pending});
      const input=messages(),out=[];
      let start=0;
      for(const row of rows){
        const at=Math.min(row.at,input.length);
        if(at>start)out.push(...format(input.slice(start,at)));
        out.push(row);start=Math.max(start,at);
      }
      return [...out,...format(input.slice(start),{pending})].slice(-30);
    }
  };
}
