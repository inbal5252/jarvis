// A quiet standby orb and a brief dashboard entrance after a checked clap, word or button wake.
// Every card uses actual dashboard data; a new request dismisses the entrance immediately.
// It plays once per wake (state.rise, sidecar/standby.mjs). Only drawing: nothing is started or changed from here.
(() => {
  'use strict';
  const el = (tag, cls = '', text = null) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const hm = (t) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }), short = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 90);
  /** One line about a screen, or a quiet one when it has nothing. */
  function line(area, d, s, now = Date.now()) {
    if (!d) return 'Reading';
    if (area === 'home') { const e = (d.calendar?.value ?? []).filter((x) => x.end > now && x.title).sort((a, b) => a.start - b.start)[0]; const late = (s.commitments ?? []).filter((c) => c.overdue).length; return e ? `${e.start <= now ? 'Now' : hm(e.start)}  ${short(e.title)}` : late ? `${late} thing${late === 1 ? '' : 's'} late` : 'A clear calendar'; }
    if (area === 'life') { const m = d.life?.value?.metrics?.find((x) => x.key === 'sleep') ?? d.life?.value?.metrics?.[0]; return m ? (m.key === 'sleep' ? `Slept ${Math.floor(m.last)}h ${Math.round((m.last % 1) * 60)}m` : `${m.title} ${Math.round(m.last).toLocaleString('en-US')} ${m.unit ?? ''}`.trim()) : 'No health data yet'; }
    if (area === 'goals') { const h = d.goals?.habits ?? s.dash?.goals?.habits ?? [], g = d.goals?.goals ?? s.dash?.goals?.goals ?? []; return h.length ? `${h.filter((x) => x.today).length} of ${h.length} habits today` : g[0] ? `${short(g[0].title)}: ${g[0].done} of ${g[0].target ?? '?'}` : 'No goals yet'; }
    const c = d.more?.cards ?? [], big = c.find((x) => x.big), l = c.find((x) => x.lines?.length), n = c.find((x) => x.note); return big ? `${short(big.title)}: ${short(big.big)}` : l ? short(l.lines[0].text) : n ? short(n.note) : 'Nothing new';
  }
  let api = null, box = null, bed = null, played = 0, from = 0;
  function clearBed() {
    bed?.remove();bed=null;document.documentElement.classList.remove('in-standby');
    const frame=document.getElementById('frame');if(frame)frame.inert=false;
  }
  function wait(s) {
    if(bed)return;
    if(box){box.remove();box=null;}
    document.documentElement.classList.add('in-standby');
    const frame=document.getElementById('frame');if(frame)frame.inert=true;
    bed=el('section','standby');bed.setAttribute('aria-label','Jarvis standby');
    const orb=el('button','sb-core');const diameter=({small:220,default:280,large:350})[s.workspaceAppearance?.orbSize]??280;orb.style.width=diameter+'px';orb.style.height=diameter+'px';orb.type='button';orb.setAttribute('aria-label','Wake Jarvis');
    orb.append(el('span','sb-glow'),el('span','sb-light'));
    const weave=el('span','sb-weave');for(let i=0;i<12;i++){const loop=el('i','sb-loop');loop.style.setProperty('--ring',i);weave.append(loop);}orb.append(weave);
    let drag=null,moved=false,rx=0,ry=0;
    orb.addEventListener('pointerdown',e=>{drag={x:e.clientX,y:e.clientY};moved=false;orb.setPointerCapture?.(e.pointerId);});
    orb.addEventListener('pointermove',e=>{if(!drag)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;if(Math.abs(dx)+Math.abs(dy)>4)moved=true;rx+=dy*.5;ry+=dx*.5;weave.style.transform='rotateX('+rx+'deg) rotateY('+ry+'deg)';drag={x:e.clientX,y:e.clientY};});
    orb.addEventListener('pointerup',()=>{drag=null;});orb.addEventListener('click',()=>{if(!moved)api.standby(true);});
    const hint=s.standbyWake?(s.standbyClap===false?'Say “Hey '+s.standbyWake+'”':'Clap twice or say “Hey '+s.standbyWake+'”'):(s.standbyClap===false?'Press Open Jarvis to wake':'Clap twice to wake');
    const exit=el('button','sb-exit','Stop listening');exit.type='button';exit.addEventListener('click',()=>api.standby(false));
    const open=el('button','sb-open','Open Jarvis');open.type='button';open.addEventListener('click',()=>api.standby(true));
    bed.append(open,orb,el('h2','','Standby'),el('p','',hint),exit);document.body.append(bed);orb.focus({preventScroll:true});
  }
  function end(area = null) {
    if (!box) return; const was = box; box = null; if (area) api.go(area);api.restore?.(); was.classList.add('out');setTimeout(()=>was.remove(),220);
  }
  function play(s) {
    clearBed();box?.remove();from=Date.now();box=el('section','rise');box.setAttribute('aria-label','Jarvis is awake');
    const list = api.areas(), h = new Date().getHours(), top = el('div', 'r-top'), core = el('div', 'r-core'), orb = el('span', 'd-orb'); orb.setAttribute('aria-hidden', 'true'); core.append(el('i', 'r-ring'), el('i', 'r-ring two'), orb);
    const words=el('div','r-words');words.append(el('h2','','Ready when you are'),el('p','',new Date().toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long'})+'  ·  '+hm(Date.now())));top.append(core,words);
    const grid = el('div', 'r-grid'); list.forEach(([id, name], i) => { const b = el('button', 'r-card'); b.type = 'button'; b.dataset.area = id; b.style.setProperty('--i', i); const head = el('span', 'r-name'); head.append(api.icon(id), el('b', '', name)); b.append(head, el('span', 'r-line')); b.lastChild.dir = 'auto'; b.addEventListener('click', () => end(id)); grid.append(b); });
    const foot=el('button','r-home','Continue conversation');foot.type='button';foot.addEventListener('click',()=>end('chat'));box.append(top,grid,foot);document.body.append(box);fill(s);if(!box)return;
    // Each card starts in the middle of him and flies to its place.
    const c = core.getBoundingClientRect(), x = c.left + c.width / 2, y = innerHeight / 2; for (const b of grid.children) { const r = b.getBoundingClientRect(); b.style.setProperty('--dx', `${Math.round(x - r.left - r.width / 2)}px`); b.style.setProperty('--dy', `${Math.round(y - r.top - r.height / 2)}px`); }
    top.style.setProperty('--mid',`${Math.round(y-c.top-c.height/2)}px`);const current=box;requestAnimationFrame(()=>{if(box!==current)return;current.classList.add('go');api.paint?.(s.rise);});
  }
  function fill(s) {
    if (!box) return; const d = s.dash; for (const b of box.querySelectorAll('.r-card')) { const a = b.dataset.area, t = line(a, d?.screens?.[a] ?? (d?.area === a ? d : null), s), n = b.lastChild; if (n.textContent !== t) n.textContent = t; }
    const st = s.interaction?.state; box.querySelector('.d-orb').dataset.mood = st === 'speaking' ? 'speaking' : s.busy ? 'busy' : 'idle';
    if(s.busy)end(); // Actual conversation resumes immediately; the animation never holds a request.
  }
  window.Rise={init:a=>{api=a;},state(s){if(!api)return;if(s.standby)return wait(s);if(bed)clearBed();if(s.rise&&s.rise!==played){played=s.rise;play(s);}else fill(s);},end,get on(){return !!box||!!bed;},line};
  addEventListener('keydown',e=>{if((bed||box)&&e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();if(bed){api.standby(false);clearBed();}else end();}},true);
})();
