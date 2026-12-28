// Local business records. Amounts are integer minor units. Quotes never count as receipts.
import {randomUUID} from 'node:crypto';
export const currencies={'$':'USD','€':'EUR','£':'GBP','₪':'ILS',USD:'USD',EUR:'EUR',GBP:'GBP',ILS:'ILS'};
export function amount(unit,n){
  const match=/^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(n.replaceAll(',',''));
  if(!match||!currencies[unit.toUpperCase()]||(+match[1]===0&&!(+match[2])))throw Error('Use an amount greater than zero, with at most two decimal places.');
  return {currency:currencies[unit.toUpperCase()],cents:+match[1]*100+Number((match[2]||'').padEnd(2,'0'))};
}
export const money=a=>a.currency+' '+(a.cents/100).toFixed(2);
export const phases=['lead','draft','contacted','negotiating','agreed','delivered','invoiced','paid','lost'];
const key=s=>s.toLocaleLowerCase().replace(/\s+/g,' ').trim();
export function period(name,now){
  const end=now+1,start=new Date(now);
  if(/48/.test(name))return [now-48*3600000,end];
  if(/month/.test(name))start.setDate(1);
  else if(/week/.test(name))start.setDate(start.getDate()-((start.getDay()+6)%7));
  else start.setHours(0,0,0,0);
  start.setHours(0,0,0,0);return [+start,end];
}
export function businessRecords(store,now=Date.now){
  let chain=Promise.resolve();
  const read=()=>({deals:[],receipts:[],drafts:[],rates:[],...store.load()});
  const mutate=fn=>{
    const next=chain.catch(()=>{}).then(async()=>{
      const data=structuredClone(read()),out=await fn(data);
      await store.save(data);return out;
    });chain=next;return next;
  };
  const choose=(data,q)=>{
    const hits=data.deals.filter(d=>d.id===q||key(d.name)===key(q));
    if(hits.length!==1)throw Error(hits.length?'Use the unique deal ID.':'No deal with that name. Try “Add deal Brand”.');
    return hits[0];
  };
  return {read,mutate,choose,
    add:name=>mutate(data=>{
      name=name.trim().slice(0,70);
      if(!name||data.deals.some(x=>key(x.name)===key(name)))throw Error('Choose a new deal name.');
      if(data.deals.length>=200)throw Error('Deal list is full.');
      const deal={id:randomUUID().slice(0,8),name,stage:'lead',history:[],created:now(),tasks:[]};
      data.deals.push(deal);return deal;
    }),
    phase:(q,stage)=>mutate(data=>{
      if(!phases.includes(stage))throw Error('Use '+phases.join(', '));
      const deal=choose(data,q);
      if(stage==='paid')throw Error('Use “Track earnings” to record money actually received. A quote is not payment.');
      deal.history.push({stage:deal.stage,at:now()});deal.stage=stage;return deal;
    }),
    receipt:(q,value,refund=false)=>mutate(data=>{
      const deal=choose(data,q),cents=refund?-value.cents:value.cents;
      const duplicate=data.receipts.find(r=>r.deal===deal.id&&r.currency===value.currency&&r.cents===cents&&now()-r.at<120000);
      if(duplicate)return {duplicate:true};
      data.receipts.push({id:randomUUID().slice(0,8),deal:deal.id,...value,cents,at:now(),source:'manual'});
      if(!refund)deal.stage='paid';
      return {duplicate:false};
    }),
    summary(range='this month'){
      const data=read(),[start,end]=period(range,now()),totals={};
      for(const r of data.receipts)if(r.at>=start&&r.at<end)totals[r.currency]=(totals[r.currency]||0)+r.cents;
      const values=Object.entries(totals).map(([currency,cents])=>money({currency,cents}));
      return 'Received '+range+' · '+(values.join(' · ')||'no payments recorded')+
        '. Manually recorded gross receipts minus recorded refunds. Fees and taxes are not deducted.\n'+
        data.deals.filter(d=>!['paid','lost'].includes(d.stage)).length+' pending deals. Quotes and invoices are excluded.';
    },
    list(){
      return read().deals.map(d=>d.name+' · '+d.stage+(d.quote?' · quoted '+money(d.quote):'')+(d.follow?' · follow up '+new Date(d.follow).toLocaleDateString():'' )+' · '+d.id).join('\n')||'No deals yet. Try “Add deal Example Brand”.';
    }
  };
}
