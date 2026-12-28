// These two functions also run verbatim in the camera. No network, keys or camera frame needed.
export function modelSubject(words) {
  const t = String(words).trim().replace(/^(?:(?:hey|ok|okay|please|jarvis|can you|could you)[, ]+)+/i, '')
    .replace(/[.!?]+$/, '').replace(/\bthree[- ]d\b/gi, '3D')
    .replace(/ (?:right here|here|there|on (?:the |my )?(?:desk|floor|table)|in (?:my |the )?room|for me)$/i, '');
  const m = /^(?:turn|convert|make) (.{1,120}?) into (?:a )?(?:3 ?d model|hologram)$/i.exec(t)
    || /^(?:make|build|create|generate|draw|render|show|give|add|put|place|drop|insert)(?: me)? (?:an? |the )?(?:(?:3 ?d|virtual|holographic)(?: (?:model|version|view|picture|hologram))?|hologram|model of)(?: of)? (?:an? |the )?(.{1,120})$/i.exec(t)
    || /^(?:make|build|create|generate|draw|render|show|give|add|put|place)(?: me)? (?:an? |the )?(.{1,120}?) (?:3 ?d model|in 3 ?d|in ar|as a (?:3 ?d model|hologram))$/i.exec(t)
    || /^(?:3 ?d model of|visuali[sz]e) (?:an? |the )?(.{1,120})$/i.exec(t);
  if (m) return m[1].replace(/ in (?:3 ?d|ar)$/i, '');
  return null;
}

