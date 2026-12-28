import {lensTools,frameStats,maskPaint,toolsHTML} from './eyestools.mjs';
// The AR assistant on his iPhone, without a call: he draws around anything he sees (or taps it, or asks), Jarvis outlines it, and the explanation appears next to
// it word by word while he says it. 3D things, notes and translations can be laid into the picture. Also over a photo or a screenshot he opens.
// arlens.mjs on the Mac answers, artrack.mjs keeps things in place, aritems.mjs draws the 3D. Served as /lens.js. The camera is on only while this screen is
// open; a picture leaves the phone only with a question, or while it looks for a thing he asked for.
import { instantModel, modelSubject } from './armodels.mjs';
import { createItems } from './aritems.mjs';
import { createTracker, greyOf } from './artrack.mjs';
const I = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
export const LENS_SCREEN = `<div id="lens" role="dialog" aria-modal="true" aria-label="Camera with highlights" hidden>
  <video id="lens-video" playsinline muted autoplay></video><canvas id="lens-still" hidden></canvas>
  <div id="lens-tap" role="button" tabindex="0" aria-label="The camera picture. Draw around a thing or tap it to ask about it"></div><svg id="lens-ink" aria-hidden="true"></svg><canvas id="lens-3d" aria-hidden="true"></canvas><div id="lens-marks"></div>
  <section id="lens-bub" hidden><h2 id="lens-name"></h2><div id="lens-tell"></div><div id="lens-acts"></div></section>
  <div id="lens-top"><button type="button" id="lens-close" class="glass">Done</button><p id="lens-state" role="status"></p><button type="button" id="lens-stop" class="glass" hidden>Stop</button><button type="button" id="lens-light" class="glass round" aria-pressed="false" aria-label="Light" hidden>${I('M9 3h6v4l-1.500 3v10h-3V10L9 7ZM12 12.500v2')}</button><button type="button" id="lens-sound" class="glass round" aria-pressed="true" aria-label="Read answers out loud">${I('M5 9.500v5h3.500L13 18.500v-13L8.500 9.500ZM16 9a4.200 4.200 0 010 6M18.500 6.500a8 8 0 010 11')}</button></div>
  <div id="lens-foot">${toolsHTML}
    <section id="lens-card" hidden><div id="lens-head" hidden><h2 id="lens-step"></h2><button type="button" id="lens-end">End</button></div><div id="lens-text"><p id="lens-say" aria-live="polite"></p><p id="lens-warn" hidden></p></div>
      <div id="lens-steps" hidden><button type="button" id="lens-back" class="btn">Back</button><button type="button" id="lens-check" class="btn">Check it</button><button type="button" id="lens-next" class="main">Next</button></div></section>
<div id="lens-models" hidden><button type="button" class="btn" id="lens-custom">Custom…</button>${['Rocket','Robot','Solar system','Saturn','Water molecule','Sofa','Desk','Lamp','Planter','Cube','Sphere','Cone','Cylinder'].map(x => `<button type="button" class="btn" data-model="${x}">${x}</button>`).join('')}</div>
<div id="lens-tools"><button type="button" class="btn" id="lens-more-tools">Local tools</button><button type="button" id="lens-auto" class="btn" aria-pressed="false">Hands-free</button><button type="button" id="lens-guide" class="btn">Live Guide</button><button type="button" id="lens-all" class="btn">What’s here?</button><button type="button" id="lens-add" class="btn" aria-expanded="false" aria-controls="lens-models">Add 3D</button><button type="button" id="lens-freeze" class="btn" aria-pressed="false">Freeze</button><button type="button" id="lens-pic" class="btn">Picture</button><button type="button" id="lens-live" class="btn">Talk live</button></div><input type="file" id="lens-file" accept="image/*" hidden>
    <form id="lens-form"><button type="button" id="lens-mic" class="main round" aria-pressed="false" aria-label="Ask by voice">${I('M12 15a3 3 0 003-3V6a3 3 0 00-6 0v6a3 3 0 003 3ZM6 11.500a6 6 0 0012 0M12 17.500V21')}</button><input id="lens-in" placeholder="Ask about what you see" aria-label="Ask about what you see" maxlength="400" enterkeyhint="send" autocomplete="off"><button id="lens-go" class="round" aria-label="Ask">${I('M12 19V5.500M6 11.500l6-6 6 6')}</button></form>
  </div>
</div>`;
export const LENS_CSS = String.raw`
#lens #lens-compare {position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:-1}
#lens-extras {display:flex;flex-wrap:wrap;gap:6px;max-height:32vh;overflow:auto;padding:10px;border-radius:18px;background:rgba(10,13,17,.88)}
#lens-extras button {font-size:14px;padding:8px 12px}
#lens.glasses :is(#lens-tools,#lens-card,#lens-models,#lens-extras,#lens-form) {display:none}
#lens.glasses #lens-state {max-height:92px;overflow:auto}

/* The AR camera (mobilelens.mjs): the picture fills the screen, everything else lies on it in the same quiet dark cards, on the 8 point grid. */
#lens { position: fixed; inset: 0; z-index: 8; background: #000; color: var(--ink); overflow: hidden; display: flex; flex-direction: column; justify-content: space-between; padding: calc(env(safe-area-inset-top) + 8px) calc(env(safe-area-inset-right) + 16px) calc(var(--sb) + 8px) calc(env(safe-area-inset-left) + 16px); }
#lens > :is(video, canvas), #lens-tap, #lens-marks, #lens-ink { position: absolute; inset: 0; width: 100%; height: 100%; } #lens > :is(video, canvas) { object-fit: cover; } #lens-marks { pointer-events: none; overflow: hidden; } #lens-still.whole { object-fit: contain; } #lens-ink, #lens-3d { pointer-events: none; } #lens-tap { outline: none; touch-action: none; }
#lens-top, #lens-foot { position: relative; z-index: 1; } #lens-foot { display: flex; flex-direction: column; gap: 8px; }
#lens :is(#lens-top button, #lens-card, #lens-bub, #lens-tools .btn, #lens-models .btn, #lens-form, #lens-state) { background: rgba(10,13,17,.78); box-shadow: inset 0 0 0 .5px rgba(255,255,255,.18); }
#lens-top { display: flex; align-items: center; gap: 8px; } #lens-top button { min-height: 48px; padding: 8px 16px; border-radius: 24px; font-weight: 500; } #lens .round { width: 48px; height: 48px; min-height: 48px; padding: 0; flex: none; border-radius: 24px; display: grid; place-items: center; } #lens .round svg { width: 24px; height: 24px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
#lens-top button[aria-pressed=true] { color: var(--accent-hi); } #lens-sound[aria-pressed=false] { color: var(--ink-3); }
#lens-state { flex: 1; min-width: 0; margin: 0; padding: 8px 16px; border-radius: 24px; text-align: center; font-size: 15px; line-height: 20px; } #lens-state:empty { visibility: hidden; }
#lens-card { border-radius: 24px; padding: 16px; max-height: 44vh; display: flex; flex-direction: column; } #lens-text { min-height: 0; overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y; } #lens-card p { margin: 0; font-size: 17px; line-height: 24px; overflow-wrap: anywhere; } #lens-card #lens-warn { margin-top: 8px; color: var(--warn); }
#lens-head, #lens-steps { flex: none; } #lens-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: -8px 0 8px; } #lens-head h2 { margin: 0; font-size: 15px; line-height: 20px; font-weight: 600; color: var(--accent-hi); min-width: 0; overflow-wrap: anywhere; } #lens-end { min-height: 48px; min-width: 48px; margin-right: -8px; padding: 0 8px; color: var(--ink-2); font-size: 15px; }
#lens-steps { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; margin-top: 16px; } #lens-steps button, #lens-tools button { padding: 8px; min-width: 0; font-size: 15px; } #lens-tools, #lens-models { display: flex; gap: 8px; overflow-x: auto; margin: 0 -16px; padding: 0 16px; scrollbar-width: none; touch-action: pan-x; } #lens-tools::-webkit-scrollbar { display: none; } #lens #lens-tools button, #lens #lens-models button { flex: 1 0 auto; padding: 8px 16px; } #lens #lens-tools .btn[aria-pressed=true] { color: var(--accent-hi); }
#lens-form { display: flex; align-items: center; gap: 8px; padding: 4px; border-radius: 28px; margin: 0; } #lens-in { flex: 1; min-width: 0; min-height: 48px; border: 0; background: none; outline: none; font-size: 17px; padding: 0 8px; } #lens-form:focus-within { box-shadow: 0 0 0 2px var(--accent); }
#lens-mic[aria-pressed=true] { background: #c0362c; color: #fff; }
#lens.typing { bottom: var(--kb, 0px); padding-bottom: 8px; } #lens.typing #lens-tools { display: none; }
/* A highlight: the outline of the thing itself when he gave one, else a frame. One alone also dims the rest of the picture a little. */
.lm { position: absolute; left: 0; top: 0; border: 3px solid var(--accent); border-radius: 12px; will-change: transform, width, height; transition: opacity 200ms; box-shadow: 0 0 0 1.5px rgba(5,7,10,.7), inset 0 0 0 1.5px rgba(5,7,10,.5); } .lm.low { border-style: dashed; border-color: var(--warn); } .lm.weak { opacity: .4; } .lm:is(.gone, .drawn) { opacity: 0; }
#lens-ink path { fill: none; stroke: var(--accent-hi); stroke-width: 3.5; stroke-linejoin: round; stroke-linecap: round; filter: drop-shadow(0 0 5px var(--accent)); } #lens-ink .veil { fill: rgba(5,7,10,.42); stroke: none; filter: none; } #lens-ink .low { stroke: var(--warn); stroke-dasharray: 7 8; } #lens-ink .weak { opacity: .4; } #lens-ink .wait { animation: ink-wait 1s ease-in-out infinite alternate; } #lens-ink .way { stroke-width: 5; stroke-dasharray: 16 10; animation: ink-way 700ms linear infinite; } #lens-ink .string { stroke: rgba(255,255,255,.6); stroke-width: 1.5; filter: none; }
@keyframes ink-wait { from { opacity: .45; } } @keyframes ink-way { from { stroke-dashoffset: 26; } }
@media (max-height: 640px) { #lens:has(#lens-steps:not([hidden])) #lens-tools { display: none; } }
/* What he explains, beside the thing. The words come as he says them; the card has its full size from the start, so nothing jumps. */
#lens-bub { position: absolute; left: 0; top: 0; z-index: 1; width: min(320px, calc(100vw - 32px)); max-height: 46vh; display: flex; flex-direction: column; padding: 16px; border-radius: 24px; will-change: transform; animation: bub-in 260ms cubic-bezier(.2,.8,.2,1); } @keyframes bub-in { from { opacity: 0; } }
#lens-bub h2 { flex: none; margin: 0 0 4px; font-size: 20px; line-height: 24px; font-weight: 600; } #lens-tell { min-height: 0; overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y; font-size: 17px; line-height: 24px; overflow-wrap: anywhere; } #lens-acts { flex: none; display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; } #lens-acts:empty { display: none; } #lens-acts button { min-height: 44px; padding: 8px 16px; font-size: 15px; }
.lw { opacity: 0; transition: opacity 260ms, filter 260ms; filter: blur(3px); } .lw.on { opacity: 1; filter: none; }
.lt { position: absolute; left: 0; top: 0; transform-origin: 0 0; display: grid; place-items: center; text-align: center; padding: 2px 4px; border-radius: 6px; background: rgba(10,13,17,.9); color: #fff; font-weight: 600; line-height: 1.15; overflow: hidden; overflow-wrap: anywhere; transition: opacity 200ms; } .lp { position: absolute; left: 0; top: 0; max-width: 200px; padding: 12px 40px 12px 16px; border-radius: 16px; background: #ffe08a; color: #2b2104; font-size: 16px; line-height: 20px; font-weight: 500; overflow-wrap: anywhere; pointer-events: auto; box-shadow: 0 8px 20px rgba(0,0,0,.4); transition: opacity 200ms; } .lp button { position: absolute; right: 0; top: 0; width: 44px; height: 44px; font-size: 20px; line-height: 44px; color: inherit; } :is(.lt, .lp).gone { opacity: 0; pointer-events: none; }
.lc { position: absolute; left: 0; top: 0; padding: 0 8px; border-radius: 12px; background: rgba(10,13,17,.82); font-size: 13px; line-height: 24px; font-weight: 600; white-space: nowrap; }
.lm.new { animation: lm-in 500ms cubic-bezier(.2,.8,.2,1); } @keyframes lm-in { from { opacity: 0; border-width: 12px; } } @media (prefers-reduced-motion: reduce) { .lm.new, #lens-bub, #lens-ink path { animation: none; } .lw { transition: none; } }
.ll { position: absolute; left: 0; top: 0; max-width: 70vw; padding: 4px 12px; border-radius: 16px; background: rgba(10,13,17,.86); color: var(--ink); font-size: 15px; line-height: 24px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; transition: opacity 200ms; } .ll.off { opacity: 0; }
.ll svg { width: 16px; height: 16px; vertical-align: -3px; margin-right: 4px; fill: none; stroke: var(--accent-hi); stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; } .ll svg[hidden] { display: none; }
@media (orientation: landscape) { #lens-foot { width: min(440px, 52vw); align-self: flex-end; } #lens-card { max-height: calc(100vh - 88px); } }
html:has(#lens:not([hidden])) { background: #000; }
`;
export const LENS_JS = `(function () { var instantModel = ${instantModel.toString()}, modelSubject = ${modelSubject.toString()}; var createTracker = ${createTracker.toString()}; var greyOf = ${greyOf.toString()}; var createItems = ${createItems.toString()};${String.raw`
  var $ = function (i) { return document.getElementById(i); }, el = function (t, c, x) { var n = document.createElement(t); if (c) n.className = c; if (x) n.textContent = x; return n; }, NS = 'http://www.w3.org/2000/svg', svg = function (t, a) { var n = document.createElementNS(NS, t); for (var k in a) n.setAttribute(k, a[k]); return n; };
  var A = null, on = false, stream = null, track = null, T = null, I = null, raf = 0, drawn = 0, tiny = document.createElement('canvas'), shot = document.createElement('canvas'), held = null, marks = [], ways = [], pins = [], frozen = false, pic = false, turn = 0, busy = false, loud = true, lock = null, opened = 0, leaving = false;
  var G = null, hunt = null, calm = 0, lostAt = 0, again = 0, HINT = 'Draw around a thing, tap it, or ask';
  var extra, continuous = false, pending = null, listenAgain = null;
  function auto(v) {
    continuous = v;
    $('lens-auto').setAttribute('aria-pressed', v);
    $('lens-auto').textContent = v ? 'Hands-free on' : 'Hands-free';
    if (!v) clearTimeout(listenAgain);
    controls();
  }
  var speaking = false;
  function controls() { $('lens-stop').hidden = !(extra?.active() || continuous || G?.local || M || busy || hunt || pending || speaking); }
  function interrupt() {
    turn++; busy = false; hunt = null; clearTimeout(listenAgain);
    if (pending) pending.abort();
    pending = null; quietMic(); hush(); controls();
  }
  function stop() { extra?.reset(); if (G?.local) return end(); auto(false); interrupt(); clear(); }
  function resume() {
    if (!continuous || !on) return;
    clearTimeout(listenAgain);
    listenAgain = setTimeout(function again() {
      if (!continuous || !on || M || busy || document.hidden) return;
      if (hunt || (window.speechSynthesis && (speechSynthesis.speaking || speechSynthesis.pending))) {
        listenAgain = setTimeout(again, 250); return;
      }
      mic();
    }, 500);
  }
  // Abort both the upload and the response. A new question always wins over a background search.
  function api(path, options, ms) {
    if (pending) pending.abort();
    var c = pending = new AbortController(), expired = false;
    var timer = setTimeout(function () { expired = true; c.abort(); }, ms);
    controls(); options.signal = c.signal;
    return A.api(path, options).then(function (r) {
      if (c.signal.aborted) throw new Error('Stopped');
      return r;
    }).catch(function (e) {
      if (expired) throw new Error('That took too long. Tap to try again.');
      throw e;
    }).finally(function () { clearTimeout(timer); if (pending === c) pending = null; controls(); });
  }
  function models(show) { $('lens-models').hidden = !show; $('lens-add').setAttribute('aria-expanded', show); }
  function state(t) { controls(); $('lens-state').textContent = t || ''; }
  function card(t, warn) { saying++; $('lens-card').hidden = !t && !G; $('lens-say').textContent = t || ''; $('lens-warn').textContent = warn || ''; $('lens-warn').hidden = !warn; $('lens-text').scrollTop = 0; }

  // ---- his voice, and the words on the screen as he says them
  var saying = 0; function hush() { saying++; speaking = false; controls(); if (window.speechSynthesis) speechSynthesis.cancel(); }
  /** t appears word by word in host, in step with the voice (or at a calm pace when it is silent). say: what is spoken when it differs. */
  function talk(t, host, say) {
    if (M) quietMic(); hush(); if (!t || !on) return; resume(); var n = saying, he = /[\u0590-\u05FF]/.test(t), list = [], at = 0, up = 0, tick = null, box = host && host.parentNode && host.id !== 'lens-tell' ? $('lens-text') : host;
    if (host) { host.textContent = ''; host.setAttribute('dir', 'auto'); var all = el('span', 'sr', t); host.append(all); t.split(/(\s+)/).forEach(function (w) { if (!w) return; if (/^\s+$/.test(w)) { host.append(' '); at += w.length; return; } var s = el('span', 'lw', w); s.setAttribute('aria-hidden', 'true'); host.append(s); list.push({ s: s, at: at }); at += w.length; }); if (box) box.scrollTop = 0; }
    var open = function (c) { while (up < list.length && list[up].at <= c) { var s = list[up++].s; s.classList.add('on'); if (box && box.scrollHeight > box.clientHeight + 4) { var y = s.getBoundingClientRect(), b = box.getBoundingClientRect(); if (y.bottom > b.bottom) box.scrollTop += y.bottom - b.bottom + 24; } } }, end = function () { clearInterval(tick); if (n === saying) { speaking = false; controls(); open(1e9); } };
    // from: the last word the voice told us about. The words run on from there by themselves, but not far ahead, unless the voice tells nothing for three seconds.
    var from = 0, since = 0, pace = function (ms) { since = Date.now(); clearInterval(tick); tick = setInterval(function () { if (n !== saying || !on) return clearInterval(tick); var gone = Date.now() - since, c = gone / ms; open(from + (from && gone < 3000 ? Math.min(c, 22) : c)); if (up >= list.length) clearInterval(tick); }, 50); };
    if (!loud || !window.speechSynthesis || t.length < 200) open(1e9); if (!loud || !window.speechSynthesis) return; var u = new SpeechSynthesisUtterance(say || t), began = false, skip = say ? Math.max(0, say.indexOf(t)) : 0; u.voice = A.voice(he); u.lang = he ? 'he-IL' : 'en-GB'; u.rate = 1.04;
    u.onstart = function () { began = true; if (n === saying) setTimeout(function () { if (n === saying && !up) pace(62); }, skip ? skip * 62 : 250); }; u.onboundary = function (e) { if (n !== saying || e.name === 'sentence') return; if (e.charIndex >= skip) { from = Math.max(from, e.charIndex - skip); open(from); pace(66); } }; u.onend = end; u.onerror = end; speaking = true; controls();
    setTimeout(function () { if (n === saying && !began) { speaking = false; controls(); pace(50); } }, 1800); speechSynthesis.speak(u); // an iPhone sometimes stays silent: the words come anyway
  }

  // ---- the card beside the thing
  var B = null; // { rect() → where the thing is, x, y }
  function bubble(name, rect, acts) { $('lens-name').textContent = name || ''; $('lens-name').hidden = !name; var a = $('lens-acts'); a.replaceChildren(); (acts || []).forEach(function (x) { var b = el('button', x[2] ? 'main' : 'btn', x[0]); b.type = 'button'; b.addEventListener('click', x[1]); a.append(b); }); $('lens-bub').hidden = false; $('lens-card').hidden = !G; B = { rect: rect, x: null, y: null, up: null }; }
  function unbubble() { B = null; $('lens-bub').hidden = true; }
  function carry(s, top, low, right) {
    if (!B) return; var b = $('lens-bub'), w = b.offsetWidth, h = b.offsetHeight, r = B.rect(), x, y, far = !r || r.x + r.w < 0 || r.x > right || r.y + r.h < top || r.y > low, line = null;
    if (far) { x = (right - w) / 2; y = low - h; } else { x = r.x + r.w / 2 - w / 2; var under = low - (r.y + r.h) - 20, over = r.y - top - 20; if (B.up === null || (B.up ? over < h && under > over : under < h && over > under)) B.up = under < h && over > under; y = B.up ? r.y - 20 - h : r.y + r.h + 20; line = [r.x + r.w / 2, B.up ? r.y - 2 : r.y + r.h + 2]; }
    x = Math.max(16, Math.min(right - w - 16, x)); var fy = Math.max(top, Math.min(low - h, y)); if (Math.abs(fy - y) > 24) line = null; y = fy; if (B.x === null) { B.x = x; B.y = y; } B.x += (x - B.x) * .22; B.y += (y - B.y) * .22; b.style.transform = 'translate(' + B.x + 'px,' + B.y + 'px)'; if (line) ink('M' + line[0] + ' ' + line[1] + 'L' + Math.max(B.x + 24, Math.min(B.x + w - 24, line[0])) + ' ' + (B.up ? B.y + h : B.y), 'string');
  }

  // ---- the camera and the following
  function openCam() {
    if (pic) return; if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return state('This page can’t use the camera');
    var mine = ++opened; state('Starting the camera…');
    navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } }).then(function (s) {
      if (!on || mine !== opened) return s.getTracks().forEach(function (t) { t.stop(); }); stream = s; track = s.getVideoTracks()[0]; $('lens-video').srcObject = s; $('lens-video').play().catch(function () {}); state(HINT);
      var c = track.getCapabilities ? track.getCapabilities() : {}; $('lens-light').hidden = !c.torch; track.addEventListener('ended', function () { if (on && mine === opened && !leaving) { closeCam(); openCam(); } });
    }, function (e) { if (on && mine === opened) { state('No camera'); card(e && e.name === 'NotAllowedError' ? 'Allow the camera for Jarvis: iPhone Settings, Apps, Safari, Camera. Then open this again. A picture from your Photos works without it.' : 'The camera did not start. Close other apps that use it, and open this again.'); } });
  }
  function closeCam() { opened++; if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); stream = track = null; $('lens-video').srcObject = null; $('lens-light').hidden = true; $('lens-light').setAttribute('aria-pressed', false); }
  /** What is looked at: the camera, or the still picture. */
  function src() { var v = $('lens-video'), c = $('lens-still'); return frozen ? { e: c, w: c.width, h: c.height } : { e: v, w: v.videoWidth, h: v.videoHeight }; }
  /** Shares of the picture → places on the screen. The camera is cut to fill it, an opened picture is shown whole. */
  function view() { var v = src(), b = $('lens-marks'), W = b.clientWidth, H = b.clientHeight, k = (pic ? Math.min : Math.max)(W / v.w, H / v.h), w = v.w * k, h = v.h * k; return { W: W, H: H, w: w, h: h, x: (W - w) / 2, y: (H - h) / 2, f: Math.max(w, h) * .785 }; }
  function step() {
    var v = src(); if (!v.w) return false; var k = 240 / Math.max(v.w, v.h), w = Math.max(24, Math.round(v.w * k)), h = Math.max(24, Math.round(v.h * k)); if (tiny.width !== w || tiny.height !== h) { tiny.width = w; tiny.height = h; }
    var g = tiny.getContext('2d', { willReadFrequently: true }); g.drawImage(v.e, 0, 0, w, h); var r = T.next(greyOf(g.getImageData(0, 0, w, h).data), w, h); calm = r.moved < .012 && r.seen > 7 ? calm + 1 : 0; return true;
  }
  function loop(t) { if (!on) return; raf = requestAnimationFrame(loop); if (t - drawn < 30) return; drawn = t; if (frozen ? !T.ready : !step()) return; place(t); if (!frozen) watch(); }
  var inks = 0; /** One line of the drawing layer; lines are used again from picture to picture. */
  function ink(d, c) { var s = $('lens-ink'), p = s.children[inks++]; if (!p) { p = svg('path', { 'fill-rule': 'evenodd' }); s.append(p); } p.setAttribute('d', d); if (p.getAttribute('class') !== c) p.setAttribute('class', c); }
  /** A soft closed line through the points. */
  function round(l, open) { var n = l.length, d; if (open || n < 4) return 'M' + l.map(function (p) { return p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join('L') + (open ? '' : 'Z'); d = 'M' + (l[n - 1][0] + l[0][0]) / 2 + ' ' + (l[n - 1][1] + l[0][1]) / 2; for (var i = 0; i < n; i++) { var q = l[(i + 1) % n]; d += 'Q' + l[i][0].toFixed(1) + ' ' + l[i][1].toFixed(1) + ' ' + ((l[i][0] + q[0]) / 2).toFixed(1) + ' ' + ((l[i][1] + q[1]) / 2).toFixed(1); } return d + 'Z'; }
  /** Everything where it belongs now. Out of view: an arrow at the edge. */
  function place(t) {
    var s = view(), used = [], top = $('lens-top').getBoundingClientRect().bottom + 8, foot = $('lens-foot').getBoundingClientRect(), side = foot.width < s.W * .7, low = side ? s.H - 8 : foot.top - 8, right = side ? foot.left : s.W, X = function (p) { return [s.x + p[0] * s.w, s.y + p[1] * s.h]; }; inks = 0;
    marks.forEach(function (m) {
      var p = T.where(m.k), w = Math.max(24, p.w * s.w), h = Math.max(24, p.h * s.h), x = s.x + p.x * s.w, y = s.y + p.y * s.h; m.ok = p.ok; var out = x < -8 || x > s.W + 8 || y < top - 60 || y > s.H + 8; m.at = p.ok ? { x: x - w / 2, y: y - h / 2, w: w, h: h } : null;
      if (m.text) { var o = X(T.spot(m.k, m.d.x, m.d.y)), z = T.pose(m.k); m.text.classList.toggle('gone', !p.ok); m.text.style.transform = 'translate(' + o[0] + 'px,' + o[1] + 'px) rotate(' + z.turn + 'rad) scale(' + z.size * s.w / m.sw + ')'; return; }
      if (m.line && p.ok && !out) { var d = round(m.line.map(function (q) { return X(T.spot(m.k, q[0], q[1])); }), m.open); if (marks.length === 1 && !m.wait && !m.open) ink('M0 0H' + s.W + 'V' + s.H + 'H0Z' + d, 'veil'); ink(d, (m.wait ? 'wait' : m.d.sure === 'low' ? 'low' : '') + (p.sure < .6 ? ' weak' : '')); }
      else if (marks.length === 1 && p.ok && !out && !m.wait) ink('M0 0H' + s.W + 'V' + s.H + 'H0ZM' + (x - w / 2) + ' ' + (y - h / 2) + 'h' + w + 'v' + h + 'h' + -w + 'Z', 'veil');
      m.box.classList.toggle('gone', !p.ok || out); m.box.classList.toggle('weak', p.ok && p.sure < .6); m.box.style.width = w + 'px'; m.box.style.height = h + 'px'; m.box.style.transform = 'translate(' + (x - w / 2) + 'px,' + (y - h / 2) + 'px)'; if (m.wait) return;
      var L = m.lab, lw = m.lw = m.lw || L.offsetWidth, lx, ly, show = p.ok && (out || !(B && B.mark === m)); m.arrow.toggleAttribute('hidden', !out);
      if (out) { if (m.wide !== 2) { m.wide = 2; m.lw = 0; lw = L.offsetWidth; } lx = Math.min(right - lw - 8, Math.max(8, x - lw / 2)); ly = Math.min(low - 32, Math.max(top, y - 16)); m.arrow.style.transform = 'rotate(' + Math.atan2(y - (ly + 16), x - (lx + 12)) * 180 / Math.PI + 'deg)'; }
      else { if (m.wide === 2) { m.wide = 1; m.lw = 0; lw = L.offsetWidth; } lx = Math.min(right - lw - 8, Math.max(8, x - lw / 2)); var spots = [y + h / 2 + 8, y - h / 2 - 40, y - 16].filter(function (q) { return q >= top && q + 32 <= low; }); ly = spots.find(function (q) { return !used.some(function (u) { return lx < u.x + u.w + 4 && u.x < lx + lw + 4 && q < u.y + 36 && u.y < q + 36; }); }); if (ly === undefined) show = false; }
      if (show) used.push({ x: lx, y: ly, w: lw }); L.classList.toggle('off', !show); if (show) L.style.transform = 'translate(' + lx + 'px,' + ly + 'px)';
    });
    if (H && H.line && H.moved) ink(round(H.line.map(X), true), '');
    ways.forEach(function (a) { if (!T.where(a.k).ok) return; var p = X(T.spot(a.k, a.from[0], a.from[1])), q = X(T.spot(a.k, a.to[0], a.to[1])), v = Math.atan2(q[1] - p[1], q[0] - p[0]), e = function (r) { return (q[0] - 20 * Math.cos(v + r)) + ' ' + (q[1] - 20 * Math.sin(v + r)); }; ink('M' + p[0] + ' ' + p[1] + 'L' + q[0] + ' ' + q[1], 'way'); ink('M' + e(.5) + 'L' + q[0] + ' ' + q[1] + 'L' + e(-.5), ''); });
    pins.forEach(function (n) { if (n.drag) return; var p = T.where(n.k), g = !p.ok && I.fromRoom(n.dir, s.W, s.H, s.f), x = g ? g.x : s.x + p.x * s.w, y = g ? g.y : s.y + p.y * s.h; if (p.ok) n.dir = I.toRoom(x, y, s.W, s.H, s.f); n.el.classList.toggle('gone', !p.ok && !g); n.el.style.transform = 'translate(' + (x - 24) + 'px,' + (y - 16) + 'px) scale(' + Math.min(1.5, Math.max(.6, T.pose(n.k).size)) + ')'; });
    I.list.forEach(function (i) { if (i.drag) return; var p = T.where(i.k); if (p.ok) { var z = T.pose(i.k); i.x = s.x + p.x * s.w; i.y = s.y + p.y * s.h; i.px = i.base * Math.min(4, Math.max(.25, z.size)); i.roll = z.turn; i.dir = I.toRoom(i.x, i.y, s.W, s.H, s.f); } else { var g = I.fromRoom(i.dir, s.W, s.H, s.f); if (g) { i.x = g.x; i.y = g.y; } } });
    chips(I.draw(s.W, s.H, s.f, (t || 0) / 1000), s, used, top, low); carry(s, top, low, right); var c = $('lens-ink').children; while (c.length > inks) c[c.length - 1].remove();
  }
  var chipped = []; /** The names of a 3D thing's parts. */
  function chips(l, s, used, top, low) { l.sort(function (a, b) { return b.z - a.z; }); var n = 0; l.forEach(function (p) { if (n > 9 || p.it.px < 90 || (B && !B.item)) return; var c = chipped[n]; if (!c) { c = chipped[n] = el('span', 'lc'); $('lens-marks').append(c); } if (c.textContent !== p.part.label) c.textContent = p.part.label; var w = p.part.label.length * 7.5 + 16, x = p.x + 8, y = p.y - 12; if (y < top || y + 24 > low || used.some(function (u) { return x < u.x + u.w && u.x < x + w && y < u.y + 26 && u.y < y + 26; })) return; used.push({ x: x, y: y, w: w }); c.style.transform = 'translate(' + x + 'px,' + y + 'px)'; c.hidden = false; n++; }); for (; n < chipped.length; n++) chipped[n].hidden = true; }
  function wipe() { marks.forEach(function (m) { if (m.box) m.box.remove(); if (m.lab) m.lab.remove(); if (m.text) m.text.remove(); }); marks = []; ways = []; lostAt = 0; if (held) { T.release(held); held = null; } if (B && !B.item) unbubble(); }
  function put(a, list, more) {
    var keep = held === a; if (keep) held = null; wipe(); held = a; more = more || {}; var texts = more.texts || [], arrows = more.arrows || [], span = arrows.map(function (w) { var x = Math.min(w.from[0], w.to[0]), y = Math.min(w.from[1], w.to[1]); return { x: x, y: y, w: Math.max(.05, Math.abs(w.from[0] - w.to[0])), h: Math.max(.05, Math.abs(w.from[1] - w.to[1])) }; }), ks = T.add(a, list.concat(texts, span)), s = view();
    list.forEach(function (x, i) {
      var b = el('i', 'lm new' + (x.sure === 'low' ? ' low' : '') + (x.outline ? ' drawn' : '')), l = el('b', 'll'), g = svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', hidden: '' }); g.append(svg('path', { d: 'M4 12h15M13 6l6 6-6 6' })); l.append(g, x.label + (x.sure === 'low' ? '?' : x.sure === 'medium' ? ' (probably)' : ''));
      $('lens-marks').append(b, l); marks.push({ k: ks[i], box: b, lab: l, arrow: g, d: x, ok: true, line: x.outline || null, open: x.open, wait: x.wait });
    });
    texts.forEach(function (x, i) { var w = x.w * s.w + 8, h = x.h * s.h + 4, e = el('div', 'lt', x.label); e.dir = 'auto'; e.style.width = w + 'px'; e.style.height = h + 'px'; e.style.fontSize = Math.max(9, Math.min(h * .8, Math.sqrt(w * h / (x.label.length * .72)))) + 'px'; $('lens-marks').append(e); marks.push({ k: ks[list.length + i], text: e, d: x, ok: true, sw: s.w }); });
    arrows.forEach(function (w, i) { ways.push({ k: ks[list.length + texts.length + i], from: w.from, to: w.to }); }); place();
  }

  // ---- a question: the present picture and his words go to the Mac
  /** The present picture, and a hold on it: what is found in it is followed from this very moment. line: what he drew, painted into it. */
  function snap(quiet, line, detail) {
    var v = src(); if (!v.w) return null; if (!frozen) step(); var a = T.hold(), k = Math.min(1, (detail ? 1440 : quiet ? 640 : 768) / Math.max(v.w, v.h)); shot.width = Math.round(v.w * k); shot.height = Math.round(v.h * k); var g = shot.getContext('2d'); g.drawImage(v.e, 0, 0, shot.width, shot.height);
    if (line) { g.strokeStyle = '#28f0d8'; g.lineWidth = Math.max(4, Math.max(shot.width, shot.height) / 160); g.lineJoin = g.lineCap = 'round'; g.beginPath(); line.forEach(function (p, i) { g[i ? 'lineTo' : 'moveTo'](p[0] * shot.width, p[1] * shot.height); }); g.stroke(); }
    return { a: a, jpg: new Promise(function (ok) { shot.toBlob(ok, 'image/jpeg', detail ? .8 : .72); }) };
  }
  function send(o, quiet, line) {
    var detail = /^(read|localTranslate|check|guide|localGuide|localCheck|keep|more)$/.test(o.do) || /\b(read|translate|text|label|sign|menu|serial|remember|writing|says?|written|page|small print)\b/i.test(o.q || '') || /[א-ת]/.test(o.q || '');
    var id = turn, s = snap(quiet, line, detail); if (!s) return Promise.reject(new Error('The camera is not ready yet.')); if (G) { o.title = G.title; o.step = G.steps[G.i].do; o.done = G.steps[G.i].done; o.part = G.steps[G.i].part; } if (I.list.length) { o.has = true; o.preset = I.list[I.list.length - 1].thing.preset; } if (line) put(s.a, [stroke(line)]);
    return s.jpg.then(function (b) { if (id !== turn || !on) throw new Error('Stopped');
      if (!b) throw new Error('I could not take the picture.');
      return api('/api/lens', { method: 'POST', body: b, words: JSON.stringify(o) }, /^(ask|all)$/.test(o.do) ? 10000 : o.do === 'localGuide' ? 115000 : 22500); }).then(function (r) { r.a = s.a; return r; }, function (e) { if (held === s.a) wipe(); else T.release(s.a); throw e; });
  }
  /** What he drew, as a highlight that waits for its answer. */
  function box(l) { var x = l.map(function (p) { return p[0]; }), y = l.map(function (p) { return p[1]; }), a = Math.min.apply(null, x), b = Math.min.apply(null, y); return { x: a, y: b, w: Math.max(.03, Math.max.apply(null, x) - a), h: Math.max(.03, Math.max.apply(null, y) - b) }; }
  function stroke(l) { var b = box(l), n = l.length, s = view(), gap = Math.hypot((l[0][0] - l[n - 1][0]) * s.w, (l[0][1] - l[n - 1][1]) * s.h), k = Math.max(1, Math.floor(n / 40)); b.outline = l.filter(function (_, i) { return i % k === 0; }); b.open = gap > Math.max(b.w * s.w, b.h * s.h) * .5; b.wait = true; b.label = ''; b.sure = 'high'; return b; }
  function ask(o, line) {
    if(extra?.active()&&o.do!=='eyes')extra.reset();
    if (G?.local && o.do !== 'localGuide') {
      if (o.do !== 'check' && o.do !== 'localCheck') return state('End Live Guide first');
      o.do = 'localCheck';
    }
    if (o.do === 'localGuide') auto(false);
    interrupt(); models(false);
    var local = o.do === 'item' && instantModel(o.q);
    if (local) {
      if (!src().w || (!frozen && !step())) return state('Wait for the camera');
      return stand({ do: 'item', thing: local, a: T.hold(), say: local.say }, o);
    }
    var n = ++turn; busy = true; hunt = null; hush(); if (o.do !== 'more') { unbubble(); if (!G) card(''); } state(o.do === 'item' || o.do === 'change' ? 'Building it…' : 'Looking…');
    send(o, false, line).then(function (r) { if (n !== turn || !on) return held === r.a ? wipe() : T.release(r.a); busy = false; state(''); r.line = line; answer(r, o); resume(); }, function (e) { if (n !== turn || !on) return; busy = false; auto(false); state(''); card(e.status === undefined || e.status ? e.message : 'I can’t reach your Mac.'); });
  }
  function drop(a) { if (held === a) wipe(); else T.release(a); }
  function answer(r, o) {
    if (r.do === 'clear') { drop(r.a); return stop(); } if (r.do === 'end') { drop(r.a); return end(); } if (r.do === 'next' || r.do === 'back') { drop(r.a); return go(r.do === 'next' ? 1 : -1); } if (r.do === 'repeat') { drop(r.a); return tell(); }
    if (G?.local && o.do === 'localCheck') {
      if (r.marks?.length) put(r.a, r.marks, r); else drop(r.a);
      card(G.steps[G.i].do, r.say);
      return talk(r.say);
    }
    if(o.do==='eyes'||o.do==='localTranslate'){
      if(r.texts?.length)put(r.a,[],r);else drop(r.a);
      card(r.say);state(o.do==='eyes'?r.say:'On this Mac');return talk(r.say);
    }
    if (r.note) return pin(r.a, r.note); if (r.thing) return stand(r, o); if (r.guide) { drop(r.a); G = r.guide; G.i = 0; G.fresh = r.say; return tell(); }
    if (r.do === 'more') { drop(r.a); if (B) { $('lens-acts').replaceChildren(); return talk(r.say, $('lens-tell')); } card(' '); return talk(r.say, $('lens-say')); }
    var got = r.marks, loop = r.line && stroke(r.line); if (loop && got.length === 1 && !got[0].outline && !loop.open) got[0].outline = loop.outline; // his own line is a better outline than a square
    if (loop && !got.length && !r.find && !r.texts) got = [{ x: loop.x, y: loop.y, w: loop.w, h: loop.h, outline: loop.outline, open: loop.open, label: '', sure: 'high' }];
    if (got.length || r.texts || r.arrows) { put(r.a, got, r); if (navigator.vibrate) navigator.vibrate(12); } else { drop(r.a); if (!G || r.find) wipe(); }
    var m = marks.find(function (x) { return x.box; }), full = r.say + (r.warn ? ' ' + r.warn : '');
    if (m && !G) { var acts = [['Tell me more', function () { ask({ do: 'more', q: (m.d.label ? m.d.label + '. ' : '') + 'Tell me more.' }); }]]; if (r.item || (m.d.label && marks.length === 1 && m.d.sure !== 'low')) acts.push(['Show in 3D', function () { feelIt(); ask({ do: 'item', q: r.item || m.d.label }); }]); bubble(marks.length === 1 && m.d.label ? m.d.label + (m.d.sure === 'low' ? '?' : '') : '', function () { return m.at; }, acts); B.mark = marks.length === 1 ? m : null; talk(full, $('lens-tell')); }
    else { card(' '); talk(full, $('lens-say')); if (r.warn) { $('lens-warn').textContent = r.warn; $('lens-warn').hidden = false; talk(r.say, $('lens-say'), full); } } if (!r.marks.length && r.find) seek(r.find, r.turn);
  }

  // ---- 3D things and notes
  function feelIt() { var D = window.DeviceOrientationEvent; if (feelIt.on || !D) return; feelIt.on = true; var hear = function () { addEventListener('deviceorientation', function (e) { if (on && I) I.feel(e, (screen.orientation && screen.orientation.angle) || window.orientation || 0); }); }; if (D.requestPermission) D.requestPermission().then(function (r) { if (r === 'granted') hear(); }, function () { feelIt.on = false; }); else hear(); }
  /** Bound to the place where it stands, from the picture of this moment. */
  function bind(o, x, y, a) { var s = view(), u = (x - s.x) / s.w, v = (y - s.y) / s.h; if (o.a) T.release(o.a); o.a = a || T.hold(); o.k = T.add(o.a, [{ x: u - .06, y: v - .05, w: .12, h: .1 }])[0]; o.dir = I.toRoom(x, y, s.W, s.H, s.f); }
  function stand(r, o) {
    var s = view(), old = r.do === 'change' ? I.list[I.list.length - 1] : null, i; if (held === r.a) held = null; wipe();
    if (old) { T.release(r.a); old.thing = r.thing; i = old; } else { while (I.list.length > 2) lift(I.list[0]); i = I.add(r.thing, 0); i.base = i.px = Math.min(s.W, s.H) * (tall(r.thing) < .5 ? .7 : .46); var p = r.thing.where || [.5, .6], x = Math.min(s.W * .8, Math.max(s.W * .2, s.x + p[0] * s.w)), y = Math.min(s.H * .62, Math.max(s.H * .4, s.y + p[1] * s.h)); i.x = x; i.y = y; bind(i, x, y, r.a); }
    show3(i, r.say);
  }
  function tall(t) { return Math.max.apply(null, t.parts.map(function (p) { return p.at[1] + p.size[1] / 2; })); }
  function lift(i) { T.release(i.a); I.remove(i); if (B && B.item === i) unbubble(); }
  function show3(i, say) {
    var visible = I.available();
    if (!visible) say = canRoom() ? 'The camera can’t draw 3D here. Open it in the room viewer.' : 'The camera can’t draw 3D here. Use Save 3D to open the model.';
    var acts = []; if (canRoom()) acts.push([i.thing.real ? 'Real size in the room' : 'Put it in the room', function () { room(i); }, true]); acts.push(['Save 3D', function () { room(i, true); }], ['Remove', function () { lift(i); hush(); state(HINT); }]);
    bubble(i.thing.name, function () { var w = i.px * .8, h = tall(i.thing) * i.px; return { x: i.x - w / 2, y: i.y - h - w * .16, w: w, h: h + w * .32 }; }, acts); B.item = i; talk(say || i.thing.say || i.thing.name, $('lens-tell')); state(visible ? 'Drag, pinch or turn it' : 'Model ready');
  }
  function canRoom() { var a = document.createElement('a'); return !!(a.relList && a.relList.supports && a.relList.supports('ar')); }
  /** Apple's own AR viewer: the thing on the real floor, in its real size. The camera is lent to it until he comes back. */
  function room(i, save) { var u = URL.createObjectURL(new Blob([I.usdz(i.thing)], { type: 'model/vnd.usdz+zip' })), a = document.createElement('a'); a.href = u; a.download = (i.thing.name.replace(/[^\w -]+/g, '') || 'Model') + '.usdz';
    if (save) { a.click(); setTimeout(function () { URL.revokeObjectURL(u); }, 60000); return; }
    auto(false); interrupt(); a.rel = 'ar'; a.append(document.createElement('img')); leaving = true; hush(); closeCam(); a.click(); setTimeout(function () { if (leaving && !document.hidden) { leaving = false; openCam(); } }, 2500); setTimeout(function () { URL.revokeObjectURL(u); }, 120000); }
  function pin(a, text) { drop(a); if (pins.length > 4) unpin(pins[0]); var s = view(), n = { el: el('div', 'lp', text) }, x = el('button', '', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Remove this note'); x.addEventListener('click', function () { unpin(n); }); n.el.dir = 'auto'; n.el.append(x); $('lens-marks').append(n.el); bind(n, s.W * .4, s.H * .38); pins.push(n); state('Your note stays there'); }
  function unpin(n) { T.release(n.a); n.el.remove(); pins = pins.filter(function (x) { return x !== n; }); }

  // ---- looking for a thing he can't see yet: a quiet look whenever the picture stands still somewhere new, for a minute
  function seek(what, way) { if (pic) return; hunt = { q: what, n: 0, t: Date.now() + 1500, end: Date.now() + 75000, way: way }; state(WAY[way] || 'Move slowly, I’m looking'); }
  var WAY = { left: '← Point it more to the left', right: 'Point it more to the right →', up: '↑ Point it higher', down: '↓ Point it lower', closer: 'Go a little closer', back: 'Go a little back' };
  function watch() {
    var t = Date.now(); if (busy || fingers.size) return;
    if (hunt) {
      if (t > hunt.end || hunt.n >= 14) { hunt = null; state(''); if (!marks.length) card('I did not find it. Ask again when you think it is in the picture.'); return; }
      if (t < hunt.t || calm < 8) return; var h = hunt; h.n++; h.t = t + 60000; send({ do: 'find', q: h.q }, true).then(function (r) { if (hunt !== h || !on) return T.release(r.a); if (!r.marks.length) { T.release(r.a); h.t = Date.now() + 2600; if (h.n === 2) state('Move slowly, I’m looking'); return; } hunt = null; state(''); put(r.a, r.marks); if (navigator.vibrate) navigator.vibrate(20); if (!h.again) talk('There it is.'); }, function (e) { if (hunt !== h) return; if (e.status === 429 || e.status === 409) { hunt = null; state(''); card(e.message); } else h.t = Date.now() + 5000; });
      return;
    }
    // Lost while moving fast: it looks for the same things again by itself, three times at most.
    var named = marks.filter(function (m) { return m.box && m.d.label; }); if (named.length && !B && marks.every(function (m) { return !m.ok; })) { if (!lostAt) lostAt = t; if (t - lostAt > 1200 && calm > 6 && again < 3) { again++; hunt = { q: named.map(function (m) { return m.d.label; }).slice(0, 4).join(', '), n: 11, t: t, end: t + 15000, again: true }; } } else { if (lostAt && t - lostAt > 4000) again = 0; lostAt = 0; }
  }
  function clear() { hunt = null; again = 0; hush(); unbubble(); wipe(); state(HINT); if (G) tell(true); else card(''); }

  // ---- step by step
  function tell(quiet) {
    var s = G.steps[G.i], first = G.i === 0 && G.fresh; unbubble(); $('lens-head').hidden = $('lens-steps').hidden = false; $('lens-step').textContent = 'Step ' + (G.i + 1) + ' of ' + G.steps.length + ' · ' + G.title; $('lens-back').disabled = !G.i; $('lens-next').textContent = G.i === G.steps.length - 1 ? 'Finish' : 'Next';
    card(s.do, first && G.warn ? G.warn + (s.warn ? ' ' + s.warn : '') : s.warn); if (quiet) return; wipe(); hunt = null; again = 0; talk(s.do, $('lens-say'), (first ? G.fresh + ' First: ' : 'Step ' + (G.i + 1) + '. ') + s.do + (s.warn ? ' Careful: ' + s.warn : '')); G.fresh = ''; if (G.local) { state('On your Mac · Check it to look again'); return; } if (s.part) { seek(s.part); if (hunt) { state('Looking for the ' + s.part.replace(/^the /i, '').slice(0, 40) + '…'); hunt.t = Date.now(); } } else state('');
  }
  function go(d) { if (!G) return; interrupt(); var i = G.i + d; if (i < 0) return; if (i >= G.steps.length) { var t = G.title; end(); card(t + ' is done.'); return talk('That was the last step. Well done.'); } G.i = i; tell(); }
  function end() { auto(false); interrupt(); G = null; controls(); $('lens-head').hidden = $('lens-steps').hidden = true; clear(); A.api('/api/lens/forget', { method: 'POST' }).catch(function () { /* it forgets by itself */ }); }

  // ---- asking by voice: press, talk; it stops when he stops. The microphone stays allowed while this screen is open, and reopens after speech only if Hands-free is on.
  var M = null, mctx = null, mnode = null, mstream = null;
  function mic() {
    if (M) return heard(M.any); interrupt(); var m = M = { chunks: [], any: 0, quiet: 0, ms: 0, floor: .004, talking: null }; $('lens-mic').setAttribute('aria-pressed', true); state('Listening…');
    if (!mctx) { mctx = new (window.AudioContext || window.webkitAudioContext)(); } mctx.resume();
    var ready = mnode ? Promise.resolve() : navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).then(function (s) { if (!on || M !== m) { s.getTracks().forEach(function (t) { t.stop(); }); throw new Error('closed'); } mstream = s; return mctx.audioWorklet.addModule('/mic.js').then(function () { if (!on || !mctx || mstream !== s) throw new Error('closed'); mnode = new AudioWorkletNode(mctx, 'p'); mnode.port.onmessage = function (e) { sound(e.data); }; mctx.createMediaStreamSource(s).connect(mnode); $('lens-video').play().catch(function () {}); }); });
    ready.then(function () { if (mstream) mstream.getTracks().forEach(function (t) { t.enabled = !!M; }); }).catch(function (e) { if (M !== m) return; auto(false); quietMic(); state(''); if (on) card(e && e.name === 'NotAllowedError' ? 'Allow the microphone for Jarvis, or type your question below.' : 'The microphone did not start. Type your question below.'); });
  }
  function sound(d) {
    var m = M; if (!m) return; var s = 0; for (var i = 0; i < d.length; i++) s += d[i] * d[i]; s = Math.sqrt(s / d.length); var ms = d.length / mctx.sampleRate * 1000; m.ms += ms; m.chunks.push(d); if (!m.talking) m.talking = A.listen(mctx); var yes = m.talking ? m.talking(d) : s > Math.max(.012, m.floor * 3); if (!yes) m.floor = m.floor * .9 + Math.min(s, .02) * .1;
    if (yes) { m.any += ms; m.quiet = 0; } else m.quiet += ms; if ((m.any > 150 && m.quiet > 520) || m.ms > 15000) heard(m.any); else if (m.any <= 150 && m.ms > (continuous ? 14000 : 7000)) heard(0);
  }
  function quietMic() { M = null; $('lens-mic').setAttribute('aria-pressed', false); if (mstream) mstream.getTracks().forEach(function (t) { t.enabled = false; }); }
  function heard(any) {
    var m = M; if (!m) return; var w = any > 150 && m.chunks.length ? A.wav(m.chunks, mctx.sampleRate) : null; quietMic(); if (!w) { if(extra?.mode()==='glasses'){resume();return;} auto(false); state(HINT); return; } var n = ++turn; busy = true; state('One moment…');
    api(extra?.active()?'/api/lens/local-voice':'/api/lens/hear', { method: 'POST', body: w }, 7500).then(function (r) { if (n !== turn || !on) return; busy = false; if (!r.text) { auto(false); return state('I heard no words'); } $('lens-in').value = ''; said(r.text); resume(); }, function (e) { if (n !== turn || !on) return; busy = false; auto(false); state(''); card(e.status !== 0 ? e.message : 'I can’t reach your Mac.'); });
  }
  // What needs no look is done here at once.
  function said(t) {
    var w = t.toLowerCase().replace(/^(?:(?:hey|ok|okay|jarvis)[, ]+)+/, '').replace(/[.!?]+$/, '').trim(), i = I.list[I.list.length - 1], m; if (/^(?:stop|cancel|clear|enough|quiet|never ?mind|עצור|די|stop listening|hands[- ]free off)$/.test(w)) return stop();
    if(extra.said(w))return;
    if(extra.active()) {
      if(/^(eyes|glasses)/.test(extra.mode()))return ask({do:'eyes',q:t});
      stop();
    }
    if (/^(?:start )?live guide(?: mode)?\b/.test(w)) {
      var goal = t.replace(/^.*?live guide(?: mode)?[,: ]*(?:(?:me )?(?:through|for|with|to) )?/i,'').trim();
      if (!goal) return guideInput();
      return ask({do:'localGuide', q:goal});
    }
    if (G?.local && /^(end|stop)( live)? guide$/.test(w)) return end();
    if (G?.local && /^(check( this| it| again)?|am i done|is this right)$/.test(w)) return ask({do:'localCheck'});
    var subject = modelSubject(t);
    if (/^model(?: of)?$/i.test(subject || '')) { models(true); return state('Pick one or say its name'); }
    if (!$('lens-models').hidden && instantModel(w)) return ask({ do: 'item', q: w });
    if (i && /^(?:save|download) (?:it|this|the (?:3d )?model)$/.test(w)) { room(i, true); return state('Saving the model…'); }
    if (subject || (/^(add|place|put|make|create|build|show me) /.test(w) && instantModel(w))) return ask({ do: 'item', q: subject || w });
    if (/^(?:more|tell me more|explain more)$/.test(w)) return ask({ do: 'more', q: t });
    if (G && /^(?:next|next step|done|continue|go on)$/.test(w)) return go(1); if (G && /^(?:back|go back|previous step)$/.test(w)) return go(-1); if (G && /^(?:repeat|again|say that again)$/.test(w)) return tell();
    if (i && (m = /^(?:make|paint|colou?r|turn|change) (?:it|that)(?: to)? (red|blue|green|yellow|pink|purple|white|orange|black)$/.exec(w))) {
      var colors = { red: '#eb4141', blue: '#237bff', green: '#25bd79', yellow: '#ffcd20', pink: '#ff77b2', purple: '#9658ff', white: '#fafaff', orange: '#ff761e', black: '#242738' };
      var main = i.thing.parts.reduce(function (a,b) { var volume = function (p) { return p.size[0]*p.size[1]*p.size[2]; }; return volume(b)>volume(a) ? b : a; }).color;
      i.thing.parts.forEach(function (p) { if (p.color === main) p.color = colors[m[1]]; });
      return show3(i, 'Here it is in ' + m[1] + '.');
    }
    if (i && (m = /^(?:make (?:it|that) )?(?:(much|a lot|a little|a bit) )?(bigger|larger|smaller|tinier)$/.exec(w))) { var f = /much|lot/.test(m[1] || '') ? 1.9 : /little|bit/.test(m[1] || '') ? 1.2 : 1.45; i.base *= /big|larg/.test(m[2]) ? f : 1 / f; return; } if (i && /^(?:turn|rotate|spin) (?:it|that)(?: around)?$/.test(w)) { i.yaw += Math.PI / 2; return; }
    if (i && /^(?:remove|delete|take away|hide) (?:it|that|the .+|everything)$/.test(w)) { if (/everything/.test(w)) I.list.slice().forEach(lift); else lift(i); hush(); return state(HINT); } if (!G) card('“' + t + '”'); state('Looking…'); ask({ do: 'said', q: t });
  }

  /** The picture stands still, or runs again. quiet: only while he draws. */
  function freeze(v, quiet) {
    var c = $('lens-still'), s = $('lens-video'); if (v === frozen || (v && !s.videoWidth)) return; if (v) { step(); c.width = s.videoWidth; c.height = s.videoHeight; c.getContext('2d').drawImage(s, 0, 0); } else if (pic) { pic = false; c.className = ''; fresh(); openCam(); } frozen = v; c.hidden = !v; if (quiet) return; $('lens-freeze').setAttribute('aria-pressed', v); $('lens-freeze').textContent = v ? 'Go on' : 'Freeze';
  }
  /** Nothing of the last picture is left. */
  function fresh() { extra?.reset(true); auto(false); interrupt(); models(false); unbubble(); wipe(); I.list.slice().forEach(lift); pins.slice().forEach(unpin); T = createTracker(); }
  /** A photo or a screenshot of his instead of the camera. */
  function open(file) {
    var u = URL.createObjectURL(file), i = new Image(); i.onerror = function () { URL.revokeObjectURL(u); card('I can’t open that picture.'); };
    i.onload = function () { if (!on) return; var k = Math.min(1, 2000 / Math.max(i.naturalWidth, i.naturalHeight)), c = $('lens-still'); fresh(); closeCam(); pic = true; frozen = true; c.width = Math.round(i.naturalWidth * k); c.height = Math.round(i.naturalHeight * k); c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); URL.revokeObjectURL(u); c.className = 'whole'; c.hidden = false; $('lens-freeze').setAttribute('aria-pressed', false); $('lens-freeze').textContent = 'Camera'; card(''); state(HINT); step(); };
    i.src = u;
  }
  function show() {
    if (on) return; on = true; leaving = false; T = createTracker(); I = createItems($('lens-3d')); marks = []; ways = []; pins = []; held = null; frozen = pic = false; busy = false; hunt = null; again = 0; turn++; $('lens').hidden = false; A.open(true); $('lens-still').hidden = true; $('lens-still').className = ''; $('lens-freeze').setAttribute('aria-pressed', false); $('lens-freeze').textContent = 'Freeze'; $('lens-sound').setAttribute('aria-pressed', loud);
    if (window.speechSynthesis) { speechSynthesis.cancel(); speechSynthesis.getVoices(); speechSynthesis.speak(new SpeechSynthesisUtterance(' ')); } // a phone lets a page speak only once it has spoken on a tap
    try { if (navigator.audioSession) navigator.audioSession.type = 'play-and-record'; } catch (e) { /* older iPhones */ } if (navigator.wakeLock) navigator.wakeLock.request('screen').then(function (l) { if (on) lock = l; else l.release(); }, function () {});
    openCam(); raf = requestAnimationFrame(loop); if (G) tell(true); else { $('lens-head').hidden = $('lens-steps').hidden = true; card(''); } $('lens-close').focus({ preventScroll: true });
  }
  function hide() { // a guide he is in the middle of waits here for the next time
    if (!on) return; if (G?.local) end(); hush(); fresh(); on = false; turn++; cancelAnimationFrame(raf); quietMic(); if (mstream) mstream.getTracks().forEach(function (t) { t.stop(); }); mstream = mnode = null; if (mctx) mctx.close().catch(function () {}); mctx = null; closeCam(); if (lock) lock.release().catch(function () {}); lock = null; fingers.clear(); $('lens-in').blur(); $('lens').hidden = true; A.open(false);
    var old = $('lens-3d'), c = document.createElement('canvas'); c.id = 'lens-3d'; c.setAttribute('aria-hidden', 'true'); old.replaceWith(c); // its memory on the graphics chip goes with it
    try { if (navigator.audioSession) navigator.audioSession.type = 'auto'; } catch (e) { /* older iPhones */ }
  }

  // ---- his fingers: draw around a thing, tap it, move a 3D thing, pinch and turn it
  var fingers = new Map(), H = null; // what this touch is: { line } or { item } or { pinch }
  function share(e) { var s = view(); return [Math.min(1, Math.max(0, (e.clientX - s.x) / s.w)), Math.min(1, Math.max(0, (e.clientY - s.y) / s.h))]; }
  function pair() { var p = Array.from(fingers.values()); return { d: Math.max(20, Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y)), a: Math.atan2(p[1].y - p[0].y, p[1].x - p[0].x), x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 }; }
  function down(e) {
    if ($('lens').classList.contains('typing')) return $('lens-in').blur(); if (!src().w) return; e.preventDefault(); try { this.setPointerCapture(e.pointerId); } catch (x) { /* an odd pointer */ } fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 2) { var p = pair(), it = (H && H.item) || I.pick(p.x, p.y) || I.list[I.list.length - 1]; if (H && H.line && frozen && !H.was) freeze(false, true); if (it) { it.drag = true; H = { item: it, pinch: p, base: it.px, yaw: it.yaw, moved: true }; } else H = null; return; }
    if (fingers.size > 2) return; var i = I.pick(e.clientX, e.clientY); H = i ? { item: i, x: e.clientX, y: e.clientY, ix: i.x, iy: i.y } : { line: [share(e)], x: e.clientX, y: e.clientY, was: frozen };
  }
  function move(e) {
    var f = fingers.get(e.pointerId); if (!f || !H) return; f.x = e.clientX; f.y = e.clientY;
    if (H.pinch && fingers.size === 2) { var p = pair(); H.item.px = Math.min(1600, Math.max(30, H.base * p.d / H.pinch.d)); H.item.yaw = H.yaw - (p.a - H.pinch.a); return; } var far = Math.hypot(e.clientX - H.x, e.clientY - H.y);
    if (H.item) { if (!H.moved && far < 10) return; H.moved = true; H.item.drag = true; H.item.x = H.ix + e.clientX - H.x; H.item.y = H.iy + e.clientY - H.y; return; }
    if (H.line) { if (!H.moved && far < 12) return; if (busy) return; if (!H.moved) { H.moved = true; hush(); unbubble(); wipe(); if (!frozen) freeze(true, true); } H.line.push(share(e)); }
  }
  function up(e) {
    if (!fingers.delete(e.pointerId)) return; var h = H; if (fingers.size) { return; } H = null; if (!h) return;
    if (h.item) { var i = h.item; if (h.moved) { i.drag = false; i.base = i.px; i.y = Math.max(40, i.y); if (!frozen) step(); bind(i, i.x, i.y); feelIt(); } else if (B && B.item === i) unbubble(); else show3(i); return; }
    if (!h.line) return; if (h.moved) { var bad = e.type !== 'pointerup' || h.line.length < 4; if (!bad) ask({ do: 'ask', q: $('lens-in').value.trim(), area: edges(h.line) }, h.line); $('lens-in').value = ''; if (!h.was) freeze(false, true); return; }
    if (e.type === 'pointerup') tapped(e);
  }
  function edges(l) { var b = box(l); return [b.x, b.y, b.x + b.w, b.y + b.h]; }
  function tapped(e) {
    var x = e.clientX, y = e.clientY, p = share(e), m = marks.find(function (q) { return q.at && q.d.note && !q.told && marks.length > 1 && x >= q.at.x && x <= q.at.x + q.at.w && y >= q.at.y && y <= q.at.y + q.at.h; });
    if (m) { m.told = true; bubble(m.d.label, function () { return m.at; }, [['Tell me more', function () { ask({ do: 'more', q: m.d.label + '. Tell me more.' }); }]]); return talk(m.d.note, $('lens-tell'), m.d.label + '. ' + m.d.note); } ask({ do: 'ask', q: '', x: p[0], y: p[1] });
  }
  function guideInput() {
    if (G) end();
    auto(false); interrupt();
    var input=$('lens-in'); input.value='Live guide, '; input.focus();
    state('Type what you want to do');
  }
  function fit() { var v = window.visualViewport; if (v) $('lens').style.setProperty('--kb', Math.max(0, innerHeight - v.height - v.offsetTop) + 'px'); }
  function init(a) {
    A = a; var click = function (i, f) { $(i).addEventListener('click', f); }, tap = $('lens-tap'); click('lens-close', hide); click('lens-stop', stop);
    click('lens-auto', function () { if (continuous) return stop(); interrupt(); auto(true); mic(); }); tap.addEventListener('pointerdown', down); tap.addEventListener('pointermove', move); ['pointerup', 'pointercancel'].forEach(function (n) { tap.addEventListener(n, up); }); click('lens-mic', mic); click('lens-end', end); click('lens-back', function () { go(-1); }); click('lens-next', function () { go(1); }); click('lens-check', function () { ask({ do: 'check' }); });
    extra=(${lensTools.toString()})({controls,view,src,state,stop,ask,talk,send,drop,listen:()=>{auto(true);resume()},occupied:()=>!!(pending||M?.talking||busy||speaking||hunt)},${frameStats.toString()},${maskPaint.toString()});
    click('lens-guide', guideInput);
    click('lens-all', function () { ask({ do: 'all' }); }); click('lens-add', function () { models($('lens-models').hidden); });
    $('lens-models').addEventListener('click', function (e) { var name = e.target.getAttribute('data-model'); if (name) { feelIt(); ask({ do: 'item', q: name }); } });
    click('lens-custom', function () { models(false); feelIt(); var i = $('lens-in'); i.value = 'Make a 3D model of '; i.focus(); i.setSelectionRange(i.value.length, i.value.length); }); click('lens-freeze', function () { freeze(!frozen); }); click('lens-pic', function () { $('lens-file').click(); }); $('lens-file').addEventListener('change', function () { var f = this.files[0]; this.value = ''; if (f) open(f); }); click('lens-live', function () { hide(); A.live(); }); click('lens-sound', function () { loud = !loud; this.setAttribute('aria-pressed', loud); if (!loud && window.speechSynthesis) speechSynthesis.cancel(); });
    click('lens-light', function () { var b = this, v = b.getAttribute('aria-pressed') !== 'true'; if (track) track.applyConstraints({ advanced: [{ torch: v }] }).then(function () { b.setAttribute('aria-pressed', v); }, function () { state('The light does not turn on'); }); });
    $('lens-form').addEventListener('submit', function (e) { e.preventDefault(); var i = $('lens-in'), t = i.value.trim(); if (!t || t === 'Add') return i.focus(); i.value = ''; i.blur(); if (/\b(?:add|put|place|3 ?d|visuali[sz]e|how (?:big|tall))\b/i.test(t)) feelIt(); said(t); }); $('lens-in').addEventListener('focus', function () { if (M || continuous) { auto(false); interrupt(); state(HINT); } $('lens').classList.add('typing'); fit(); }); $('lens-in').addEventListener('blur', function () { $('lens').classList.remove('typing'); });
    if (window.visualViewport) { visualViewport.addEventListener('resize', fit); visualViewport.addEventListener('scroll', fit); } document.addEventListener('visibilitychange', function () { if (document.hidden) { if (!leaving) hide(); } else if (leaving) { leaving = false; if (on) openCam(); } }); addEventListener('keydown', function (e) { if (on && e.key === 'Escape') hide(); });
  }
  window.JLens = { init: init, show: show, hide: hide, get on() { return on; } };
})();`}`;
