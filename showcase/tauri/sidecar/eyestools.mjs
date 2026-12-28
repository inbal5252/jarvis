// Camera tools in the existing paired phone page. Only the two explicit Mac
// requests carry a frame. Pixel comparisons and framing run right in the phone.
export function frameStats(px, before, w=48,h=36) {
  let sum=0, shake=0, weight=0, x=0, y=0, cells=new Array(48).fill(0);
  const gray=new Uint8Array(w*h);
  for(let i=0;i<gray.length;i++){
    const v=gray[i]=(px[4*i]*3+px[4*i+1]*6+px[4*i+2])/10;
    const a=i%w,b=Math.floor(i/w);
    sum+=v;
    if(before){
      const change=Math.abs(before[i]-v);shake+=change;
      if(change>38)cells[Math.floor(b*6/h)*8+Math.floor(a*8/w)]++;
    }
    if(!a||!b)continue;
    const edge=Math.max(0,Math.abs(v-gray[i-1])+Math.abs(v-gray[i-w])-24);
    x+=a*edge;y+=b*edge;weight+=edge;
  }
  const n=w*h, light=sum/n;
  const cue=light<48?'Add some light':light>219?'Reduce the exposure':shake/n>26?'Hold the phone steady':
    weight/n<2?'Find a sharper edge':x/weight/w<.33?'Pan left a little':x/weight/w>.67?'Pan right a little':
    y/weight/h<.28?'Tilt up slightly':y/weight/h>.72?'Tilt down slightly':'Balanced frame';
  return {gray,cue,cells,change:shake/n};
}

// Limit the preview tint to connected pixels near the selected paint sample.
export function maskPaint(pixels,w,h,i,rgb){
  const queue=[i],seen=new Uint8Array(w*h),src=pixels.slice(4*i,4*i+3);
  while(queue.length){
    const p=queue.pop();
    if(seen[p])continue;
    seen[p]=1;
    const j=p*4;
    if(Math.abs(pixels[j]-src[0])+Math.abs(pixels[j+1]-src[1])+Math.abs(pixels[j+2]-src[2])>104)continue;
    for(let k=0;k<3;k++)pixels[j+k]=.38*pixels[j+k]+.62*rgb[k];
    if(p%w>0)queue.push(p-1);if(p%w<w-1)queue.push(p+1);
    if(p>=w)queue.push(p-w);if(p<w*(h-1))queue.push(p+w);
  }
  return pixels;
}

