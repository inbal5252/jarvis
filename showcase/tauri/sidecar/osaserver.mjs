// One osascript process kept running, so a page step costs milliseconds instead of a new process each time. It takes the same
// ['-e', line, …, '--', value, …] arguments as osascript and runs the same AppleScript (NSAppleScript, the values handed to `on run argv`).
// Anything wrong with the runner itself falls back to a new osascript per call. A request that may already have run is never run twice,
// unless the caller says it only reads (replay). Stop ends the waiting request at once (the process is killed, the next call starts a new one).
import { spawn as nodeSpawn } from 'node:child_process';

/** The JavaScript for Automation program inside the kept process: one JSON line in, one JSON line out. */
export const RUNNER = String.raw`ObjC.import('Foundation');
function run() {
  var input = $.NSFileHandle.fileHandleWithStandardInput, output = $.NSFileHandle.fileHandleWithStandardOutput, cache = {}, buf = '';
  var say = function (o) { var s = JSON.stringify(o).replace(/[\u007f-\uffff]/g, function (c) { return '\\u' + ('000' + c.charCodeAt(0).toString(16)).slice(-4); }); output.writeData($(s + '\n').dataUsingEncoding($.NSUTF8StringEncoding)); };
  var exec = function (source, argv) {
    var script = cache[source] || (cache[source] = $.NSAppleScript.alloc.initWithSource($(source)));
    var list = $.NSAppleEventDescriptor.listDescriptor;
    argv.forEach(function (v, i) { list.insertDescriptorAtIndex($.NSAppleEventDescriptor.descriptorWithString($(v)), i + 1); });
    var ev = $.NSAppleEventDescriptor.appleEventWithEventClassEventIDTargetDescriptorReturnIDTransactionID(0x61657674, 0x6f617070, $.NSAppleEventDescriptor.nullDescriptor, -1, 0);
    ev.setParamDescriptorForKeyword(list, 0x2d2d2d2d);
    var err = Ref(), res = script.executeAppleEventError(ev, err);
    if (res.isNil()) { var e = ObjC.deepUnwrap(err[0]) || {}; return { ok: false, error: String(e.NSAppleScriptErrorMessage || 'AppleScript failed'), number: e.NSAppleScriptErrorNumber }; }
    var s = res.stringValue; return { ok: true, out: s.isNil() ? '' : ObjC.unwrap(s) };
  };
  try { var t = exec('on run argv\nreturn item 1 of argv\nend run', ['ready']); say({ ready: t.ok && t.out === 'ready' }); } catch (e) { say({ ready: false }); }
  for (;;) {
    var data = input.availableData; if (!Number(data.length)) return;
    buf += ObjC.unwrap($.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding));
    var i; while ((i = buf.indexOf('\n')) >= 0) {
      var line = buf.slice(0, i); buf = buf.slice(i + 1); var q = null;
      try { q = JSON.parse(line); var r = exec(q.source, q.argv); r.id = q.id; say(r); } catch (e) { say({ id: q && q.id, ok: false, broken: true, error: String(e) }); }
    }
  }
}`;

/** Chrome's words when it will not run page JavaScript for AppleScript. */
export const JS_OFF = /JavaScript through AppleScript|Apple Events is|AppleScript is turned off/i;
const PAGE_CALL = /\bexecute\b[^\n]*\bjavascript\b/i;

const ascii = (s) => s.replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
const aborted = () => Object.assign(new Error('The operation was aborted'), { name: 'AbortError', code: 'ABORT_ERR' });
/** osascript's arguments → { source, argv }, or null when they are not of the one shape the runner knows. */
export function splitArgs(args) {
  const lines = []; let i = 0;
  while (args[i] === '-e' && i + 1 < args.length) { lines.push(args[i + 1]); i += 2; }
  return lines.length && args[i] === '--' ? { source: lines.join('\n'), argv: args.slice(i + 1).map(String) } : null;
}

