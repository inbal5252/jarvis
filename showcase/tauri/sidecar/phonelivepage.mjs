// The phone app's two live things: the camera during a call (Jarvis sees what he points at) and the interpreter. Served as /extra.js beside the app's own
// script, which tells it the Mac's news (window.JX.news). Plain text, like mobilepage.mjs.
import { LANGS } from './interpreter.mjs';

const options = (sel) => Object.entries(LANGS).map(([c, n]) => `<option value="${c}"${c === sel ? ' selected' : ''}>${n}</option>`).join('');
export const EYE_BUTTON = String.raw`<button type="button" id="call-cam" class="glass" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l1.500-2.500h7L17 8h3v11H4ZM12 16.500a3.200 3.200 0 100-6.400 3.200 3.200 0 000 6.400Z"/></svg><span>Camera</span></button>`;
export const CAM_VIEW = String.raw`<div id="cam" hidden><video id="cam-video" playsinline muted autoplay></video><div id="cam-marks" aria-hidden="true"></div><p id="cam-state">Camera on · Jarvis can see this</p><button type="button" id="cam-flip" class="glass">Flip camera</button></div>`;
export const INTERP_BUTTON = String.raw`<button id="interp-open" class="round glass" type="button" aria-label="Interpreter"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.500a8.500 8.500 0 100 17 8.500 8.500 0 000-17ZM3.500 12h17M12 3.500c3 3 3 14 0 17M12 3.500c-3 3-3 14 0 17"/></svg></button>`;
export const INTERP_SCREEN = `<div id="interp" class="screen" role="dialog" aria-modal="true" aria-label="Interpreter" hidden>
  <div class="interp-top"><h2>Interpreter</h2><button type="button" id="interp-close" class="glass">Close</button></div>
  <div class="interp-langs"><select id="interp-a" aria-label="First language">${options('he')}</select><span aria-hidden="true">⇄</span><select id="interp-b" aria-label="Second language">${options('en')}</select></div>
  <p id="interp-state" role="status">Put your earphones in, then press Start.</p>
  <div id="interp-scroll">
    <div id="interp-help"><svg viewBox="0 0 120 84" aria-hidden="true"><path d="M14 8h48a10 10 0 0110 10v20a10 10 0 01-10 10H32L18 60V48h-4A10 10 0 014 38V18A10 10 0 0114 8Z"/><path class="two" d="M80 30h26a10 10 0 0110 10v18a10 10 0 01-10 10h-4v12L88 68H62a10 10 0 01-10-10v-2"/><path d="M20 22h36M20 34h22"/></svg><h3>Your conversation appears here</h3><p>Jarvis speaks each sentence in the other language. Only the written words are kept, on your Mac.</p><p id="interp-tell">Tell the people you’re with that they are being translated.</p></div>
    <ol id="interp-rows"></ol>
    <section id="interp-sum" class="card" hidden><h3>Summary</h3><p id="interp-sum-text" dir="auto"></p><div id="interp-follow"></div><button type="button" id="interp-remind" class="main">Make reminders</button><button type="button" id="interp-del" class="glass">Delete this transcript</button></section>
    <section id="interp-past"></section>
  </div>
  <div class="interp-opts"><button type="button" id="interp-speak" class="interp-toggle" aria-pressed="true">Voice on</button><button type="button" id="interp-half" class="interp-toggle" aria-pressed="false">No earphones</button></div>
  <div class="interp-actions"><button type="button" id="interp-hand" class="glass">Show them</button><button type="button" id="interp-go" class="main">Start</button></div>
  <div id="interp-over" hidden><div id="interp-big"></div><button type="button" id="interp-back" class="main">Back</button></div>
</div>`;