export function lensTools(d,measure,tint){
  const $=id=>document.getElementById('lens-'+id);
  const c=document.createElement('canvas'),ctx=c.getContext('2d',{willReadFrequently:true});
  c.width=48;c.height=36;
  let baseline,prev,mode='',timer,epoch=0,last='',saidAt=0,bad=0,until=0;
  const overlay=$('compare'), tools=$('extras');
  function reset(all=false){
    epoch++;clearTimeout(timer);mode='';prev=null;last='';saidAt=0;bad=0;
    if(all)baseline=null;
    document.getElementById('lens').classList.remove('glasses');tools.hidden=true;
    overlay.hidden=true;overlay.width=1;overlay.height=1;
    d.controls();
  }
  function surface(){
    const s=d.view();
    overlay.width=Math.round(s.W);overlay.height=Math.round(s.H);overlay.hidden=false;
    return [overlay.getContext('2d'),s];
  }
  function sample(){
    const v=d.src();if(!v.w||!v.h)return;
    ctx.drawImage(v.e,0,0,48,36);
    return ctx.getImageData(0,0,48,36).data;
  }
  function notify(t,force=false){
    d.state(t);
    if(force||(last!==t&&Date.now()-saidAt>5500)){
      saidAt=Date.now();last=t;d.talk(t);
    }
  }
  async function repeat(id){
    if(id!==epoch||!mode)return;
    if(document.hidden||Date.now()>until){d.stop();return;}
    try{
      const pix=sample();
      if(pix&&!d.occupied()){
        const stats=measure(pix,prev);
        const was=prev;
        if(!was||mode==='director'||stats.change>9||Date.now()-saidAt>25000){
          prev=stats.gray;
          if(mode==='director')notify(stats.cue);
          else {
            const r=await d.send({do:'eyes'},true);
            if(epoch!==id){d.drop(r.a);return;}
            d.drop(r.a);notify(r.say);bad=0;
          }
        }
      }
    }catch{if(epoch===id){prev=null;d.state('Waiting for the Mac');if(++bad>=3){d.stop();d.state('Eyes stopped. Check the Mac.');return;}}}
    if(id===epoch)timer=setTimeout(()=>repeat(id),mode==='director'?450:1450);
  }
  function command(action,arg){
    if(action==='translate')return d.ask({do:'localTranslate',to:arg||'en'});
    d.stop();reset();
    if(action==='extras'){tools.hidden=false;return;}
    if(!d.src().w)return d.state('Wait for the camera');
    if(action==='eyes'||action==='glasses'||action==='director'){
      mode=action;until=Date.now()+15*60000;
      document.getElementById('lens').classList.toggle('glasses',action==='glasses');
      d.state(action==='director'?'Framing coach':'Looking locally…');
      repeat(epoch);
      if(action==='glasses'&&navigator.permissions?.query){
        const id=epoch;
        navigator.permissions.query({name:'microphone'}).then(p=>{if(id===epoch&&p.state==='granted')d.listen();}).catch(()=>{});
      }
      return;
    }
    if(action==='paint'){
      const [g,s]=surface(),v=d.src();
      g.drawImage(v.e,s.x,s.y,s.w,s.h);
      const a=g.getImageData(0,0,overlay.width,overlay.height);
      const colors={sage:[125,158,133],blue:[72,127,188],rose:[222,145,140],sand:[221,195,152]};
      tint(a.data,a.width,a.height,Math.floor(a.height/2)*a.width+Math.floor(a.width/2),colors[arg]||colors.sage);
      g.putImageData(a,0,0);mode='preview';d.state('Paint preview · Stop to clear');return;
    }
    if(action==='before'){
      baseline=measure(sample()).gray;return notify('Saved this view until you leave Camera.',true);
    }
    if(!baseline)return notify('Choose Before first, then return to the same angle.',true);
    const {cells}=measure(sample(),baseline);
    const blocks=cells.map((n,i)=>n>=14?i:-1).filter(i=>i>=0);
    if(blocks.length>26)return notify('The whole frame shifted. Match the first angle and lighting.',true);
    if(!blocks.length)return notify('No large visual changes detected.',true);
    const [g,s]=surface();
    g.fillStyle='rgba(70,228,196,.35)';g.strokeStyle='#b4fff3';
    for(const i of blocks){
      const rect=[s.x+i%8*s.w/8,s.y+Math.floor(i/8)*s.h/6,s.w/8,s.h/6];
      g.fillRect(...rect);g.strokeRect(...rect);
    }
    mode='preview';notify('Highlighted changes. Check for shadows or camera movement.',true);
  }
  $('more-tools').onclick=()=>{tools.hidden=!tools.hidden};
  tools.onclick=e=>{const key=e.target.dataset.tool;if(key){tools.hidden=true;command(...key.split(':'));}};
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&mode)d.stop()});
  return {reset,mode:()=>mode,active:()=>!!mode,said(w){
    const m=/^(?:(?:start|turn on|jarvis) )?(eyes|glasses|director(?:'s)? view|what changed|remember this view|reality translator|translate to (?:english|spanish|french|hebrew)|paint (?:sage|sand|blue|rose))$/.exec(w);
    if(!m)return false;
    if(/^paint /.test(m[1]))command('paint',m[1].slice(6));
    else if(/^(translate|reality)/.test(m[1]))command('translate',({spanish:'es',french:'fr',hebrew:'he'})[w.split(' ').pop()]||'en');
    else command(({ 'remember this view':'before','what changed':'after' })[m[1]]||m[1].split(' ')[0].replace("'s",''));
    return true;
  }};
}

export const toolsHTML='<canvas id="lens-compare" hidden></canvas><div id="lens-extras" hidden>'+
  Object.entries({eyes:'Eyes',glasses:'Glasses',director:'Director’s view',before:'Before',after:'What changed?','translate:en':'Translate → EN','translate:es':'→ ES','translate:fr':'→ FR','translate:he':'→ HE','paint:sage':'Paint sage','paint:blue':'Blue','paint:rose':'Rose','paint:sand':'Sand'}).map(([k,t])=>'<button class="btn" type="button" data-tool="'+k+'">'+t+'</button>').join('')+'</div>';