export function createOsaRunner({ fallback, spawn = () => nodeSpawn('osascript', ['-l', 'JavaScript', '-e', RUNNER], { stdio: ['pipe', 'pipe', 'ignore'] }), readyMs = 3000, log = () => {} } = {}) {
  let proc = null, strikes = 0, seq = 0, queue = Promise.resolve(), plainJs = false; // plainJs: page JavaScript only works in a call of its own this session
  const off = () => strikes >= 3;
  function drop(p) { if (!p) return; if (proc === p) proc = null; p.dead = true; try { p.child.kill('SIGKILL'); } catch { /* already gone */ } p.gone(); }
  function start() {
    let child; try { child = spawn(); } catch { return null; }
    const p = { child, dead: false, wait: null, buf: '' }; let isReady;
    p.ready = new Promise((r) => { isReady = r; });
    p.gone = () => { p.dead = true; if (proc === p) proc = null; isReady(false); p.wait?.(null); };
    child.on('error', p.gone); child.on('exit', p.gone); child.stdin.on('error', p.gone);
    child.stdout.setEncoding?.('utf8');
    child.stdout.on('data', (d) => {
      p.buf += d; let i;
      while ((i = p.buf.indexOf('\n')) >= 0) {
        const line = p.buf.slice(0, i); p.buf = p.buf.slice(i + 1); let m; try { m = JSON.parse(line); } catch { continue; }
        if ('ready' in m) isReady(m.ready === true); else p.wait?.(m);
      }
    });
    // The kept process never holds the app open on its own; a waiting request has its own timer.
    child.unref?.(); child.stdin.unref?.(); child.stdout.unref?.();
    return (proc = p);
  }
  /** → a ready process, or null: then nothing was sent, so a plain osascript call is safe. */
  async function ready() {
    const p = proc ?? start(); if (!p) { strikes++; return null; }
    let t; const ok = await Promise.race([p.ready, new Promise((r) => { t = setTimeout(r, readyMs, false); })]); clearTimeout(t);
    if (ok && !p.dead) return p;
    strikes++; drop(p); log('osa_runner', { step: 'not_ready', strikes }); return null;
  }
  async function one(args, req, { timeout = 8000, signal, replay = false }) {
    if (signal?.aborted) throw aborted();
    const js = PAGE_CALL.test(req.source);
    if (js && plainJs) return fallback(args, { timeout, signal });
    const p = off() ? null : await ready();
    if (signal?.aborted) throw aborted();
    if (!p) return fallback(args, { timeout, signal });
    const id = ++seq;
    const reply = await new Promise((res, rej) => {
      const end = (f, v) => { clearTimeout(timer); signal?.removeEventListener('abort', stop); p.wait = null; f(v); };
      const stop = () => { end(rej, aborted()); drop(p); };
      const timer = setTimeout(() => { end(rej, Object.assign(new Error('AppleScript timed out'), { killed: true })); strikes++; drop(p); }, timeout);
      signal?.addEventListener('abort', stop, { once: true });
      p.wait = (m) => { if (m && m.id !== id) return; end(res, m); };
      try { p.child.stdin.write(`${ascii(JSON.stringify({ id, ...req }))}\n`); } catch { p.gone(); }
    });
    if (reply?.ok) { strikes = 0; return reply.out.replace(/\n$/, ''); }
    if (reply && !reply.broken) {
      // Refused because page JavaScript is off: nothing ran, so this one call is tried once more the plain way.
      if (js && JS_OFF.test(reply.error)) {
        if (signal?.aborted) throw aborted();
        let out;
        try { out = await fallback(args, { timeout, signal }); } catch (e) { log('osa_runner', { step: 'js_needs_plain', plainOk: false }); throw e; }
        plainJs = true; log('osa_runner', { step: 'js_needs_plain', plainOk: true });
        return out;
      }
      throw new Error(`execution error: ${reply.error} (${reply.number ?? '?'})`); // the script itself failed, as osascript would say it
    }
    strikes++; drop(p); log('osa_runner', { step: reply ? 'broken' : 'crashed', strikes });
    if (replay) return fallback(args, { timeout, signal });
    throw new Error('The script runner stopped in the middle of a step, so it may or may not have happened.');
  }
  return {
    /** The same contract as running osascript with these arguments. */
    run(args, o = {}) {
      const req = splitArgs(args); if (!req) return fallback(args, o);
      if (o.signal?.aborted) return Promise.reject(aborted());
      const mine = queue.then(() => one(args, req, o)); queue = mine.catch(() => {});
      if (!o.signal) return mine;
      return new Promise((res, rej) => { const stop = () => rej(aborted()); o.signal.addEventListener('abort', stop, { once: true }); mine.then(res, rej).finally(() => o.signal.removeEventListener('abort', stop)); });
    },
    close() { drop(proc); },
  };
}
