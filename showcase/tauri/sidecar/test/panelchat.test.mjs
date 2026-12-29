// The panel's Chat tab: a nav item after Home, a message list, an input (Enter sends, Shift+Enter is a new line), a busy
// indicator with Stop, history from the sidecar's state, text-only replies; and the sidecar side (text-only turns).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { parseHTML } from 'linkedom';

const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');
const noop = () => {};
const css = read('../../../panel/panel.css');
assert.match(css, /\.chat-list \.msg\.me \{[^}]*align-self: flex-end/);
assert.match(css, /\.chat-list \.msg\.bot \{[^}]*align-self: flex-start/);
assert.match(css, /\.chat-list:focus-visible[^{]*\{[^}]*outline/);

// Loads the panel page; `tauri` replaces the desktop bridge so what the panel sends can be seen.
function load({ tauri } = {}) {
  const { window, document } = parseHTML(read('../../../panel/index.html'));
  window.Element.prototype.scrollIntoView = noop;
  window.Element.prototype.getClientRects = () => [];
  window.HTMLElement.prototype.focus = function () { document.activeElement = this; };
  const timers = [];
  if (tauri) window.__TAURI__ = { core: { invoke: tauri } };
  vm.runInNewContext(read('../../../panel/panel.js'), {
    window, document, CSS: { escape: (id) => id.replaceAll(':', '\\:') }, navigator: { platform: 'MacIntel' }, devicePixelRatio: 1,
    URLSearchParams, location: { search: '' }, addEventListener: noop, requestAnimationFrame: noop, matchMedia: () => ({ matches: true }),
    fetch: async () => ({ json: async () => ({ updates: [] }) }), getComputedStyle: () => ({ fontSize: '14px' }), setInterval: noop, clearTimeout: noop,
    setTimeout: (fn, delay) => timers.push({ fn, delay }),
  });
  return { window, document, timers, $: (s) => document.querySelector(s) };
}

// A realistic state: the one the browser preview builds.
let base;
{
  const p = load();
  const deliver = p.window.__panel;
  p.window.__panel = (m) => { if (m.kind === 'state') base = JSON.parse(JSON.stringify(m.state)); deliver(m); };
  p.timers.splice(p.timers.findIndex((t) => t.delay === 0), 1)[0].fn();
}
assert.ok(base?.name);
const NAME = base.name;

const sent = [];
const p = load({ tauri: async (cmd, args) => { sent.push([cmd, args?.msg ?? args]); return null; } });
const { window, document, $ } = p;
const mine = (type) => sent.filter(([c, m]) => c === 'sidecar_send' && m?.type === type).map(([, m]) => ({ ...m }));
const chat = (messages, extra = {}) => window.__panel({ kind: 'state', state: { ...base, busy: false, status: { state: 'ready', text: 'Ready' }, ...extra, chat: { messages } } });
chat([]);

// The nav item is first after Home, with its pane.
const navs = [...document.querySelectorAll('.navi')];
assert.equal(navs[0].dataset.page, 'home');
assert.equal(navs[1].dataset.page, 'chat');
assert.equal(navs[1].textContent.replace(/\s+/g, ''), 'Chat');
assert.equal($('#nav-chat').getAttribute('aria-controls'), 'pane-chat');
assert.equal($('#pane-chat').hidden, true);
assert.equal($('#compact-pages').options[1].value, 'chat');

// Opening it asks the sidecar for the messages; the empty hint shows; the input is labelled.
$('#nav-chat').click();
assert.deepEqual(mine('chat_watch'), [{ type: 'chat_watch', on: true }]);
assert.equal($('#pane-chat').hidden, false);
assert.equal($('.navi[aria-current]').dataset.page, 'chat');
assert.equal($('#chat-list').textContent.trim(), `Start a conversation with ${NAME}.`);
assert.equal($('#chat-list').getAttribute('role'), 'log');
assert.equal($('#chat-input').getAttribute('aria-label'), `Message ${NAME}`);
assert.equal($('#chat-busy').hidden, true);
assert.equal($('#chat-stop').hidden, true);

chat([],{localWork:'Researching a public page'});
assert.equal($('#chat-stop').hidden,false);
assert.equal($('#chat-busy').textContent,'Researching a public page');
chat([],{localWork:''});
assert.equal($('#chat-stop').hidden,true);

// History: his messages on the right, the others on the left, as plain text, newest last.
chat([{ role: 'user', text: 'hello <b>there</b>' }, { role: 'assistant', text: 'Hi Inbal.\nHow are you?' }, { role: 'user', text: 'fine' }]);
const rows = [...document.querySelectorAll('#chat-list .msg')];
assert.deepEqual(rows.map((r) => r.className.replace(' pending', '')), ['msg me', 'msg bot', 'msg me']);
assert.equal(rows[0].querySelector('p').textContent, 'hello <b>there</b>', 'plain text, never markup');
assert.equal(rows[0].querySelector('b'), null);
assert.equal(rows[1].querySelector('p').textContent, 'Hi Inbal.\nHow are you?');
assert.match(rows[0].querySelector('.sr-only').textContent, /^You/);
assert.equal(document.querySelectorAll('#chat-list .chat-empty').length, 0);

// Shift+Enter is a new line (not sent); Enter sends the typed text, as a chat message.
const input = $('#chat-input');
input.focus(); input.value = 'what is up';
const key = (init) => { const e = new window.Event('keydown', { cancelable: true }); Object.assign(e, init); input.dispatchEvent(e); return e; };
assert.equal(key({ key: 'Enter', shiftKey: true }).defaultPrevented, false);
assert.equal(mine('panel_ask').length, 0);
assert.equal(key({ key: 'Enter', shiftKey: false, isComposing: true }).defaultPrevented, false, 'composing text is left alone');
assert.equal(mine('panel_ask').length, 0);
assert.equal(key({ key: 'Enter', shiftKey: false }).defaultPrevented, true);
assert.equal(mine('panel_ask').length, 1);
assert.deepEqual(mine('panel_ask')[0], { type: 'panel_ask', id: mine('panel_ask')[0].id, text: 'what is up', chat: true });
assert.equal($('#chat-send').disabled, true, 'one message at a time until it is acknowledged');
key({ key: 'Enter' });
assert.equal(mine('panel_ask').length, 1, 'not sent twice');
// Acknowledged: the box is cleared and the panel is not hidden (the answer is read here).
window.__panel({ kind: 'asked', id: mine('panel_ask')[0].id, error: null });
assert.equal($('#chat-input').value, '');
assert.equal($('#chat-input'), input, 'the same input stays mounted');
assert.equal(document.activeElement, input);
assert.equal(sent.filter(([c]) => c === 'panel_hide').length, 0);

// Busy: the indicator and Stop show, but a new request can ask Jarvis to switch tasks.
chat([{ role: 'user', text: 'what is up', pending: true }], { busy: true, status: { state: 'busy', text: 'Thinking' } });
assert.equal($('#chat-busy').hidden, false);
assert.equal($('#chat-busy').textContent, `${NAME} is working…`);
assert.equal($('#chat-stop').hidden, false);
assert.equal($('#chat-send').disabled, false);
input.value = 'open the page now';
$('.chat-box').dispatchEvent(new window.Event('submit', { cancelable: true }));
assert.equal(mine('panel_ask').at(-1).text, 'open the page now');
window.__panel({ kind: 'asked', id: mine('panel_ask').at(-1).id, error: null });
$('#chat-stop').click();
assert.deepEqual({ ...sent.at(-1)[1] }, { type: 'menu', id: 'stop' });
// The reply arrives (text only) and the controls come back; a draft typed meanwhile and the focus are kept.
input.value = 'next one';
chat([{ role: 'user', text: 'what is up', pending: false }, { role: 'assistant', text: 'Not much.' }]);
assert.equal($('#chat-busy').hidden, true);
assert.equal($('#chat-stop').hidden, true);
assert.equal($('#chat-send').disabled, false);
assert.equal([...document.querySelectorAll('#chat-list .msg.bot p')].at(-1).textContent, 'Not much.');
assert.equal($('#chat-input'), input);
assert.equal(input.value, 'next one');
assert.equal(document.activeElement, input);

// A failed send keeps the draft and says so; an empty box sends nothing.
$('.chat-box').dispatchEvent(new window.Event('submit', { cancelable: true }));
const id = mine('panel_ask').at(-1).id;
assert.equal(mine('panel_ask').length, 3);
window.__panel({ kind: 'asked', id, error: 'Not sent' });
assert.equal(input.value, 'next one');
assert.equal($('#note').textContent, 'Not sent');
input.value = '   ';
$('.chat-box').dispatchEvent(new window.Event('submit', { cancelable: true }));
assert.equal(mine('panel_ask').length, 3);

// Generated files open using the exact reference, never a path from message text.
chat([{role:'assistant',text:'Ready',open:'build-bad01234'}],{status:{state:'off'}});
input.value='';
$('#chat-list button').click();
assert.equal(mine('panel_ask').at(-1).text,'Open build bad01234');
window.__panel({kind:'asked',id:mine('panel_ask').at(-1).id,error:null});

// Leaving the tab stops the feed.
$('#nav-home').click();
assert.deepEqual(mine('chat_watch').at(-1), { type: 'chat_watch', on: false });
assert.equal($('#pane-chat').hidden, true);

// ---- the sidecar side: a chat message is a text-only turn, everything else unchanged ----
const src = read('../sidekick.mjs');
const handler = src.match(/function panelAsk\([\s\S]*?\n}/)[0];
const queued = [], replies = [], localReceived = [];
const shell = { quickRoute:()=>false,quickTasks:{busy:false},switchRequest:null,goingOn:()=>[{label:'the current task'}],clipWords:x=>x,onMenu:async()=>{},localChat:{receive:(_t,fn)=>{localReceived.push(fn);return true}},MAC:false, config:{replies:'text'}, busy: false, queued: 0, loggingIn: null, onboarding: false, barAsk: null, voiceAsks: { answer: () => null }, logLine: noop, send: (m) => replies.push(m.msg), ensureModel: () => true, whereNow: noop, enqueue: (...a) => queued.push(a), openPanel: noop, frontSoon: null };
const ask = vm.runInNewContext(`(${handler})`, shell);
ask({ id: 1, text: 'typed on home' });
ask({ id: 2, text: ' typed in chat ', chat: true });
assert.equal(JSON.stringify(queued), JSON.stringify([['typed on home'], ['typed in chat', { textOnly: true }]]));
shell.busy = true;
ask({ id: 3, text: 'x', chat: true });
assert.equal(replies.at(-1).error,null);
assert.match(await localReceived.at(-1)(),/Stop it and switch/);
assert.equal(queued.length, 2);
shell.busy=false;shell.config.replies='voice';
ask({id:4,text:'Speak from chat too',chat:true});
assert.equal(queued.at(-1)[1].textOnly,false,'voice preference also applies to Chat');
let fastText=null;shell.quickRoute=t=>{fastText=t;return true;};
ask({id:5,text:'Open Calculator',chat:true});assert.equal(fastText,'Open Calculator');assert.equal(queued.length,3,'a handled direct action is never sent to the model again');
shell.quickRoute=()=>false;shell.busy=true;
ask({id:6,text:'open the next page',chat:true});
assert.match(await localReceived.at(-1)(),/Stop it and switch/);
ask({id:7,text:'yes, switch',chat:true});
await new Promise(resolve=>setTimeout(resolve,0));
assert.equal(queued.at(-1)[0],'open the next page','the confirmed request starts after stopping the old one');
// The turn: no voice, the Live model's audio muted, its transcript kept.
assert.match(src, /muted: textOnly \|\| config\.liveAudio === false/);
assert.match(src, /VOICE_ON\(\) && !textOnly \? speech\.start/);
assert.match(src, /!liveTextOn\(\) && !textOnly\) continue/);
assert.match(src, /m\.type === 'chat_watch'/);
console.log('panelchat ok');