export function instantModel(subject) {
  if (typeof subject !== 'string' || subject.length > 150) return null;
  const key = subject.toLowerCase().trim().replace(/[.!?]+$/, '').replace(/^(?:add|put|place|show me|build|make|create) /, '')
    .replace(/^(?:an? |the )/, '').replace(/ (?:here|on (?:my |the )?(?:table|desk|floor))$/, '').replace(/[.!?]+$/, '');
  const parts = [], white = '#edf3fa', dark = '#1e3047', orange = '#ff6038', blue = '#30c9ef';
  const part = (shape, at, size, color, opts) => parts.push({
    shape, at, size, color, turn: [0,0,0], label: '', clear: 0, glow: false, spin: 0, orbit: 0, beat: 0, ...opts,
  });
  const sphere = (x,y,z,d,c,o) => part('sphere', [x,y,z], [d,d,d], c, o);
  const box = (x,y,z,w,h,d,c,o) => part('box', [x,y,z], [w,h,d], c, o);
  const model = (name, cm, say, real = false) => ({ name, cm, parts, preset: key, real, say, where: null });
  if (key==='desk'){
    box(0,.62,0,1,.045,.48,'#b17c49');
    for(const x of [-.44,.44])for(const z of [-.18,.18])box(x,.30,z,.038,.6,.038,dark);
    return model('Desk',120,'A wooden desk, 120 centimeters wide.',true);
  }
  if (key==='lamp'){
    part('cylinder',[0,.018,0],[.24,.036,.24],dark);part('cylinder',[0,.41,0],[.022,.8,.022],dark);
    part('cylinder',[0,.87,0],[.36,.24,.36],'#f6d495');sphere(0,.78,0,.11,'#fff3bb',{glow:true});
    return model('Floor lamp',150,'A warm lamp for the corner.',true);
  }
  if (key==='planter'){
    part('cylinder',[0,.17,0],[.44,.34,.44],'#bf6449');
    for(let j=0;j<8;j++)part('sphere',[.13*Math.cos(j),.52,.13*Math.sin(j)],[.08,.5,.16],j%2?'#387252':'#78aa55',{turn:[0,j*48,30*Math.cos(j)]});
    return model('Planter',60,'A terracotta planter.',true);
  }
  if (/^(?:solar system|planets|our solar system)$/.test(key)) {
    sphere(0,.13,0,.135,'#ffb436',{ glow: true, label: 'Sun' });
    const colors = ['#b9a090','#ffce87','#278df7','#ff6249','#e8a062','#f5cf8e','#62e7dd','#475bee'];
    'Mercury Venus Earth Mars Jupiter Saturn Uranus Neptune'.split(' ').forEach((label,i) => {
      const r = .096 + i*.054, angle = i*2.4, orbit = 35/(i+1);
      const x = r*Math.cos(angle), z = r*Math.sin(angle);
      part('ring',[0,.13,0],[2*r,.002,2*r],'#9bc7e8',{ clear: .68 });
      sphere(x,.13,z,[.017,.025,.027,.021,.067,.055,.04,.039][i],colors[i],{ orbit, label });
      if (i === 5) part('ring',[x,.13,z],[.092,.006,.092],'#ffe7a6',{ orbit, turn: [18,0,0] });
    });
    return model('Solar system', 70, 'All eight planets orbit the Sun. Sizes and distances are compressed.');
  }
  if (/^(?:saturn|planet saturn)$/.test(key)) {
    sphere(0,.31,0,.56,'#ebbb81');
    for (let i=0; i<7; i++) part('ring',[0,.31,0],[.7+i*.05,.038,.7+i*.05],['#dba66a','#f9e5ab','#af8763'][i%3],{turn:[12,0,18]});
    return model('Saturn', 40, 'Saturn’s rings are mostly pieces of ice.');
  }
  if (/^(?:rocket|rocket ship|spaceship)$/.test(key)) {
    part('cylinder',[0,.48,0],[.31,.56,.31],white);
    part('cone',[0,.88,0],[.31,.24,.31],orange);
    for (const y of [.23,.72]) part('cylinder',[0,y,0],[.32,.04,.32],dark);
    for (const s of [-1,1]) box(s*.175,.19,0,.09,.32,.08,orange,{turn:[0,0,s*24]});
    for (const [d,z,color] of [[.17,.148,dark],[.124,.16,blue]]) part('cylinder',[0,.565,z],[d,.026,d],color,{turn:[90,0,0]});
    part('cylinder',[0,.165,0],[.21,.08,.21],dark);
    part('cone',[0,.065,0],[.17,.13,.17],'#ffaf32',{turn:[180,0,0],glow:true,beat:.2});
    return model('Rocket', 36, 'Drag the rocket to move it. Use two fingers to turn or resize it.');
  }
  if (/^(?:robot|little robot)$/.test(key)) {
    box(0,.45,0,.45,.36,.31,white);
    box(0,.76,0,.52,.25,.35,white);
    box(0,.76,.18,.45,.17,.03,dark);
    part('cylinder',[0,.93,0],[.02,.1,.02],dark);
    sphere(0,.98,0,.05,orange,{glow:true});
    for (const s of [-1,1]) {
      sphere(.117*s,.76,.2,.068,blue,{glow:true});
      sphere(.28*s,.56,0,.14,dark);
      part('capsule',[.31*s,.405,0],[.115,.26,.12],white);
      box(.12*s,.18,0,.145,.2,.17,dark);
      box(.12*s,.056,.033,.19,.112,.28,orange);
    }
    return model('Robot', 32, 'Here’s your desktop robot.', true);
  }
  if (/^(?:sofa|couch)$/.test(key)) {
    for (const s of [-1,1]) {
      for (const z of [-.16,.16]) box(.42*s,.04,z,.04,.08,.04,dark);
      box(.45*s,.18,0,.1,.22,.43,'#217778');
      box(.2*s,.18,.03,.395,.082,.365,'#49abab');
      box(.2*s,.31,-.16,.395,.25,.09,'#329696',{turn:[-9,0,0]});
    }
    box(0,.11,0,1,.08,.43,'#216464');
    return model('Sofa', 210, 'This sofa is about two metres wide.', true);
  }
  if (/^(?:water molecule|h2o|molecule of water)$/.test(key)) {
    sphere(0,.25,0,.46,orange,{label:'Oxygen'});
    for (const s of [-1,1]) {
      part('cylinder',[.17*s,.382,0],[.08,.43,.08],dark,{turn:[0,0,-52.25*s]});
      sphere(.34*s,.514,0,.3,white,{label:'Hydrogen'});
    }
    return model('Water molecule', 28, 'Two hydrogen atoms bond to oxygen at an angle of about 104.5 degrees.');
  }
  if (['cube','sphere','cone','cylinder'].includes(key)) {
    part(key === 'cube' ? 'box' : key,[0,.5,0],[1,1,1],blue);
    return model(key, 20, 'Here it is.', true);
  }
  return null;
}
