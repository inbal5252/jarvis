// The page in the phone app where he listens to a call Jarvis makes for him, takes it over or hangs up (callout.mjs). Its own small page, at /callout.
const HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover"><meta name="theme-color" content="#0a0d11"><title>Jarvis call</title><link rel="stylesheet" href="/callout.css"></head><body>
<main><a href="/">‹ Jarvis</a><section class="card top"><h1 id="who">No call right now</h1><p id="state" role="status"></p></section>
<section class="card talk"><ol id="rows"></ol></section>
<div class="row"><button type="button" id="listen">Listen</button><button type="button" id="take" class="main">Take over</button><button type="button" id="hang" class="stop">Hang up</button></div></main><script src="/callout.js"></script></body></html>`;
const CSS = `/* The calm glass of the phone app (mobilepage.mjs). */
*{box-sizing:border-box}html,body{position:fixed;inset:0;margin:0;overflow:hidden;overscroll-behavior:none}
body{background:radial-gradient(26rem 24rem at 1.6rem 2.6rem,oklch(64% .12 235 / .22),transparent 72%),#0a0d11;color:#f3f6f8;font:400 16px/1.4 -apple-system,BlinkMacSystemFont,"SF Pro Text","Inter",system-ui,sans-serif;-webkit-text-size-adjust:100%;-webkit-user-select:none;user-select:none;color-scheme:dark}
main{height:100%;max-width:640px;margin:0 auto;display:flex;flex-direction:column;gap:10px;padding:calc(8px + env(safe-area-inset-top)) max(16px,env(safe-area-inset-right)) calc(14px + env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left))}
a{align-self:flex-start;display:inline-flex;align-items:center;min-height:44px;padding:0 16px;border-radius:22px;background:rgba(255,255,255,.085);box-shadow:inset 0 0 0 .5px rgba(255,255,255,.16),inset 0 1px 0 rgba(255,255,255,.07);color:#f3f6f8;text-decoration:none;font-size:15px;font-weight:500}
.card{background:rgba(255,255,255,.045);box-shadow:inset 0 0 0 .5px rgba(255,255,255,.12);border-radius:18px;padding:14px 16px}
.top{text-align:center}h1{font-size:28px;font-weight:600;letter-spacing:-.022em;line-height:1.2;margin:0;overflow-wrap:anywhere}p{margin:4px 0 0;color:#c9d1d8}p:empty{display:none}
.talk{flex:1;min-height:0;display:flex;flex-direction:column;overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;-webkit-user-select:text;user-select:text}
ol{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}ol:empty{margin:auto}ol:empty::after{content:'What is said on the call appears here.';color:#a9b4bd;text-align:center;display:block}
li{align-self:flex-start;max-width:88%;padding:9px 14px;border-radius:18px 18px 18px 6px;background:rgba(255,255,255,.08);overflow-wrap:anywhere}li b{display:block;font-size:13px;font-weight:600;color:#a9b4bd}li span{display:block}
.row{display:flex;gap:9px}button{flex:1;min-height:60px;border:0;border-radius:30px;background:rgba(255,255,255,.085);box-shadow:inset 0 0 0 .5px rgba(255,255,255,.16),inset 0 1px 0 rgba(255,255,255,.07);color:inherit;font:500 16px/1.2 -apple-system,BlinkMacSystemFont,system-ui,sans-serif;padding:0 10px;cursor:pointer;-webkit-tap-highlight-color:transparent;touch-action:manipulation;transition:transform .16s cubic-bezier(.2,.8,.2,1),filter .16s}
button.main{background:oklch(80% .1 190);color:oklch(20% .03 190);box-shadow:none;font-weight:600}button.stop{background:#c0362c;color:#fff;box-shadow:none;font-weight:600}
button[aria-pressed=true]{background:oklch(80% .1 190 / .24);color:oklch(89% .07 190);box-shadow:inset 0 0 0 1.5px oklch(80% .1 190)}
button:active:not(:disabled),a:active{transform:scale(.96);filter:brightness(1.15);transition-duration:.05s}button:disabled{opacity:.4;cursor:default}
a:focus-visible,button:focus-visible{outline:2px solid oklch(89% .07 190);outline-offset:2px}
@media (prefers-reduced-motion:reduce){button{transition:none}button:active,a:active{transform:none}}`;
const JS = String.raw`(function () {
  var $ = function (id) { return document.getElementById(id); }, id = null, n = 0, ctx = null, at = 0, listening = false, mic = null, shown = '';
  function api(path, o) { o = o || {}; var h = { 'x-jarvis': '1' }; if (o.json) { h['content-type'] = 'application/json'; o.body = JSON.stringify(o.json); o.method = 'POST'; }
    return fetch(path, { method: o.method || 'GET', headers: h, body: o.body, credentials: 'same-origin' }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || 'My Mac did not answer.'); return j; }); }); }
  function play(b64) { var s = atob(b64), len = s.length / 2; if (!ctx || !len) return; var a = ctx.createBuffer(1, len, 8000), d = a.getChannelData(0), i; for (i = 0; i < len; i++) { var v = s.charCodeAt(2 * i) | (s.charCodeAt(2 * i + 1) << 8); d[i] = (v > 32767 ? v - 65536 : v) / 32768; }
    var src = ctx.createBufferSource(); src.buffer = a; src.connect(ctx.destination); if (at < ctx.currentTime || at > ctx.currentTime + 1.5) at = ctx.currentTime + 0.15; src.start(at); at += a.duration; }
  function poll() {
    api('/api/callout/pull?after=' + (listening ? n : -1)).then(function (x) {
      if (x.id !== id) { id = x.id; n = 0; }
      var on = x.state === 'ringing' || x.state === 'talking' || x.state === 'owner';
      $('who').textContent = x.id ? 'Call with ' + x.name : 'No call right now';
      $('state').textContent = { ringing: 'Ringing…', talking: 'Jarvis is talking. ' + x.seconds + ' s', owner: 'You are talking. ' + x.seconds + ' s', done: x.result || 'The call is over.' }[x.state] || '';
      $('listen').disabled = !on; $('take').disabled = x.state !== 'talking' && x.state !== 'owner'; $('hang').disabled = !on;
      var now = JSON.stringify(x.rows || []); if (now !== shown) { shown = now; $('rows').replaceChildren(); (x.rows || []).forEach(add); }
      if (listening && x.audio) play(x.audio); if (x.n != null && listening) n = x.n;
      if (!on && mic) stopMic();
      setTimeout(poll, on ? 250 : 2000);
    }, function (e) { $('state').textContent = e.message; setTimeout(poll, 3000); });
  }
  function add(r) { var li = document.createElement('li'), b = document.createElement('b'), t = document.createElement('span'); b.textContent = r.who; t.textContent = r.text; t.dir = 'auto'; li.append(b, t); $('rows').append(li); }
  function audioOn() { if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)(); ctx.resume(); }
  $('listen').addEventListener('click', function () { audioOn(); listening = !listening; if (listening) n = 0; $('listen').setAttribute('aria-pressed', listening); });
  $('hang').addEventListener('click', function () { api('/api/callout/hang', { json: { id: id } }).catch(function (e) { $('state').textContent = e.message; }); });
  function stopMic() { if (!mic) return; mic.node.disconnect(); mic.src.disconnect(); mic.stream.getTracks().forEach(function (t) { t.stop(); }); mic = null; $('take').setAttribute('aria-pressed', false); }
  $('take').addEventListener('click', function () {
    audioOn(); if (mic) return;
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).then(function (stream) {
      return api('/api/callout/take', { json: { id: id } }).then(function () {
        var src = ctx.createMediaStreamSource(stream), node = ctx.createScriptProcessor(4096, 1, 1), step = ctx.sampleRate / 16000;
        node.onaudioprocess = function (e) { var x = e.inputBuffer.getChannelData(0), out = new Int16Array(Math.floor(x.length / step)), i; for (i = 0; i < out.length; i++) out[i] = Math.max(-1, Math.min(1, x[Math.floor(i * step)])) * 32767; e.outputBuffer.getChannelData(0).fill(0);
          fetch('/api/callout/mic?id=' + encodeURIComponent(id), { method: 'POST', headers: { 'x-jarvis': '1', 'content-type': 'application/octet-stream' }, body: out.buffer, credentials: 'same-origin' }).catch(function () {}); };
        src.connect(node); node.connect(ctx.destination); mic = { stream: stream, src: src, node: node }; $('take').setAttribute('aria-pressed', true); if (!listening) { listening = true; n = 0; $('listen').setAttribute('aria-pressed', true); }
      });
    }).catch(function (e) { $('state').textContent = e.message || 'The microphone did not start.'; });
  });
  document.addEventListener('touchstart', function () {}, { passive: true }); // Safari shows :active only when the page listens for touches
  poll();
})();`;
export const CALLOUT_PAGES = { '/callout': ['text/html; charset=utf-8', HTML], '/callout.css': ['text/css; charset=utf-8', CSS], '/callout.js': ['text/javascript; charset=utf-8', JS] };