export const CSS = String.raw`
/* The calm glass of mobilepage.mjs: flat smoked panes with one thin rim, pill buttons that give when pressed. This comes after that file's style. */
header #interp-open { width: 44px; height: 44px; min-height: 48px; }
#cam[hidden], #interp[hidden], #interp-over[hidden], #interp-sum[hidden], #interp-help[hidden] { display: none; }

/* ---- the call screen: time, the lamp, one status line, what is being said, the buttons on one pane. No empty stretch. */
.calling { justify-content: flex-start; gap: 12px; padding-bottom: calc(16px + var(--sb)); }
.calling > * { flex: none; }
.calling #call-time { margin-top: 12px !important; }
.calling .orb.huge { width: 132px; height: 132px; }
.calling #call-state { font-size: 22px; padding: 0 20px; }
.calling #call-words { flex: 1 1 0; min-height: 2.8em; max-height: none; width: min(calc(100% - 32px), 30rem); overflow-y: auto; display: flex; flex-direction: column; justify-content: safe center; padding: 14px 20px; border-radius: 18px; background: var(--pane); box-shadow: var(--pane-rim); font-size: 19px; line-height: 1.4; overflow-wrap: anywhere; }
.calling #call-words:empty::before { content: 'What you say shows up here.'; color: var(--ink-3); font-size: 16px; }
.calling #watch-call:empty { display: none; }
.calling .call-buttons { align-self: center; width: min(calc(100% - 24px), 30rem); justify-content: space-evenly; gap: 6px; padding: 14px 6px 12px; border-radius: 28px; background: var(--pane); box-shadow: var(--pane-rim); }
.calling .call-buttons button { width: auto; min-width: 72px; flex: 1; color: var(--ink); }
.calling .call-buttons svg { width: 64px; height: 64px; padding: 20px; box-shadow: var(--rim); }
.calling .call-buttons button.pressed svg { filter: brightness(1.25); }
.calling #watch-call { flex: 0 1 auto; min-height: 0; overflow: hidden; }
.calling:has(#watch:not([hidden])) #call-words { min-height: 2.8em; max-height: none; padding-block: 8px; }
.calling:has(#watch:not([hidden])) #watch-img, .calling:has(#watch:not([hidden])) #watch-video { max-height: 30dvh; }
.calling:has(#call-ask:not([hidden])) #call-ask { flex: 0 1 auto; margin-top: auto; min-height: 0; max-height: 50%; display: flex; flex-direction: column; justify-content: center; overflow-y: auto; }
@media (max-height: 700px) { .calling:has(#watch:not([hidden])) #call-words { display: none; } }
#call-cam[aria-pressed=true] svg { background: var(--ink); color: #111; }

/* ---- the camera: the picture fills the phone, everything else floats on it */
#cam { position: absolute; inset: 0; z-index: 0; background: #000; }
#cam video { display: block; width: 100%; height: 100%; object-fit: cover; }
#cam-marks { position: absolute; inset: 0; overflow: hidden; pointer-events: none; z-index: 1; } #cam-marks i { position: absolute; border: 2px solid #7fe0d3; border-radius: 8px; box-shadow: 0 0 0 1px rgba(5,7,10,.6); } #cam-marks i.low { border-style: dashed; border-color: #f0c36a; } #cam-marks b { position: absolute; left: -2px; top: 100%; margin-top: 4px; padding: 0 8px; border-radius: 8px; background: rgba(10,13,17,.85); color: #f3f6f8; font: 600 14px/24px -apple-system, sans-serif; white-space: nowrap; }
#cam::after { content: ''; position: absolute; inset: 0; pointer-events: none; background: linear-gradient(to bottom, rgba(5,7,10,.7), transparent 22%, transparent 52%, rgba(5,7,10,.82)); }
.calling p#cam-state { position: absolute; z-index: 1; left: 16px; top: calc(62px + env(safe-area-inset-top)); right: 16px; width: max-content; max-width: calc(100% - 32px); margin: 0 auto; padding: 7px 14px; border-radius: 18px; background: rgba(10,13,17,.72); box-shadow: inset 0 0 0 .5px rgba(255,255,255,.16); color: var(--ink); font-size: 15px; font-weight: 500; }
#cam-state::before { content: '●'; color: #7ee2a0; margin-right: 8px; }
#cam button#cam-flip { position: absolute; z-index: 1; right: 12px; top: calc(10px + env(safe-area-inset-top)); min-height: 48px; padding: 0 16px; border-radius: 24px; background: rgba(10,13,17,.72); box-shadow: inset 0 0 0 .5px rgba(255,255,255,.24); color: var(--ink); font-size: 15px; font-weight: 500; }
.calling:has(#cam:not([hidden])) > :not(#cam) { position: relative; z-index: 1; }
.calling:has(#cam:not([hidden])) #call-time { align-self: flex-start; margin-left: 16px; min-height: 44px; display: flex; align-items: center; background: rgba(10,13,17,.72); color: var(--ink); margin-top: 10px !important; }
.calling:has(#cam:not([hidden])) #call-tap { margin-top: auto; padding: 4px; }
.calling:has(#cam:not([hidden])) .orb.huge { width: 48px; height: 48px; }
.calling:has(#cam:not([hidden])) #call-state { font-size: 18px; text-shadow: 0 1px 8px rgba(0,0,0,.7); }
.calling:has(#cam:not([hidden])) #call-words { flex: 0 0 auto; height: auto; min-height: 0; max-height: 5.6em; padding: 10px 16px; font-size: 17px; background: rgba(10,13,17,.72); }
.calling:has(#cam:not([hidden])) #call-words:empty, .calling:has(#cam:not([hidden])) #call-tip, .calling:has(#cam:not([hidden])) #watch-call { display: none; }
.calling:has(#cam:not([hidden])) .call-buttons { background: rgba(10,13,17,.72); }
.calling:has(#cam:not([hidden])) #call-ask { margin-block: 0; background: rgba(10,13,17,.9); }

/* ---- the interpreter: languages, one status line, the transcript filling the middle, two switches, two buttons */
#interp { position: fixed; inset: 0; z-index: 6; background: var(--bg); gap: 8px; padding-left: 16px; padding-right: 16px; padding-bottom: calc(16px + var(--sb)); }
#interp > * { flex: none; }
#interp p, #interp h2, #interp h3 { margin: 0; }
.interp-top { display: flex; align-items: center; justify-content: space-between; padding-top: 8px; }
.interp-top h2 { font-size: 22px; font-weight: 600; letter-spacing: -.02em; }
.interp-top button, #interp-sum button, #interp-past button { min-height: 48px; border-radius: 24px; padding: 0 16px; font-size: 15px; }
.interp-langs { display: flex; align-items: center; gap: 8px; }
.interp-langs select { -webkit-appearance: none; appearance: none; flex: 1; min-width: 0; min-height: 48px; border-radius: 24px; padding: 0 12px; font: inherit; text-align: center; text-align-last: center; background: var(--glass); color: var(--ink); border: 0; box-shadow: var(--rim); }
.interp-langs select:disabled { opacity: .6; }
.interp-langs span { color: var(--ink-3); }
#interp-state { text-align: center; font-weight: 600; min-height: 1.4em; }
#interp #interp-scroll { flex: 1; min-height: 0; overflow-y: auto; -webkit-overflow-scrolling: touch; overscroll-behavior: contain; display: flex; flex-direction: column; gap: 8px; padding: 8px; border-radius: 24px; background: var(--pane); box-shadow: var(--pane-rim); }
#interp-scroll > * { flex: none; }
#interp #interp-help { flex: 1 0 auto; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; text-align: center; padding: 8px 12px; }
#interp-help[hidden] { display: none !important; }
#interp-help svg { width: 112px; height: 78px; stroke-width: 2.4; color: var(--accent); margin-bottom: 8px; }
#interp-help svg .two { color: var(--ink-3); }
#interp-help h3 { font-size: 18px; font-weight: 600; }
#interp-help p { color: var(--ink-2); font-size: 15px; max-width: 18rem; text-wrap: balance; }
#interp-help #interp-tell { font-size: 13.5px; color: var(--ink-3); }
#interp-help[hidden] ~ #interp-rows:empty:has(~ #interp-sum[hidden]):has(~ #interp-past:empty) { flex: 1 0 auto; display: grid; place-items: center; align-content: center; }
#interp-help[hidden] ~ #interp-rows:empty:has(~ #interp-sum[hidden]):has(~ #interp-past:empty)::after { content: 'Words appear here as people talk.'; color: var(--ink-3); font-size: 16px; text-align: center; }
@media (max-height: 700px) { #interp-help svg { display: none; } #interp #interp-help { gap: 8px; } .calling .orb.huge { width: 88px; height: 88px; } }
#interp-rows { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; align-content: start; }
#interp-rows li { background: rgba(255,255,255,.055); border-radius: 16px; padding: 8px 16px; overflow-wrap: anywhere; }
#interp-rows small, #interp-rows b { text-align: start; unicode-bidi: plaintext; } #interp-rows small.none { font-style: italic; } html.home .interp-top { padding-top: 16px; }
#interp-rows small { display: block; color: var(--ink-2); font-size: 14px; }
#interp-rows b { display: block; font-size: 19px; font-weight: 600; }
#interp-sum, #interp-past { display: grid; gap: 8px; }
#interp-past:empty { display: none; }
#interp-past h3, #interp-sum h3 { font-size: 13px; font-weight: 600; color: var(--ink-3); padding: 0 4px; }
#interp-sum-text { white-space: pre-wrap; }
#interp-follow label { display: flex; gap: 8px; align-items: center; min-height: 48px; }
#interp-follow input { width: 22px; height: 22px; flex: none; accent-color: var(--accent); }
#interp-past button { text-align: left; min-height: 48px; padding: 8px 16px; }
.interp-opts { border-radius: 16px; background: var(--pane); box-shadow: var(--pane-rim); }
.interp-toggle { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; min-height: 48px; padding: 0 16px 0 16px; text-align: left; font-size: 16px; }
.interp-toggle + .interp-toggle { box-shadow: inset 0 .5px 0 rgba(255,255,255,.11); }
.interp-toggle::after { content: ''; flex: none; width: 51px; height: 31px; border-radius: 16px; background: radial-gradient(circle 13.5px at 15.5px 50%, #fff 96%, transparent) , rgba(255,255,255,.2); }
.interp-toggle[aria-pressed=true]::after { background: radial-gradient(circle 13.5px at 35.5px 50%, #fff 96%, transparent), var(--accent); }
.interp-toggle.pressed, .interp-toggle:active { background: rgba(255,255,255,.08); transform: scale(.985) !important; }
.interp-actions { display: flex; gap: 8px; }
.interp-actions button { min-height: 64px; border-radius: 30px; }
#interp-hand { padding: 0 24px; font-size: 16px; font-weight: 500; }
#interp #interp-go { flex: 1; font-size: 20px; font-weight: 700; }
#interp.on #interp-go { background: #c0362c; color: #fff; }
#interp-over { position: fixed; inset: 0; z-index: 7; background: #000; color: #fff; display: flex; flex-direction: column; padding: calc(24px + env(safe-area-inset-top)) 24px calc(24px + var(--sb)); gap: 16px; }
#interp-big { flex: 1; min-height: 0; overflow: hidden; display: flex; flex-direction: column; justify-content: flex-end; gap: 16px; font-size: clamp(28px, 8vw, 46px); font-weight: 700; line-height: 1.25; }
#interp-big:has(> p:only-child) { justify-content: center; text-align: center; }
#interp-big p:not(:last-child) { opacity: .5; }
#interp-back { min-height: 56px; border-radius: 28px; flex: none; font-size: 17px; }
`;

