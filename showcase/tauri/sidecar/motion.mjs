// Original, clip-free title sequences. Only the text enters the drawing file. No prompt
// text is ever a pathname, ffmpeg option, subtitle override, or executable expression.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { setImmediate as yieldFrame } from 'node:timers/promises';
import { FPS, SHAPES } from './videoplan.mjs';
import { probe, run } from './videotools.mjs';

const fonts = fileURLToPath(new URL('./video/fonts/', import.meta.url));
const safeText = t => String(t).replace(/[{}\\\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
const themes = {
  orbit: ['08132D', '75F4D8', '4468F6', 'EEF9FF'],
  pulse: ['1D0D26', 'FFAB52', 'EE3867', 'FFF6EB'],
  type: ['FAEFDD', 'EF4227', 'F6AE34', '211D29'],
};

export function parseMotion(t, wishes = {}) {
  const match = /^(?:make|create|generate|design|render|build|produce|animate)(?: me)? (.{0,68}?)(?:motion[ -]graphics?(?: (?:videos?|intro|animation|clip|promo|ad|explainer))?|animated (?:title|intro|typography|text)(?: video)?|kinetic typography(?: video)?)\b(.*)$/i.exec(t);
  if (!match || /\b(?:list|plan|outline|script|tutorial|guide|examples?|ideas?|article|post|presentation|website|app|course|class|notes|folder|project|report|how to)\b/i.test(match[1])) return null;
  const tail = match[2].trim(), quoted = [...tail.matchAll(/["“]([^"”]+)["”]/g)].map(m => m[1]);
  const opts = t.replace(/["“][^"”]+["”]/g, '');
  const content = tail.replace(/^(?:video )?(?:(?:about|for|of|titled|called|saying|that says|with (?:the )?(?:title|text|words))\s+|[:,-]\s*)/i, '')
    .replace(/(?:,? (?:for |in |at |with |using |in a |in the )?(?:\d+[- ]?(?:s|secs?|seconds?)(?: long)?|(?:vertical|horizontal|square|wide|tall|portrait|landscape)(?: format)?|(?:pulse|orbit|type)(?: style)?|without (?:music|sound)|no (?:music|sound)|silent))+$/i, '');
  const lines = (quoted.length ? quoted : content.split(/\s*(?:\||,?\s+then\s+)\s*/i)).map(safeText).filter(Boolean);
  const spoken = /\b(four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen)[ -]seconds?\b/i.exec(opts);
  const duration = spoken && 'four five six seven eight nine ten eleven twelve thirteen fourteen fifteen'.split(' ').indexOf(spoken[1].toLowerCase()) + 4;
  const seconds = Math.min(45, Math.max(4, duration || wishes.seconds || Number(/\b(\d+)s\b/i.exec(opts)?.[1]) || Math.max(8, lines.length * 3)));
  const theme = /\b(?:pulse|warm|fire|pink|orange)\b/i.test(opts) ? 'pulse' : /\b(?:type|paper|minimal|cream)\b/i.test(opts) ? 'type' : 'orbit';
  const about = !quoted.length && lines.length === 1 && /^(?:about|explaining) /i.test(tail);
  return { do: 'motion', lines, about, theme, seconds, shape: wishes.shape || (/\btall\b/i.test(opts) ? 'tall' : 'wide'),
    sound: !/\b(?:(?:no|without) (?:music|sound|audio)|silent|muted)\b/i.test(opts) };
}

const clamp = x => Math.max(0, Math.min(1, x));
const ease = x => 1 - (1 - clamp(x)) ** 4;
const clock = frame => {
  const cs = Math.floor(frame * 100 / FPS);
  return '0:00:' + String(Math.floor(cs / 100)).padStart(2, '0') + '.' + String(cs % 100).padStart(2, '0');
};
const bgr = hex => '&H' + hex.match(/../g).reverse().join('') + '&';
const round = Math.round, TAU = Math.PI * 2;
function wrap(text, max) {
  const lines = [];
  for (const word of text.split(' ')) {
    if (lines.length && lines.at(-1).length + 1 + word.length <= max) lines[lines.length-1] += ' ' + word;
    else lines.push(word);
  }
  return lines;
}

// ASS vector paths and type share a 1080-unit design grid. Keyframe the geometry at
// the exact output frame rate, so a short transition stays in sync with the chime.
export async function motionArt({ lines, theme, shape, seconds }, signal) {
  const [w,h] = SHAPES[shape], [bg,hot,cool,ink] = themes[theme], X = w/2, Y = h/2;
  const total = seconds * FPS, count = lines.length;
  const events = [`[Script Info]
ScriptType: v4.00+
PlayResX: ${w}
PlayResY: ${h}
WrapStyle: 2
ScaledBorderAndShadow: yes
YCbCr Matrix: TV.709

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Title,Jarvis Heavy,100,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text`];
  const art = lines.map(line => {
    const rows = wrap(safeText(line), w > h ? 19 : 12);
    const size = Math.floor(Math.min(224, w * .84 / Math.max(...rows.map(r => Array.from(r).reduce((a,c) => a + (/[ilI.,! ]/.test(c) ? .3 : /[MW@]|[^\x00-\x7F]/.test(c) ? .96 : .66),0))), h*.44/rows.length));
    return { rows, size };
  });
  for (let i=0; i<total; i++) {
    if (!(i % 30)) { await yieldFrame(); signal?.throwIfAborted(); }
    const t = i/FPS, scene = Math.floor(i*count/total), age = t - scene*seconds/count;
    const left = (scene+1)*seconds/count-t, intro = ease(age/.72), exit = 1-ease(left/.4);
    const line = (layer, tags, text) => events.push(`Dialogue: ${layer},${clock(i)},${clock(i+1)},Title,,0,0,0,,{${tags}}${text}`);
    const style = (color, alpha=0) => `\\1c${bgr(color)}\\1a&H${round(255*clamp(alpha)).toString(16).padStart(2,'0')}&`;
    const polygon = (points, color, alpha=0, layer=0) => {
      const coords = points.map(([x,y]) => round(x)+' '+round(y));
      line(layer, '\\an7\\pos(0,0)\\p1'+style(color,alpha), 'm '+coords[0]+' l '+coords.slice(1).join(' '));
    };
    const arc = (x,y,r,width,a,len,color,alpha=0) => {
      const n = Math.max(8, Math.ceil(Math.abs(len)*16)), points = [];
      for (let j=0; j<=n; j++) {
        const u = a+len*j/n;
        points.push([x+r*Math.cos(u),y+r*Math.sin(u)]);
      }
      if (r === width) points.push([x,y]);
      else for (let j=n; j>=0; j--) {
        const u = a+len*j/n;
        points.push([x+(r-width)*Math.cos(u),y+(r-width)*Math.sin(u)]);
      }
      polygon(points,color,alpha);
    };
    const {rows,size} = art[scene], margin = rows.length*size*.46 + 58;
    if (theme === 'pulse') {
      for (const side of [-1,1]) for (let j=0; j<31; j++) {
        const x = (j+.5)*w/31, b = w/92, y = Y+side*(margin+34);
        const amp = (.48+.26*Math.sin(j*.56+4*t)+.2*Math.cos(j*.31-6*t))*(Y-margin)*intro;
        polygon([[x-b,y],[x+b,y],[x+b,y+side*amp],[x-b,y+side*amp]],j%5 ? cool : hot,.08+.18*Math.sin(t+j)**2);
      }
    } else if (theme === 'orbit') {
      for (let j=0; j<4; j++) {
        const r = Math.max(342,margin+75) + j*70 + Math.sin(t*2+j)*12 + (1-intro)*164;
        const a = (j%2 ? -1 : 1)*(t*(.4+.16*j)+j*2.2+scene*.6);
        arc(X,Y,r,3,0,TAU,cool,.72);
        arc(X,Y,r,7+j*3,a,.22+intro*(.75+.32*j),j%2 ? cool : hot,.08);
        arc(X+Math.cos(a)*r,Y+Math.sin(a)*r,11+j*3,11+j*3,0,TAU,ink);
      }
      // A narrow clear band protects long titles from the orbiting elements.
      polygon([[0,Y-margin],[w,Y-margin],[w,Y+margin],[0,Y+margin]],bg,.04);
    } else {
      for (const side of [-1,1]) {
        const x = X+side*(X*.66-65*Math.sin(t)), y = Y+side*(Y*.99+(1-intro)*320);
        for (let j=0; j<5; j++) arc(x,y,292-50*j,34,side*t+j*.48,4.8,j%2 ? cool : hot);
      }
    }
    rows.forEach((row,j) => {
      const rise = ease((age-.05*j)/.54), zoom = .87+.13*rise+.045*age*count/seconds;
      const y = Y + (j-(rows.length-1)/2)*size*.91 + (1-rise)*80 - exit*60;
      const color = rows.length>1 && j===rows.length-1 ? hot : ink;
      line(2, `\\an5\\pos(${X},${round(y)})\\fs${round(size*zoom)}`+style(color,1-rise+exit),row);
    });
    // A line draws under the title, then expands to cover the cut.
    const half = (58+64*age*count/seconds)*intro, y = Y+margin-24;
    polygon([[X-half,y],[X+half,y],[X+half,y+8],[X-half,y+8]],hot,exit,3);
    if (count>1 && ((scene && age<.32) || (scene<count-1 && left<.32))) {
      const u = age<.32 ? 1+ease(age/.32) : ease(1-left/.32), x = (w+180)*u;
      polygon([[x-w-180,0],[x,0],[x-180,h],[x-w-360,h]],hot,0,4);
    }
  }
  return events.join('\n')+'\n';
}

// A short original chord at each entrance with a soft, decaying overtone.
function score(seconds, count) {
  const rate = 44100, pcm = Buffer.alloc(rate*seconds*2);
  for (let i=0;i<count;i++) {
    const a = Math.round(i*seconds*rate/count), hz = [220, 329.63, 293.66, 246.94][i%4];
    for (let j=0; j<rate*Math.min(3,seconds/count); j++) {
      const t=j/rate, p=TAU*hz*t, env=clamp(t*48)*Math.exp(-t*1.85)*clamp((seconds/count-t)*12);
      pcm.writeInt16LE(round(5200*env*(Math.sin(p)+.55*Math.sin(p*1.5)+.38*Math.sin(p*4.01)*Math.exp(-t*4))),2*(a+j));
    }
  }
  return pcm;
}

export async function renderMotion(plan, { dir, checkWrite, signal, progress, narration=[] }) {
  const { lines, seconds, theme, shape, sound } = plan;
  if (!Number.isInteger(seconds) || seconds<4 || seconds>45 || !Object.hasOwn(themes,theme) || !Object.hasOwn(SHAPES,shape)
    || !Array.isArray(lines) || !lines.length || lines.length>8 || lines.some(x => !safeText(x) || x.length>90)) throw new Error('Use up to eight short titles, each under 90 characters.');
  const [w,h] = SHAPES[shape], id = randomUUID();
  const file = path.join(dir, 'Jarvis Motion '+id.slice(0,8)+'.mp4');
  const work = path.join(dir, '.motion-'+id);
  if ([file,work].some(p => checkWrite(p).level !== 'safe')) throw new Error('I can’t save a video there.');
  signal.throwIfAborted();
  await fs.mkdir(dir,{recursive:true});
  await fs.mkdir(work);
  try {
    const art = await motionArt(plan,signal);
    await fs.writeFile(path.join(work,'art.ass'),art);
    await fs.cp(fonts,path.join(work,'fonts'),{recursive:true});
    if (sound) await fs.writeFile(path.join(work,'score.raw'),score(seconds,lines.length));
    const audio=narration.length?['-filter_complex',[
      '[1:a]volume=0.18[score]',
      ...narration.map((_,i)=>'['+(i+2)+':a]adelay='+Math.round(1000*i*seconds/lines.length+140)+':all=1[voice'+i+']'),
      '[score]'+narration.map((_,i)=>'[voice'+i+']').join('')+'amix=inputs='+(1+narration.length)+':duration=first:normalize=0,alimiter=limit=0.95[mix]'
    ].join(';'),'-map','0:v','-map','[mix]']:[];
    progress(.18);
    signal.throwIfAborted();
    await run('ffmpeg',['-hide_banner','-nostdin','-loglevel','error','-progress','pipe:2',
      '-f','lavfi','-i',`color=c=0x${themes[theme][0]}:s=${w}x${h}:r=${FPS}:d=${seconds}`,
      ...(sound ? ['-f','s16le','-ar','44100','-ac','1','-i','score.raw',...narration.flatMap(f=>['-i',f]),...audio,'-c:a','aac','-b:a','160k'] : []),
      '-vf','ass=art.ass:fontsdir=fonts','-c:v','libx264','-preset','veryfast','-crf','17','-pix_fmt','yuv420p',
      '-movflags','+faststart','-n','out.mp4'],{cwd:work, signal, onLine: s => {
        const f = /frame=(\d+)/.exec(s); if (f) progress(.18+.75*(+f[1]/(FPS*seconds)));
      }});
    const temp = path.join(work,'out.mp4'), info = await probe(temp,{signal});
    if (info.w!==w || info.h!==h || Math.abs(info.s-seconds)>.1 || info.sound!==sound) throw new Error('The finished movie failed its playback checks.');
    signal.throwIfAborted();
    await fs.link(temp,file); // publish only a complete movie, never replace an existing one
    return { id, file, s:info.s, kind:'motion', title:lines[0], v:1 };
  } finally { await fs.rm(work,{recursive:true,force:true}); }
}
