// The AR camera on his iPhone, without a call: point it at an engine and ask "where is the dipstick?", tap a thing to ask what it is, or be guided step by step.
// arlens.mjs on the Mac finds the things, artrack.mjs keeps the highlights on them here on the phone. Served as /lens.js. The camera is on only while this
// screen is open; a picture leaves the phone only with a question, or while it looks for a part he asked for.
import { createTracker, greyOf } from './artrack.mjs';
const I = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
export const LENS_SCREEN = `<div id="lens" role="dialog" aria-modal="true" aria-label="Camera with highlights" hidden>
  <video id="lens-video" playsinline muted autoplay></video><canvas id="lens-still" hidden></canvas>
  <div id="lens-tap" role="button" tabindex="0" aria-label="The camera picture. Tap a thing to ask what it is"></div><div id="lens-marks"></div>
  <div id="lens-top"><button type="button" id="lens-close" class="glass">Done</button><p id="lens-state" role="status"></p><button type="button" id="lens-light" class="glass round" aria-pressed="false" aria-label="Light" hidden>${I('M9 3h6v4l-1.500 3v10h-3V10L9 7ZM12 12.500v2')}</button><button type="button" id="lens-sound" class="glass round" aria-pressed="true" aria-label="Read answers out loud">${I('M5 9.500v5h3.500L13 18.500v-13L8.500 9.500ZM16 9a4.200 4.200 0 010 6M18.500 6.500a8 8 0 010 11')}</button></div>
  <div id="lens-foot">
    <section id="lens-card" hidden><div id="lens-head" hidden><h2 id="lens-step"></h2><button type="button" id="lens-end">End</button></div><div id="lens-text"><p id="lens-say" aria-live="polite"></p><p id="lens-warn" hidden></p></div>
      <div id="lens-steps" hidden><button type="button" id="lens-back" class="btn">Back</button><button type="button" id="lens-check" class="btn">Check it</button><button type="button" id="lens-next" class="main">Next</button></div></section>
    <div id="lens-tools"><button type="button" id="lens-all" class="btn">Name parts</button><button type="button" id="lens-freeze" class="btn" aria-pressed="false">Freeze</button><button type="button" id="lens-live" class="btn">Talk live</button></div>
    <form id="lens-form"><button type="button" id="lens-mic" class="main round" aria-pressed="false" aria-label="Ask by voice">${I('M12 15a3 3 0 003-3V6a3 3 0 00-6 0v6a3 3 0 003 3ZM6 11.500a6 6 0 0012 0M12 17.500V21')}</button><input id="lens-in" placeholder="Where is the…" aria-label="Ask about what you see" maxlength="400" enterkeyhint="send" autocomplete="off"><button id="lens-go" class="round" aria-label="Ask">${I('M12 19V5.500M6 11.500l6-6 6 6')}</button></form>
  </div>
</div>`;
export const LENS_CSS = String.raw`
/* The AR camera (mobilelens.mjs): the picture fills the screen, everything else lies on it in the same quiet dark cards, on the 8 point grid. */
#lens { position: fixed; inset: 0; z-index: 8; background: #000; color: var(--ink); overflow: hidden; display: flex; flex-direction: column; justify-content: space-between; padding: calc(env(safe-area-inset-top) + 8px) calc(env(safe-area-inset-right) + 16px) calc(var(--sb) + 8px) calc(env(safe-area-inset-left) + 16px); }
#lens > :is(video, canvas), #lens-tap, #lens-marks { position: absolute; inset: 0; width: 100%; height: 100%; } #lens > :is(video, canvas) { object-fit: cover; } #lens-marks { pointer-events: none; overflow: hidden; } #lens-tap { outline: none; touch-action: manipulation; }
#lens-top, #lens-foot { position: relative; z-index: 1; } #lens-foot { display: flex; flex-direction: column; gap: 8px; }
#lens :is(#lens-top button, #lens-card, #lens-tools .btn, #lens-form, #lens-state) { background: rgba(10,13,17,.78); box-shadow: inset 0 0 0 .5px rgba(255,255,255,.18); }
#lens-top { display: flex; align-items: center; gap: 8px; } #lens-top button { min-height: 48px; padding: 8px 16px; border-radius: 24px; font-weight: 500; } #lens .round { width: 48px; height: 48px; min-height: 48px; padding: 0; flex: none; border-radius: 24px; display: grid; place-items: center; } #lens .round svg { width: 24px; height: 24px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
#lens-top button[aria-pressed=true] { color: var(--accent-hi); } #lens-sound[aria-pressed=false] { color: var(--ink-3); }
#lens-state { flex: 1; min-width: 0; margin: 0; padding: 8px 16px; border-radius: 24px; text-align: center; font-size: 15px; line-height: 20px; } #lens-state:empty { visibility: hidden; }
#lens-card { border-radius: 24px; padding: 16px; max-height: 44vh; display: flex; flex-direction: column; } #lens-text { min-height: 0; overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y; } #lens-card p { margin: 0; font-size: 17px; line-height: 24px; overflow-wrap: anywhere; } #lens-card #lens-warn { margin-top: 8px; color: var(--warn); }
#lens-head, #lens-steps { flex: none; } #lens-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: -8px 0 8px; } #lens-head h2 { margin: 0; font-size: 15px; line-height: 20px; font-weight: 600; color: var(--accent-hi); min-width: 0; overflow-wrap: anywhere; } #lens-end { min-height: 48px; min-width: 48px; margin-right: -8px; padding: 0 8px; color: var(--ink-2); font-size: 15px; }
#lens-steps { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; margin-top: 16px; } #lens-steps button, #lens-tools button { padding: 8px; min-width: 0; font-size: 15px; } #lens-tools { display: grid; grid-template-columns: 1.4fr 1fr 1fr; gap: 8px; } #lens #lens-tools .btn[aria-pressed=true] { color: var(--accent-hi); }
#lens-form { display: flex; align-items: center; gap: 8px; padding: 4px; border-radius: 28px; margin: 0; } #lens-in { flex: 1; min-width: 0; min-height: 48px; border: 0; background: none; outline: none; font-size: 17px; padding: 0 8px; } #lens-form:focus-within { box-shadow: 0 0 0 2px var(--accent); }
#lens-mic[aria-pressed=true] { background: #c0362c; color: #fff; }
#lens.typing { bottom: var(--kb, 0px); padding-bottom: 8px; } #lens.typing #lens-tools { display: none; }
/* A highlight. One alone also dims the rest of the picture a little, so the eye goes there. */
.lm { position: absolute; left: 0; top: 0; border: 3px solid var(--accent); border-radius: 12px; will-change: transform, width, height; transition: opacity 200ms; box-shadow: 0 0 0 1.5px rgba(5,7,10,.7), inset 0 0 0 1.5px rgba(5,7,10,.5); } .lm.one { box-shadow: 0 0 0 1.5px rgba(5,7,10,.7), 0 0 0 200vmax rgba(5,7,10,.38); } .lm.low { border-style: dashed; border-color: var(--warn); } .lm.weak { opacity: .4; } .lm.gone { opacity: 0; }
@media (max-height: 640px) { #lens:has(#lens-steps:not([hidden])) #lens-tools { display: none; } }
.lm.new { animation: lm-in 500ms cubic-bezier(.2,.8,.2,1); } @keyframes lm-in { from { opacity: 0; border-width: 12px; } } @media (prefers-reduced-motion: reduce) { .lm.new { animation: none; } }
.ll { position: absolute; left: 0; top: 0; max-width: 70vw; padding: 4px 12px; border-radius: 16px; background: rgba(10,13,17,.86); color: var(--ink); font-size: 15px; line-height: 24px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; transition: opacity 200ms; } .ll.off { opacity: 0; }
.ll svg { width: 16px; height: 16px; vertical-align: -3px; margin-right: 4px; fill: none; stroke: var(--accent-hi); stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; } .ll svg[hidden] { display: none; }
@media (orientation: landscape) { #lens-foot { width: min(440px, 52vw); align-self: flex-end; } #lens-card { max-height: calc(100vh - 88px); } }
html:has(#lens:not([hidden])) { background: #000; }
`;
export const LENS_JS = `(function () { var createTracker = ${createTracker.toString()}; var greyOf = ${greyOf.toString()};${String.raw`
  var $ = function (i) { return document.getElementById(i); }, el = function (t, c, x) { var n = document.createElement(t); if (c) n.className = c; if (x) n.textContent = x; return n; };
  var A = null, on = false, stream = null, track = null, T = null, raf = 0, drawn = 0, tiny = document.createElement('canvas'), shot = document.createElement('canvas'), held = null, marks = [], frozen = false, turn = 0, busy = false, loud = true, lock = null, opened = 0;
  var G = null, hunt = null, calm = 0, lostAt = 0, again = 0, HINT = 'Tap a thing, or ask';
  function state(t) { $('lens-state').textContent = t || ''; }
  function card(t, warn) { $('lens-card').hidden = !t && !G; $('lens-say').textContent = t || ''; $('lens-warn').textContent = warn || ''; $('lens-warn').hidden = !warn; $('lens-text').scrollTop = 0; }
  // ---- his voice for the answers: the phone's own, so it also works with the Mac muted
  function hush() { if (window.speechSynthesis) speechSynthesis.cancel(); }
  function talk(t) { if (!t || !loud || !on || !window.speechSynthesis) return; hush(); var he = /[\u0590-\u05FF]/.test(t), u = new SpeechSynthesisUtterance(t.slice(0, 900)); u.voice = A.voice(he); u.lang = he ? 'he-IL' : 'en-GB'; u.rate = 1.04; speechSynthesis.speak(u); }

  // ---- the camera and the following
  function openCam() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return state('This page can’t use the camera');
    var mine = ++opened; state('Starting the camera…');
    navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } }).then(function (s) {
      if (!on || mine !== opened) return s.getTracks().forEach(function (t) { t.stop(); }); stream = s; track = s.getVideoTracks()[0]; $('lens-video').srcObject = s; $('lens-video').play().catch(function () {}); state(HINT);
      var c = track.getCapabilities ? track.getCapabilities() : {}; $('lens-light').hidden = !c.torch; track.addEventListener('ended', function () { if (on && mine === opened) { closeCam(); openCam(); } });
    }, function (e) { if (on && mine === opened) { state('No camera'); card(e && e.name === 'NotAllowedError' ? 'Allow the camera for Jarvis: iPhone Settings, Apps, Safari, Camera. Then open this again.' : 'The camera did not start. Close other apps that use it, and open this again.'); } });
  }
  function closeCam() { opened++; if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); stream = track = null; $('lens-video').srcObject = null; $('lens-light').setAttribute('aria-pressed', false); }
  /** Shares of the picture → places on the screen. The picture is cut to fill it. */
  function view() { var v = $('lens-video'), b = $('lens-marks'), W = b.clientWidth, H = b.clientHeight, k = Math.max(W / v.videoWidth, H / v.videoHeight), w = v.videoWidth * k, h = v.videoHeight * k; return { W: W, H: H, w: w, h: h, x: (W - w) / 2, y: (H - h) / 2 }; }
  function step() {
    var v = $('lens-video'); if (!v.videoWidth) return false; var k = 240 / Math.max(v.videoWidth, v.videoHeight), w = Math.round(v.videoWidth * k), h = Math.round(v.videoHeight * k); if (tiny.width !== w || tiny.height !== h) { tiny.width = w; tiny.height = h; }
    var g = tiny.getContext('2d', { willReadFrequently: true }); g.drawImage(v, 0, 0, w, h); var r = T.next(greyOf(g.getImageData(0, 0, w, h).data), w, h); calm = r.moved < .012 && r.seen > 7 ? calm + 1 : 0; return true;
  }
  function loop(t) { if (!on) return; raf = requestAnimationFrame(loop); if (t - drawn < 30 || frozen) return; drawn = t; if (step()) { place(); watch(); } }
  /** The highlights where the things are now. Out of view: an arrow at the edge. */
  function place() {
    if (!marks.length) return; var s = view(), used = [], top = $('lens-top').getBoundingClientRect().bottom + 8, foot = $('lens-foot').getBoundingClientRect(), side = foot.width < s.W * .7, low = side ? s.H - 8 : foot.top - 8, right = side ? foot.left : s.W;
    marks.forEach(function (m) {
      var p = T.where(m.k), w = Math.max(28, p.w * s.w), h = Math.max(28, p.h * s.h), x = s.x + p.x * s.w, y = s.y + p.y * s.h; m.ok = p.ok; var out = x < -8 || x > s.W + 8 || y < top - 40 || y > s.H + 8;
      m.box.classList.toggle('gone', !p.ok || out); m.box.classList.toggle('weak', p.ok && p.sure < .6); m.box.style.width = w + 'px'; m.box.style.height = h + 'px'; m.box.style.transform = 'translate(' + (x - w / 2) + 'px,' + (y - h / 2) + 'px)';
      var L = m.lab, lw = m.lw = m.lw || L.offsetWidth, lx, ly, show = p.ok; m.arrow.toggleAttribute('hidden', !out);
      if (out) { if (m.wide !== 2) { m.wide = 2; m.lw = 0; lw = L.offsetWidth; } lx = Math.min(right - lw - 8, Math.max(8, x - lw / 2)); ly = Math.min(low - 32, Math.max(top, y - 16)); m.arrow.style.transform = 'rotate(' + Math.atan2(y - (ly + 16), x - (lx + 12)) * 180 / Math.PI + 'deg)'; }
      else { if (m.wide === 2) { m.wide = 1; m.lw = 0; lw = L.offsetWidth; } lx = Math.min(right - lw - 8, Math.max(8, x - lw / 2)); var spots = [y + h / 2 + 8, y - h / 2 - 40, y - 16].filter(function (q) { return q >= top && q + 32 <= low; }); ly = spots.find(function (q) { return !used.some(function (u) { return lx < u.x + u.w + 4 && u.x < lx + lw + 4 && q < u.y + 36 && u.y < q + 36; }); }); if (ly === undefined) show = false; }
      if (show) used.push({ x: lx, y: ly, w: lw }); L.classList.toggle('off', !show); if (show) L.style.transform = 'translate(' + lx + 'px,' + ly + 'px)';
    });
  }
  function wipe() { marks.forEach(function (m) { m.box.remove(); m.lab.remove(); }); marks = []; lostAt = 0; if (held) { T.release(held); held = null; } }
  function put(a, list) {
    wipe(); held = a; T.add(a, list).forEach(function (k, i) {
      var x = list[i], b = el('i', 'lm new' + (x.sure === 'low' ? ' low' : '') + (list.length === 1 ? ' one' : '')), l = el('b', 'll'), s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('hidden', ''); p.setAttribute('d', 'M4 12h15M13 6l6 6-6 6'); s.append(p); l.append(s, x.label + (x.sure === 'low' ? '?' : x.sure === 'medium' ? ' (probably)' : ''));
      $('lens-marks').append(b, l); marks.push({ k: k, box: b, lab: l, arrow: s, d: x, ok: true });
    }); place();
  }

  // ---- a question: the present picture and his words go to the Mac
  /** The present picture, and a hold on it: what is found in it is followed from this very moment. */
  function snap(quiet) {
    var v = $('lens-video'); if (!v.videoWidth) return null; if (!frozen) step(); var a = T.hold(), k = Math.min(1, (quiet ? 1024 : 1440) / Math.max(v.videoWidth, v.videoHeight)); shot.width = Math.round(v.videoWidth * k); shot.height = Math.round(v.videoHeight * k); shot.getContext('2d').drawImage(frozen ? $('lens-still') : v, 0, 0, shot.width, shot.height);
    return { a: a, jpg: new Promise(function (ok) { shot.toBlob(ok, 'image/jpeg', quiet ? .72 : .8); }) };
  }
  function send(o, quiet) {
    var s = snap(quiet); if (!s) return Promise.reject(new Error('The camera is not ready yet.')); if (G) { o.title = G.title; o.step = G.steps[G.i].do; o.done = G.steps[G.i].done; }
    return s.jpg.then(function (b) { if (!b) throw new Error('I could not take the picture.'); return A.api('/api/lens', { method: 'POST', body: b, words: JSON.stringify(o) }); }).then(function (r) { r.a = s.a; return r; }, function (e) { T.release(s.a); throw e; });
  }
  function ask(o) {
    if (busy && o.do !== 'said') return; var n = ++turn; busy = true; hunt = null; hush(); state('Looking…');
    send(o).then(function (r) { if (n !== turn || !on) return T.release(r.a); busy = false; state(''); answer(r, o); }, function (e) { if (n !== turn || !on) return; busy = false; state(''); card(e.status === undefined ? e.message : e.status ? e.message : 'I can’t reach your Mac.'); });
  }
  function answer(r, o) {
    if (r.do === 'clear') { T.release(r.a); return clear(); } if (r.do === 'end') { T.release(r.a); return end(); } if (r.do === 'next' || r.do === 'back') { T.release(r.a); return go(r.do === 'next' ? 1 : -1); } if (r.do === 'repeat') { T.release(r.a); return tell(); }
    if (r.guide) { T.release(r.a); G = r.guide; G.i = 0; G.fresh = r.say; return tell(); }
    if (r.marks.length) { put(r.a, r.marks); if (navigator.vibrate) navigator.vibrate(12); } else { T.release(r.a); if (!G || r.find) wipe(); }
    card(r.say, r.warn); talk(r.say + (r.warn ? ' ' + r.warn : '')); if (!r.marks.length && r.find) seek(r.find, r.turn);
  }
  // ---- looking for a part he can't see yet: a quiet look whenever the picture stands still somewhere new, for a minute
  function seek(what, way) { hunt = { q: what, n: 0, t: Date.now() + 1500, end: Date.now() + 75000, way: way }; state(WAY[way] || 'Move slowly, I’m looking'); }
  var WAY = { left: '← Point it more to the left', right: 'Point it more to the right →', up: '↑ Point it higher', down: '↓ Point it lower', closer: 'Go a little closer', back: 'Go a little back' };
  function watch() {
    var t = Date.now(); if (busy) return;
    if (hunt) {
      if (t > hunt.end || hunt.n >= 14) { hunt = null; state(''); if (!marks.length) card('I did not find it. Ask again when you think it is in the picture.'); return; }
      if (t < hunt.t || calm < 8) return; var h = hunt; h.n++; h.t = t + 60000; send({ do: 'find', q: h.q }, true).then(function (r) { if (hunt !== h || !on) return T.release(r.a); if (!r.marks.length) { T.release(r.a); h.t = Date.now() + 2600; if (h.n === 2) state('Move slowly, I’m looking'); return; } hunt = null; state(''); put(r.a, r.marks); if (navigator.vibrate) navigator.vibrate(20); if (!h.again) talk('There it is.'); }, function (e) { if (hunt !== h) return; if (e.status === 429 || e.status === 409) { hunt = null; state(''); card(e.message); } else h.t = Date.now() + 5000; });
      return;
    }
    // Lost while moving fast: it looks for the same things again by itself, three times at most.
    if (marks.length && marks.every(function (m) { return !m.ok; })) { if (!lostAt) lostAt = t; if (t - lostAt > 1200 && calm > 6 && again < 3) { again++; var q = marks.map(function (m) { return m.d.label; }).slice(0, 4).join(', '); hunt = { q: q, n: 11, t: t, end: t + 15000, again: true }; } } else { if (lostAt && t - lostAt > 4000) again = 0; lostAt = 0; }
  }
  function clear() { hunt = null; again = 0; hush(); wipe(); state(HINT); if (G) tell(true); else card(''); }

  // ---- step by step
  function tell(quiet) {
    var s = G.steps[G.i], first = G.i === 0 && G.fresh; $('lens-head').hidden = $('lens-steps').hidden = false; $('lens-step').textContent = 'Step ' + (G.i + 1) + ' of ' + G.steps.length + ' · ' + G.title; $('lens-back').disabled = !G.i; $('lens-next').textContent = G.i === G.steps.length - 1 ? 'Finish' : 'Next';
    card(s.do, first && G.warn ? G.warn + (s.warn ? ' ' + s.warn : '') : s.warn); if (quiet) return; wipe(); hunt = null; again = 0; talk((first ? G.fresh + ' First: ' : 'Step ' + (G.i + 1) + '. ') + s.do + (s.warn ? ' Careful: ' + s.warn : '')); G.fresh = ''; if (s.part) { seek(s.part); state('Looking for the ' + s.part.replace(/^the /i, '').slice(0, 40) + '…'); hunt.t = Date.now(); } else state('');
  }
  function go(d) { if (!G) return; var i = G.i + d; if (i < 0) return; if (i >= G.steps.length) { var t = G.title; end(); card(t + ' is done.'); return talk('That was the last step. Well done.'); } G.i = i; tell(); }
  function end() { G = null; turn++; busy = false; $('lens-head').hidden = $('lens-steps').hidden = true; clear(); A.api('/api/lens/forget', { method: 'POST' }).catch(function () { /* it forgets by itself */ }); }

  // ---- asking by voice: press, talk; it stops when he stops. The microphone stays allowed while this screen is open, but only listens after a press.
  var M = null, mctx = null, mnode = null, mstream = null;
  function mic() {
    if (M) return heard(M.any); hush(); var m = M = { chunks: [], any: 0, quiet: 0, ms: 0, floor: .004, talking: null }; $('lens-mic').setAttribute('aria-pressed', true); state('Listening…'); 
    if (!mctx) { mctx = new (window.AudioContext || window.webkitAudioContext)(); } mctx.resume();
    var ready = mnode ? Promise.resolve() : navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).then(function (s) { if (!on) { s.getTracks().forEach(function (t) { t.stop(); }); throw new Error('closed'); } mstream = s; return mctx.audioWorklet.addModule('/mic.js').then(function () { if (!on || !mctx) throw new Error('closed'); mnode = new AudioWorkletNode(mctx, 'p'); mnode.port.onmessage = function (e) { sound(e.data); }; mctx.createMediaStreamSource(s).connect(mnode); $('lens-video').play().catch(function () {}); }); });
    ready.then(function () { if (mstream) mstream.getTracks().forEach(function (t) { t.enabled = !!M; }); }).catch(function (e) { if (M !== m) return; quietMic(); state(''); if (on) card(e && e.name === 'NotAllowedError' ? 'Allow the microphone for Jarvis, or type your question below.' : 'The microphone did not start. Type your question below.'); });
  }
  function sound(d) {
    var m = M; if (!m) return; var s = 0; for (var i = 0; i < d.length; i++) s += d[i] * d[i]; s = Math.sqrt(s / d.length); var ms = d.length / mctx.sampleRate * 1000; m.ms += ms; m.chunks.push(d); if (!m.talking) m.talking = A.listen(mctx); var yes = m.talking ? m.talking(d) : s > Math.max(.012, m.floor * 3); if (!yes) m.floor = m.floor * .9 + Math.min(s, .02) * .1;
    if (yes) { m.any += ms; m.quiet = 0; } else m.quiet += ms; if ((m.any > 200 && m.quiet > 1000) || m.ms > 15000) heard(m.any); else if (!m.any && m.ms > 7000) heard(0);
  }
  function quietMic() { M = null; $('lens-mic').setAttribute('aria-pressed', false); if (mstream) mstream.getTracks().forEach(function (t) { t.enabled = false; }); }
  function heard(any) {
    var m = M; if (!m) return; var w = any > 150 && m.chunks.length ? A.wav(m.chunks, mctx.sampleRate) : null; quietMic(); if (!w) { state(HINT); return; } var n = ++turn; busy = true; state('One moment…');
    A.api('/api/lens/hear', { method: 'POST', body: w }).then(function (r) { if (n !== turn || !on) return; busy = false; if (!r.text) return state('I heard no words'); $('lens-in').value = ''; said(r.text); }, function (e) { if (n !== turn || !on) return; busy = false; state(''); card(e.status ? e.message : 'I can’t reach your Mac.'); });
  }
  // What needs no look is done here at once.
  function said(t) {
    var w = t.toLowerCase().replace(/^(?:(?:hey|ok|okay|jarvis)[, ]+)+/, '').replace(/[.!?]+$/, '').trim(); if (/^(?:stop|cancel|clear|enough|quiet|never ?mind)$/.test(w)) { turn++; busy = false; return clear(); }
    if (G && /^(?:next|next step|done|continue|go on)$/.test(w)) return go(1); if (G && /^(?:back|go back|previous step)$/.test(w)) return go(-1); if (G && /^(?:repeat|again|say that again)$/.test(w)) return tell(); card('“' + t + '”'); ask({ do: 'said', q: t });
  }

  function freeze(v) { var c = $('lens-still'), s = $('lens-video'); if (v && !s.videoWidth) return; if (v) { step(); c.width = s.videoWidth; c.height = s.videoHeight; c.getContext('2d').drawImage(s, 0, 0); place(); } frozen = v; c.hidden = !v; $('lens-freeze').setAttribute('aria-pressed', v); $('lens-freeze').textContent = v ? 'Go on' : 'Freeze'; }
  function show() {
    if (on) return; on = true; T = createTracker(); marks = []; held = null; frozen = false; busy = false; hunt = null; again = 0; turn++; $('lens').hidden = false; A.open(true); $('lens-still').hidden = true; $('lens-freeze').setAttribute('aria-pressed', false); $('lens-freeze').textContent = 'Freeze'; $('lens-sound').setAttribute('aria-pressed', loud);
    if (window.speechSynthesis) { speechSynthesis.cancel(); speechSynthesis.getVoices(); speechSynthesis.speak(new SpeechSynthesisUtterance(' ')); } // a phone lets a page speak only once it has spoken on a tap
    try { if (navigator.audioSession) navigator.audioSession.type = 'play-and-record'; } catch (e) { /* older iPhones */ } if (navigator.wakeLock) navigator.wakeLock.request('screen').then(function (l) { if (on) lock = l; else l.release(); }, function () {});
    openCam(); raf = requestAnimationFrame(loop); if (G) tell(true); else { $('lens-head').hidden = $('lens-steps').hidden = true; card(''); } $('lens-close').focus({ preventScroll: true });
  }
  function hide() { // a guide he is in the middle of waits here for the next time
    if (!on) return; on = false; turn++; cancelAnimationFrame(raf); hush(); quietMic(); if (mstream) mstream.getTracks().forEach(function (t) { t.stop(); }); mstream = mnode = null; if (mctx) mctx.close().catch(function () {}); mctx = null; closeCam(); wipe(); hunt = null; if (lock) lock.release().catch(function () {}); lock = null; $('lens-in').blur(); $('lens').hidden = true; A.open(false);
    try { if (navigator.audioSession) navigator.audioSession.type = 'auto'; } catch (e) { /* older iPhones */ }
  }
  function tapped(e) {
    if ($('lens').classList.contains('typing')) return $('lens-in').blur(); if (busy || !$('lens-video').videoWidth) return; var s = view(), x = e.clientX, y = e.clientY; var m = marks.find(function (q) { var r = q.box.getBoundingClientRect(); return q.ok && q.d.note && !q.told && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; });
    if (m) { m.told = true; var t = m.d.label + ': ' + m.d.note; card(t); return talk(t); } ask({ do: 'ask', q: '', x: (x - s.x) / s.w, y: (y - s.y) / s.h });
  }
  function fit() { var v = window.visualViewport; if (v) $('lens').style.setProperty('--kb', Math.max(0, innerHeight - v.height - v.offsetTop) + 'px'); }
  function init(a) {
    A = a; var click = function (i, f) { $(i).addEventListener('click', f); }; click('lens-close', hide); click('lens-tap', tapped); click('lens-mic', mic); click('lens-end', end); click('lens-back', function () { go(-1); }); click('lens-next', function () { go(1); }); click('lens-check', function () { ask({ do: 'check' }); });
    click('lens-all', function () { ask({ do: 'all' }); }); click('lens-freeze', function () { freeze(!frozen); }); click('lens-live', function () { hide(); A.live(); }); click('lens-sound', function () { loud = !loud; this.setAttribute('aria-pressed', loud); if (!loud) hush(); });
    click('lens-light', function () { var b = this, v = b.getAttribute('aria-pressed') !== 'true'; if (track) track.applyConstraints({ advanced: [{ torch: v }] }).then(function () { b.setAttribute('aria-pressed', v); }, function () { state('The light does not turn on'); }); });
    $('lens-form').addEventListener('submit', function (e) { e.preventDefault(); var i = $('lens-in'), t = i.value.trim(); if (!t) return i.focus(); i.value = ''; i.blur(); said(t); }); $('lens-in').addEventListener('focus', function () { $('lens').classList.add('typing'); fit(); }); $('lens-in').addEventListener('blur', function () { $('lens').classList.remove('typing'); });
    if (window.visualViewport) { visualViewport.addEventListener('resize', fit); visualViewport.addEventListener('scroll', fit); } document.addEventListener('visibilitychange', function () { if (document.hidden) hide(); }); addEventListener('keydown', function (e) { if (on && e.key === 'Escape') hide(); });
  }
  window.JLens = { init: init, show: show, hide: hide, get on() { return on; } };
})();`}`;
