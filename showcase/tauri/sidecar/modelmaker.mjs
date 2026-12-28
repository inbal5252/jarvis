// The same geometry as Add 3D, exported as a static USDZ on the Mac.
// Only an explicit model request starts work. No camera or screenshot is accessed.
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createArLens, readItem } from './arlens.mjs';
import { modelSubject, instantModel } from './armodels.mjs';
import { createItems } from './aritems.mjs';

export function createModelMaker(d) {
  const lens = createArLens({ key: d.key, fetchImpl: d.fetchImpl, log: d.log });
  let job = null;
  function stop() {
    if (!job) return false;
    job.abort();
    return true;
  }
  async function make(subject, signal) {
    const result = d.local ? {thing:instantModel(subject) || readItem({
      ...await d.local('sculpture','Create a simple stylized 3D object from primitive solids. Unit height, center on origin, Y up. Subject: '+subject,signal),name:subject,real_size:false
    }),say:'I could not shape that. Try a simpler description.'} : await lens.run({ do: 'item', q: subject }, null, signal);
    signal.throwIfAborted();
    if (!result.thing) return d.tell({title:'3D model', body: result.say});
    const name = result.thing.name.replace(/[^\p{L}\p{N} -]/gu,'').trim() || 'Model';
    const dir = path.join(d.dir, 'Models'), file = path.join(dir, name+' '+randomUUID().slice(0,8)+'.usdz');
    if (d.checkWrite(file).level !== 'safe') throw new Error('Protected folder');
    const data = createItems(null).usdz(result.thing);
    await fs.mkdir(dir, {recursive:true});
    signal.throwIfAborted();
    await fs.writeFile(file, data, {flag:'wx'});
    signal.throwIfAborted();
    await d.modelFiles?.save({file});
    signal.throwIfAborted();
    d.open(file);
    d.tell({title:'Your 3D model is ready', body:name+' is in Roamies → Models.'});
  }
  return {
    get busy() { return !!job; }, stop,
    said(text, {phone = false} = {}) {
      if (phone) return null;
      if (/^(?:stop|cancel) (?:the |my )?(?:(?:3 ?d )?model|modeling|modelling)[.!]?$/i.test(text))
        return Promise.resolve(stop() ? 'I stopped making the model.' : 'No model is running.');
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
