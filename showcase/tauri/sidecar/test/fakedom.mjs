// A very small stand-in DOM for the overlay scripts (showcase/roamies/*.js): enough elements, classes, listeners and
// events to drive agent-home.js without a browser. Used by agenthomeui.test.mjs. Not a general DOM.
export class El {
  constructor(tag) {
    this.tag = tag; this.children = []; this.attrs = {}; this.dataset = {}; this.style = { setProperty() {} }; this._cls = new Set(); this.listeners = {};
    this.parentElement = null; this.isConnected = true; this.disabled = false; this.hidden = false; this._text = '';
    this.offsetWidth = 300; this.offsetHeight = 200; this.clientWidth = 300; this.width = 0; this.height = 0; this.title = '';
  }
  get className() { return [...this._cls].join(' '); }
  set className(v) { this._cls = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get classList() {
    const s = this._cls;
    return { add: (...c) => c.forEach((x) => s.add(x)), remove: (...c) => c.forEach((x) => s.delete(x)), contains: (c) => s.has(c),
      toggle: (c, on) => { if (on ?? !s.has(c)) s.add(c); else s.delete(c); return s.has(c); } };
  }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
  set textContent(v) { for (const c of this.children) c.parentElement = null; this.children = []; this._text = String(v ?? ''); }
  set innerHTML(v) { this.textContent = ''; this._html = v; }
  get lastElementChild() { return this.children.at(-1) ?? null; }
  _adopt(n) { if (n && typeof n === 'object') { n.parentElement?.children.splice(n.parentElement.children.indexOf(n), 1); n.parentElement = this; } }
  append(...nodes) { for (const n of nodes) { if (typeof n === 'string') continue; this._adopt(n); this.children.push(n); } }
  appendChild(n) { this.append(n); return n; }
  prepend(...nodes) { for (const n of nodes) { this._adopt(n); this.children.unshift(n); } }
  remove() { const p = this.parentElement; if (p) p.children.splice(p.children.indexOf(this), 1); this.parentElement = null; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  addEventListener(t, f) { (this.listeners[t] ??= []).push(f); }
  fire(t, ev = {}) { const e = { target: this, preventDefault() {}, stopPropagation() {}, ...ev }; for (const f of this.listeners[t] ?? []) f(e); return e; }
  matches(sel) {
    return sel.split(',').some((part) => {
      const p = part.trim().replace(/\[[^\]]*\]/g, '');
      if (p.startsWith('.')) return p.slice(1).split('.').every((c) => this._cls.has(c));
      return p === this.tag;
    });
  }
  closest(sel) { for (let n = this; n; n = n.parentElement) if (n.matches(sel)) return n; return null; }
  querySelectorAll(sel) { const out = []; const walk = (n) => { for (const c of n.children) { if (c.matches(sel)) out.push(c); walk(c); } }; walk(this); return out; }
  querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
  getBoundingClientRect() { return { left: this.rectLeft ?? 0, top: this.rectTop ?? 0, right: 300, bottom: 200, width: 300, height: 200 }; }
  animate() { return { cancel() {} }; }
  getContext() { return new Proxy({}, { get: () => () => {} }); }
  setPointerCapture() {}
  releasePointerCapture() {}
  focus() {}
}
// Every element made, so a test can find "the status line of the failed row" by class.
export function makeDom({ width = 1440, height = 900 } = {}) {
  const all = [];
  const make = (tag) => { const e = new El(tag); all.push(e); return e; };
  const docListeners = {};
  const document = {
    head: make('head'), body: make('body'), createElement: make, fonts: null,
    addEventListener: (t, f) => (docListeners[t] ??= []).push(f),
  };
  const timers = [], intervals = [], rafs = [];
  const winListeners = {};
  const sent = [];
  const ctx = {
    window: { Roamie: {}, matchMedia: () => ({ matches: true }), devicePixelRatio: 2 },
    document, Math, Map, Set, Number, String, JSON, Array, Object, Promise, performance: { now: () => ctx.nowMs ?? 0 },
    innerWidth: width, innerHeight: height, nowMs: 0,
    setTimeout: (f, ms) => { timers.push({ f, ms }); return timers.length; }, clearTimeout: () => {},
    setInterval: (f, ms) => { intervals.push({ f, ms }); return intervals.length; }, clearInterval: () => {},
    requestAnimationFrame: (f) => { rafs.push(f); return rafs.length; },
    addEventListener: (t, f) => (winListeners[t] ??= []).push(f),
    getComputedStyle: () => ({}),
    localStorage: (() => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; })(),
  };
  ctx.window.Roamie.safe = { top: 25, right: 0, bottom: 70, left: 0 };
  return { ctx, all, timers, intervals, rafs, sent, docListeners, winListeners, byClass: (c) => all.filter((e) => e._cls.has(c)),
    flush() { while (timers.length) timers.shift().f(); for (let i = 0; i < 3; i++) rafs.splice(0).forEach((f) => f(0)); } };
}
