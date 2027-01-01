// The same geometry as Add 3D, exported as a static USDZ on the Mac.
// Only an explicit model request starts work. No camera or screenshot is accessed.
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createArLens, readItem } from './arlens.mjs';
import { modelSubject, instantModel } from './armodels.mjs';
import { createItems } from './aritems.mjs';

const COLORS = { red: '#d9372b', orange: '#ff8a2a', yellow: '#f5c932', green: '#3a9d55', blue: '#2f74d8', purple: '#7b4fc4', pink: '#ef7fb0', white: '#edf3fa', black: '#1b1f27', gray: '#8a929c', grey: '#8a929c', gold: '#d4a83a', silver: '#c2c9d2', brown: '#8a5a38' };
/** The box around the parts. An orbiting part sweeps a circle around the middle. */
function bounds(parts) {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const p of parts) {
    const r = p.orbit ? Math.hypot(p.at[0], p.at[2]) + Math.max(p.size[0], p.size[2]) / 2 : 0, far = p.turn.some(Boolean) ? Math.max(...p.size) / 2 : 0;
    for (let i = 0; i < 3; i++) { const h = far || p.size[i] / 2; lo[i] = Math.min(lo[i], r && i !== 1 ? -r : p.at[i] - h); hi[i] = Math.max(hi[i], r && i !== 1 ? r : p.at[i] + h); }
  }
  return { lo, hi, big: Math.max(...hi.map((v, i) => v - lo[i])) };
}
/** The new thing, smaller, to the right of what is already there, at half its height. Nothing of the old parts changes. */
function beside(base, add) {
  const a = bounds(base.parts), b = bounds(add.parts), k = a.big * 0.45 / (b.big || 1);
  const move = [a.hi[0] + a.big * 0.08 - b.lo[0] * k, (a.lo[1] + a.hi[1]) / 2 - (b.lo[1] + b.hi[1]) / 2 * k, 0];
  const parts = [...base.parts, ...add.parts.map(p => ({ ...p, orbit: 0, at: p.at.map((v, i) => v * k + move[i]), size: p.size.map(v => v * k) }))];
  return { ...base, parts, cm: base.cm * bounds(parts).big / (a.big || 1), preset: undefined };
}
export function createModelMaker(d) {
  const lens = createArLens({ key: d.key, fetchImpl: d.fetchImpl, log: d.log });
  let job = null, lastSubject = null, lastThing = null, lastAt = 0;
  function stop() {
    if (!job) return false;
    job.abort();
    return true;
  }
  async function shape(subject, signal) {
    const ready = instantModel(subject);
    if (ready) return {thing:ready};
    return d.local ? {thing:readItem({
      ...await d.local('sculpture','Create a simple stylized 3D object from primitive solids. Unit height, center on origin, Y up. Subject: '+subject,signal),name:subject,real_size:false
    }),say:'I could not shape that. Try a simpler description.'} : await lens.run({ do: 'item', q: subject }, null, signal);
  }
  /** 1 Jan: a follow-up keeps the last model's parts and puts each new thing next to them ("Saturn, a rocket ship" became a blob). */
  async function extend(things, signal) {
    let thing = lastThing; const added = [], failed = [];
    for (const what of things) {
      let next = null;
      if (!/^(?:(?:some|more|extra|a lot of) )*(?:details?|detail to it)$/i.test(what)) {
        try { next = (await shape(what, AbortSignal.any([signal, AbortSignal.timeout(45_000)]))).thing; }
        catch { signal.throwIfAborted(); }
      }
      signal.throwIfAborted();
      if (next) { thing = beside(thing, next); added.push(what.replace(/^(?:an? |the |some )/i, '')); } else failed.push(what);
    }
    return {thing, added, failed};
  }
  async function make(subject, signal, change) {
    let result, note = '';
    if (change?.color) result = {thing:{...lastThing, parts:lastThing.parts.map(p => ({...p, color:change.color}))}};
    else if (change?.things) {
      const r = await extend(change.things, signal);
      if (!r.added.length) return d.tell({title:'I couldn’t change that model', body:`I could not make ${r.failed.join(' or ')}, so the ${lastSubject} model is as it was.`});
      subject = `${lastSubject} with ${r.added.join(' and ')}`;
      result = {thing:{...r.thing, name:subject.slice(0, 60)}};
      if (r.failed.length) note = ` I could not make ${r.failed.join(' or ')}.`;
    } else result = await shape(subject, signal);
    signal.throwIfAborted();
    if (!result.thing) return d.tell({title:'3D model', body: result.say});
    const name = result.thing.name.replace(/[^\p{L}\p{N} -]/gu,'').trim() || 'Model';
    const dir = path.join(d.dir, 'Models'), file = path.join(dir, name+' '+randomUUID().slice(0,8)+'.usdz');
    if (d.checkWrite(file).level !== 'safe') throw new Error('Protected folder');
    const data = createItems(null).usdz(result.thing);
    await fs.mkdir(dir, {recursive:true});
    signal.throwIfAborted();
    await fs.writeFile(file, data, {flag:'wx'});
    if ((await fs.stat(file)).size !== data.length) throw new Error('The model file was not saved');
    signal.throwIfAborted();
    await d.modelFiles?.save({file});
    signal.throwIfAborted();
    d.open(file);
    lastSubject = subject; lastThing = result.thing; lastAt = Date.now();
    d.tell({title:'Your 3D model is ready', body:name+' is in Roamies → Models.'+note});
  }
  return {
    get busy() { return !!job; }, stop,
    said(text, {phone = false} = {}) {
      if (phone) return null;
      if (/^(?:stop|cancel) (?:the |my )?(?:(?:3 ?d )?model|modeling|modelling)[.!]?$/i.test(text))
        return Promise.resolve(stop() ? 'I stopped making the model.' : 'No model is running.');
      // A change right after a model ("add details and a rocket ship flying to it"): the parts are kept and added to (30 Dec:
      // it went to a general helper and was stuck for 90 s). Only within ten minutes of the last model.
      const more = lastThing && Date.now() - lastAt < 10 * 60_000 ? /^(?:(?:now|and|also|please|ok(?:ay)?|can you|could you)[, ]+)*(add|put|give it|include|make it|change it to|turn it into|turn it|with)\b(.{2,200})$/i.exec(String(text).trim().replace(/[.!?]+$/, '')) : null;
      // 1 Jan: words about builds, lists and diaries are not about the model.
      if (more && !job && !/\b(?:images?|pictures?|photos?|pages?|sections?|slides?|website|presentation|list|calendar|reminders?|note|e-?mail|document)\b/i.test(more[2])) {
        const verb = more[1].toLowerCase(), rest = more[2].trim();
        const color = /^(?:make it|turn it)$/.test(verb) ? COLORS[rest.toLowerCase()] : null;
        const other = /^(?:change it to|turn it into)$/.test(verb) || (verb === 'make it' && /^an? /i.test(rest));
        if (!color && !other && /^(?:make it|turn it)$/.test(verb)) return Promise.resolve(`I can add things to the ${lastSubject} model or change its colour. For anything else, describe the whole model again.`);
        const things = rest.replace(/^(?:to it|it)\b/i, '').split(/\s*(?:,|\band\b|\bwith\b)\s*/i)
          .map(x => x.replace(/\b(?:(?:flying|going|heading|orbiting|standing|sitting|floating)(?: (?:to|toward|towards|around|near|next to|beside|on))? it|(?:to|next to|beside|near|around|on|in|into) it)\b/gi, '').trim()).filter(Boolean).slice(0, 4);
        const subject = other ? rest.replace(/^(?:an? |the )/i, '') : lastSubject, change = color ? {color} : other ? null : {things};
        if (!color && !other && !things.length) return Promise.resolve('Tell me what to add to the model.');
        const controller = job = new AbortController(); d.changed?.();
        void make(subject, controller.signal, change).catch(() => { if (!controller.signal.aborted) d.tell({ title: 'I couldn’t change that model', body: 'Try describing the whole model again, for example “make a 3D model of a rocket”.' }); }).finally(() => { job = null; d.changed?.(); });
        return Promise.resolve(other ? 'I’m making that model instead.' : `I’m changing the ${lastSubject} model. I’ll open it when it’s ready.`);
      }
      if (!/\b(?:3 ?d|three[- ]d|hologram)\b/i.test(text)) return null;
      const subject = modelSubject(text);
      if (!subject) return null;
      if (/^(?:model(?: of)?|it|this|that|what (?:you|I) see)(?: here)?$/i.test(subject)) return Promise.resolve('Open the iPhone camera and ask there, or tell me what you want me to model.');
      if (job) return Promise.resolve('I’m still making a model. Say “stop the model” to cancel.');
      const controller = job = new AbortController();
      d.changed?.();
      void make(subject,controller.signal).catch(e => {
        if (!controller.signal.aborted) d.tell({title:'I couldn’t make that model',body:e.status===409 || e.status===429 ? e.message : 'Try a simpler description or a built-in model like the rocket.'});
      }).finally(()=>{ job=null; d.changed?.(); });
      return Promise.resolve('I’m making the 3D model. I’ll open it when it’s ready.');
    },
    card: () => ({ title:'3D models', zone:'main', aside:'USDZ',
      note:'Create a model for your Mac or iPhone. Try a built-in rocket, robot or solar system, or describe something new.',
      starts:[{text:'Rocket',fill:'Make a 3D model of a rocket'}, {text:'Custom model',fill:'Make a 3D model of '}] }),
  };
}