export const JS = String.raw`(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var el = function (tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  function api(path, o) {
    o = o || {}; var h = { 'x-jarvis': '1' }; for (var k in o.headers || {}) h[k] = o.headers[k];
    if (o.json) { h['content-type'] = 'application/json'; o.body = JSON.stringify(o.json); o.method = 'POST'; }
    return fetch(path, { method: o.method || 'GET', headers: h, body: o.body, credentials: 'same-origin', keepalive: !!o.keepalive }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.error || 'My Mac did not answer.'); e.status = r.status; throw e; } return j; });
    });
  }
  var stopTracks = function (s) { if (s) s.getTracks().forEach(function (t) { t.stop(); }); };

  // ---- the camera, during a call only. On by his press; off by his press, the end of the call, or the app leaving the screen.
  var cam = null, facing = 'environment';
  function openCam(want) { return navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: want }, width: { ideal: 1280 }, height: { ideal: 720 } } }); }
  function show(on) { $('cam').hidden = !on; $('call-cam').setAttribute('aria-pressed', on); $('call-cam').lastElementChild.textContent = on ? 'Camera off' : 'Camera'; }
  function camOff(tell) {
    var c = cam; if (!c) return; cam = null; clearInterval(c.timer); stopTracks(c.stream); $('cam-video').srcObject = null; show(false); marks(null);
    if (tell !== false) api('/api/eyes/off', { method: 'POST', keepalive: true }).catch(function () { /* the Mac turns it off by itself when no frames come */ });
  }
  function camOn() {
    if (cam || $('calling').hidden) return;
    var c = cam = { stream: null, id: null, timer: null, sent: 0, busy: false, thumb: null };
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { cam = null; $('call-words').textContent = 'This page can’t use the camera.'; return; }
    openCam(facing).then(function (s) {
      if (cam !== c) return stopTracks(s);
      c.stream = s; $('cam-video').srcObject = s; $('cam-video').play().catch(function () {}); show(true);
      return api('/api/eyes/start', { method: 'POST' }).then(function (r) { if (cam !== c) return; c.id = r.id; c.timer = setInterval(function () { frame(c); }, 300); });
    }).catch(function (e) { if (cam !== c) return; camOff(false); $('call-words').textContent = e && e.name === 'NotAllowedError' ? 'Allow the camera for Jarvis, then press Camera again.' : e.status ? e.message : 'The camera did not start.'; });
  }
  // Frames around the things he asked about (lens.mjs): the Mac answers a picture with them. The video is cut to fill the screen, so the frames are cut the same way.
  var markN = 0;
  function marks(m) {
    var box = $('cam-marks'), v = $('cam-video'), n = m ? m.n : 0; if (n === markN) return; markN = n; box.replaceChildren(); if (!m || !m.list.length || !v.videoWidth) return;
    var W = box.clientWidth, H = box.clientHeight, k = Math.max(W / v.videoWidth, H / v.videoHeight), w = v.videoWidth * k, h = v.videoHeight * k, dx = (W - w) / 2, dy = (H - h) / 2;
    m.list.forEach(function (x) { var i = document.createElement('i'), b = document.createElement('b'); if (x.sure === 'low') i.className = 'low'; i.style.left = dx + x.x * w + 'px'; i.style.top = dy + x.y * h + 'px'; i.style.width = x.w * w + 'px'; i.style.height = x.h * h + 'px'; b.textContent = x.label + (x.sure === 'low' ? '?' : ''); i.append(b); box.append(i); });
  }
  var shot = document.createElement('canvas'), small = document.createElement('canvas'); small.width = small.height = 16;
  function frame(c) {
    var v = $('cam-video'); if (cam !== c || c.busy || document.hidden || !v.videoWidth) return;
    var since = Date.now() - c.sent; if (since < 600) return;
    var g = small.getContext('2d'); g.drawImage(v, 0, 0, 16, 16); var d = g.getImageData(0, 0, 16, 16).data, diff = 0;
    if (c.thumb) for (var i = 0; i < d.length; i += 4) diff += Math.abs(d[i + 1] - c.thumb[i + 1]);
    if (since < 1000 && diff / 256 < 12) return; // once a second, sooner when the picture changes
    c.thumb = d; c.sent = Date.now(); c.busy = true;
    var k = Math.min(1, 768 / Math.max(v.videoWidth, v.videoHeight)); shot.width = Math.round(v.videoWidth * k); shot.height = Math.round(v.videoHeight * k); shot.getContext('2d').drawImage(v, 0, 0, shot.width, shot.height);
    shot.toBlob(function (b) {
      if (!b || cam !== c) { c.busy = false; return; }
      api('/api/eyes', { method: 'POST', body: b, headers: { 'content-type': 'image/jpeg', 'x-eyes': c.id } }).then(function (r) { if (cam === c) marks(r.marks); }).catch(function (e) { if (cam === c && e.status === 410) camOff(false); }).then(function () { c.busy = false; });
    }, 'image/jpeg', .6);
  }
  $('call-cam').addEventListener('click', function () { if (cam) camOff(); else camOn(); });
  $('cam-flip').addEventListener('click', function () {
    var c = cam; if (!c || !c.stream) return; facing = facing === 'environment' ? 'user' : 'environment'; stopTracks(c.stream);
    openCam(facing).then(function (s) { if (cam !== c) return stopTracks(s); c.stream = s; $('cam-video').srcObject = s; $('cam-video').play().catch(function () {}); }).catch(function () { if (cam === c) camOff(); });
  });
  new MutationObserver(function () { if ($('calling').hidden) camOff(); }).observe($('calling'), { attributes: true, attributeFilter: ['hidden'] });

  // ---- the interpreter
  var run = null, shown = null, speak = true, half = false, past = 0;
  function say(t) { $('interp-state').textContent = t; }
  function button(on) { $('interp').classList.toggle('on', on); $('interp-go').textContent = on ? 'Stop' : 'Start'; $('interp-a').disabled = $('interp-b').disabled = on; }
  var LN = function (c) { var o = c && $('interp-a').querySelector('option[value="' + c + '"]'); return o ? o.textContent : ''; };
  function rows(list, live) {
    var all = list.concat(live && (live.o || live.t) ? [live] : []);
    $('interp-rows').replaceChildren.apply($('interp-rows'), all.map(function (r) { var li = el('li'), o = el('small', r.o ? '' : 'none', r.o || (r.from ? 'Said in ' + LN(r.from) : '')), t = el('b', '', r.t || '…'); o.dir = t.dir = 'auto'; li.append(o, t); return li; }));
    $('interp-big').replaceChildren.apply($('interp-big'), all.filter(function (r) { return r.t; }).slice(-3).map(function (r) { var p = el('p', '', r.t); p.dir = 'auto'; return p; }));
    $('interp-scroll').scrollTop = $('interp-scroll').scrollHeight;
  }
  function summary(id, text, follow) {
    shown = id; $('interp-sum').hidden = false; $('interp-sum-text').textContent = text || '';
    $('interp-follow').replaceChildren.apply($('interp-follow'), (follow || []).map(function (f, i) { var l = el('label'), c = el('input'), s = el('span', '', f); c.type = 'checkbox'; c.checked = true; c.value = i; s.dir = 'auto'; l.append(c, s); return l; }));
    $('interp-remind').hidden = !(follow && follow.length); $('interp-remind').disabled = false; $('interp-remind').textContent = 'Make reminders'; $('interp-del').textContent = 'Delete this transcript';
    $('interp-scroll').scrollTop = $('interp-scroll').scrollHeight;
  }
  function history() {
    api('/api/interp/list').then(function (r) {
      $('interp-past').replaceChildren.apply($('interp-past'), (r.list.length ? [el('h3', '', 'Earlier conversations')] : []).concat(r.list.map(function (c) {
        var b = el('button', 'glass', new Date(c.at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + ' · ' + c.lines + ' lines'); b.type = 'button';
        b.addEventListener('click', function () { if (run) return; api('/api/interp/list?id=' + encodeURIComponent(c.id)).then(function (x) { if (!x.record || run) return; rows(x.record.rows); summary(c.id, x.record.summary, x.record.followups); $('interp-help').hidden = true; }); });
        return b;
      })));
    }).catch(function () { /* only the list */ });
  }
  // The iPhone may hand the microphone to the earphones, which hear only him: its own microphone is asked for instead.
  var MIC = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  function microphone() {
    return navigator.mediaDevices.getUserMedia({ audio: MIC }).then(function (s) {
      var now = (s.getAudioTracks()[0] || {}).label || '';
      if (/iphone|built-?in/i.test(now)) return s;
      return navigator.mediaDevices.enumerateDevices().then(function (l) {
        var own = l.filter(function (d) { return d.kind === 'audioinput' && /iphone|built-?in/i.test(d.label); })[0]; if (!own) return s;
        stopTracks(s); var c = { deviceId: { exact: own.deviceId } }; for (var k in MIC) c[k] = MIC[k];
        return navigator.mediaDevices.getUserMedia({ audio: c }).catch(function () { return navigator.mediaDevices.getUserMedia({ audio: MIC }); });
      }, function () { return s; });
    });
  }
  function quiet(r) { if (r.dead) return; r.dead = true; try { if (r.node) r.node.disconnect(); if (r.src) r.src.disconnect(); } catch (e) { /* gone */ } stopTracks(r.stream); if (r.lock) r.lock.release().catch(function () {}); }
  function finish(r, text) { quiet(r); if (r.ctx) r.ctx.close().catch(function () {}); try { if (navigator.audioSession) navigator.audioSession.type = 'auto'; } catch (e) { /* older iPhones */ } if (run === r) { run = null; button(false); say(text); history(); } }
  function send(r) {
    if (r.busy || r.dead || !r.id || r.len < 1600) return; // 100 ms pieces: the translation starts sooner
    var n = Math.min(r.len, 16000), out = new Int16Array(n), o = 0; while (o < n) { var a = r.queue.shift(), take = Math.min(a.length, n - o); out.set(a.subarray(0, take), o); o += take; if (take < a.length) r.queue.unshift(a.subarray(take)); } r.len -= n;
    r.busy = true; api('/api/interp/audio?id=' + encodeURIComponent(r.id), { method: 'POST', body: out.buffer, headers: { 'content-type': 'application/octet-stream' } }).catch(function () { /* a lost piece; the pull says when it is over */ }).then(function () { r.busy = false; send(r); });
  }
  function heard(r, d) {
    if (r.dead || (half && r.ctx.currentTime < r.playAt + .4)) return; // without earphones he would hear the translation back
    if (half) { var e = 0; for (var j = 0; j < d.length; j += 4) e += d[j] * d[j]; if (Math.sqrt(e / Math.max(1, d.length / 4)) > .02) r.loud = Date.now(); } // someone is talking
    var step = r.ctx.sampleRate / 16000, m = Math.floor(d.length / step), v = new Int16Array(m);
    for (var i = 0; i < m; i++) { var a = Math.floor(i * step), b = Math.max(a + 1, Math.floor((i + 1) * step)), s = 0; for (var k = a; k < b && k < d.length; k++) s += d[k]; v[i] = Math.max(-1, Math.min(1, s / (b - a))) * 32767; }
    r.queue.push(v); r.len += m; while (r.len > 160000 && r.queue.length > 1) r.len -= r.queue.shift().length; send(r);
  }
  // Without earphones the translation waits for a short pause: the microphone is shut while it plays, so it must not cut the speaker off.
  function play(r, b64, rate) { if (!half && !(r.hold && r.hold.length)) return sound(r, b64, rate); (r.hold = r.hold || []).push([b64, rate]); r.held = r.held || Date.now(); if (!r.wait) hold(r); }
  // Not for ever: a noisy room is never quiet (8 seconds at most), and after Stop (the microphone is shut) the last words play at once.
  function hold(r) { r.wait = false; if (!r.hold || !r.hold.length) return; if (half && !r.dead && Date.now() - (r.loud || 0) < 700 && Date.now() - r.held < 8000) { r.wait = true; setTimeout(function () { hold(r); }, 100); return; } r.held = 0; while (r.hold.length) { var p = r.hold.shift(); sound(r, p[0], p[1]); } }
  function sound(r, b64, rate) {
    var raw = atob(b64), n = raw.length >> 1, x = r.ctx.createBuffer(1, n, rate), f = x.getChannelData(0);
    for (var i = 0; i < n; i++) { var v = raw.charCodeAt(i * 2) | (raw.charCodeAt(i * 2 + 1) << 8); f[i] = (v > 32767 ? v - 65536 : v) / 32768; }
    var s = r.ctx.createBufferSource(); s.buffer = x; s.connect(r.ctx.destination); if (r.playAt < r.ctx.currentTime + .03) r.playAt = r.ctx.currentTime + .15; s.start(r.playAt); r.playAt += x.duration;
  }
  function pull(r) {
    if (run !== r) return;
    api('/api/interp/pull?id=' + encodeURIComponent(r.id) + '&rev=' + r.rev + '&an=' + r.an).then(function (p) {
      if (run !== r) return; r.bad = 0;
      if (p.state === 'gone') return finish(r, 'The interpreter stopped. Press Start to go on.');
      r.rev = p.rev; r.an = p.an; rows(p.rows, p.live);
      if (p.echo && !r.echo) { r.echo = true; if (!half) { half = true; $('interp-half').setAttribute('aria-pressed', 'true'); } say('I heard myself, so I now wait for a pause. With earphones I don’t have to.'); }
      if (p.audio && speak) play(r, p.audio, p.rate);
      if (p.state === 'summing') { quiet(r); button(true); say('Writing the summary…'); }
      if (p.state === 'done') { summary(r.id, p.summary, p.followups); return finish(r, 'Stopped.'); }
      pull(r);
    }).catch(function () { if (run !== r) return; if (++r.bad > 8) return finish(r, 'I can’t reach your Mac.'); setTimeout(function () { pull(r); }, 600 * r.bad); });
  }
  function start(byVoice) {
    if (run) return;
    var r = run = { id: null, queue: [], len: 0, rev: -1, an: 0, playAt: 0, bad: 0, busy: false, dead: false };
    button(true); say('Getting ready…'); $('interp-sum').hidden = true; $('interp-past').replaceChildren(); $('interp-help').hidden = true; rows([]);
    try { if (navigator.audioSession) navigator.audioSession.type = 'play-and-record'; } catch (e) { /* older iPhones */ }
    var fail = function (e) { if (run !== r) return; finish(r, e && e.name === 'NotAllowedError' ? 'Allow the microphone for Jarvis, then press Start.' : e && e.status ? e.message : 'The microphone did not start. Press Start to try again.'); };
    try {
      r.ctx = new (window.AudioContext || window.webkitAudioContext)(); r.ctx.resume().catch(function () {});
      microphone().then(function (s) {
        if (run !== r || r.dead) return stopTracks(s); r.stream = s;
        return r.ctx.audioWorklet.addModule('/mic.js').then(function () {
          if (run !== r || r.dead) return;
          // Opened by his voice, nothing was tapped: an iPhone may want a tap before it gives sound.
          if (byVoice && r.ctx.state !== 'running') return finish(r, 'Press Start to begin.');
          return api('/api/interp/start', { json: { a: $('interp-a').value, b: $('interp-b').value } }).then(function (x) {
            if (run !== r || r.dead) return api('/api/interp/stop', { json: { id: x.id } });
            r.id = x.id; r.src = r.ctx.createMediaStreamSource(s); r.node = new AudioWorkletNode(r.ctx, 'p'); r.node.port.onmessage = function (e) { heard(r, e.data); }; r.src.connect(r.node);
            say('Listening. Talk normally.'); if (navigator.wakeLock) navigator.wakeLock.request('screen').then(function (l) { r.lock = l; if (r.dead) l.release(); }, function () {});
            pull(r);
          });
        });
      }).catch(fail);
    } catch (e) { fail(e); }
  }
  function stop(why) {
    var r = run; if (!r) return;
    if (!r.id) return finish(r, 'Stopped.');
    quiet(r); say('Writing the summary…'); api('/api/interp/stop', { json: { id: r.id, why: why }, keepalive: true }).catch(function () { /* the Mac stops by itself when no sound comes */ });
  }
  function openInterp() { $('interp').hidden = false; $('app').inert = true; $('interp-over').hidden = true; if (!run) { say('Put your earphones in, then press Start.'); $('interp-help').hidden = false; $('interp-sum').hidden = true; rows([]); history(); } $('interp-go').focus(); }
  $('interp-open').addEventListener('click', openInterp);
  $('interp-go').addEventListener('click', function () { if (run) stop('button'); else start(false); });
  $('interp-close').addEventListener('click', function () { stop('button'); $('interp').hidden = true; $('app').inert = false; });
  $('interp-speak').addEventListener('click', function () { speak = !speak; this.setAttribute('aria-pressed', speak); this.textContent = speak ? 'Voice on' : 'Voice off'; });
  $('interp-half').addEventListener('click', function () { half = !half; this.setAttribute('aria-pressed', half); });
  $('interp-hand').addEventListener('click', function () { if (!$('interp-big').children.length) $('interp-big').replaceChildren(el('p', '', 'The translation appears here.')); $('interp-over').hidden = false; });
  $('interp-back').addEventListener('click', function () { $('interp-over').hidden = true; });
  $('interp-remind').addEventListener('click', function () {
    var b = this, picks = [].slice.call($('interp-follow').querySelectorAll('input:checked')).map(function (c) { return Number(c.value); }); if (!picks.length) return say('Tick at least one.');
    b.disabled = true; api('/api/interp/remind', { json: { id: shown, picks: picks } }).then(function () { b.textContent = 'Asked Jarvis. See Chat.'; }, function (e) { b.disabled = false; say(e.message); });
  });
  $('interp-del').addEventListener('click', function () {
    var b = this; if (b.textContent !== 'Press again to delete') { b.textContent = 'Press again to delete'; return; }
    api('/api/interp/delete', { json: { id: shown } }).then(function () { $('interp-sum').hidden = true; rows([]); say('Deleted.'); history(); }, function (e) { say(e.message); });
  });
  var leave = function () { camOff(); stop('hidden'); };
  document.addEventListener('visibilitychange', function () { if (document.hidden) leave(); });
  addEventListener('pagehide', leave);

  // Asked in words ("be my interpreter"): the Mac says so in its news, once.
  var seen = null; try { seen = localStorage.interp || null; } catch (e) { /* not kept */ }
  window.JX = { news: function (r, hang) {
    var w = r.interpret; if (!w || w.id === seen) return; seen = w.id; try { localStorage.interp = w.id; } catch (e) { /* not kept */ }
    if (run) return; hang(); $('interp-a').value = w.langs[0]; $('interp-b').value = w.langs[1]; openInterp(); start(true);
  } };
})();
`;
