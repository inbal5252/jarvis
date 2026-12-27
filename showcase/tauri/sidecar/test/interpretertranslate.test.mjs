import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createInterpreter, interpreterLink, spokenIn, TranslateLive } from '../interpreter.mjs';

const wait = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const loud = (v = 2000, n = 240) => Buffer.from(new Int16Array(n).fill(v).buffer);
const out = (pcm) => ({ serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: pcm.toString('base64') } }] } } });
const heard = (text, languageCode) => ({ serverContent: { inputTranscription: { text, ...(languageCode ? { languageCode } : {}) } } });
const said = (text) => ({ serverContent: { outputTranscription: { text } } });

// A scripted WebSocket. refuse(model) → 'close' | 'error' | null: what the server does to that model's setup.
function mockWS(refuse = () => null) {
  const made = [];
  class WS {
    constructor(url, opts) { this.url = url; this.opts = opts; this.sent = []; this.readyState = 0; this.l = {}; made.push(this); queueMicrotask(() => { this.readyState = 1; this.emit('open', {}); }); }
    addEventListener(t, f) { (this.l[t] ??= []).push(f); }
    emit(t, ev) { for (const f of this.l[t] ?? []) f(ev); }
    server(o) { this.emit('message', { data: JSON.stringify(o) }); }
    send(d) {
      const m = JSON.parse(d); this.sent.push(m);
      if (!m.setup) return;
      this.setup = m.setup; this.model = m.setup.model.replace('models/', ''); this.target = m.setup.generationConfig.translationConfig?.targetLanguageCode;
      queueMicrotask(() => {
        const how = refuse(this.model);
        if (how === 'close') { this.readyState = 3; this.emit('close', { code: 1008, reason: 'model not found' }); } else if (how === 'error') this.server({ error: { message: 'unsupported', status: 'INVALID_ARGUMENT' } }); else this.server({ setupComplete: {} });
      });
    }
    close() { if (this.readyState === 3) return; this.readyState = 3; this.emit('close', { code: 1000, reason: '' }); }
    drop() { this.close(); }
    get sound() { return this.sent.filter((m) => m.realtimeInput?.audio).length; }
  }
  return { WS, made, live: () => made.filter((s) => s.readyState === 1) };
}
function rig({ refuse, engine = null, link = {} } = {}) {
  const ws = mockWS(refuse), logs = [], bad = new Map(); let kept = [], saved = engine;
  const it = createInterpreter({
    makeSession: (pair) => interpreterLink({ pair, getKey: async () => 'SECRET', model: 'gemini-4-live', voice: 'Charon', log: (k, d) => logs.push({ k, ...d }), recall: () => saved, remember: (v) => { saved = v; }, bad, WebSocketImpl: ws.WS, idleRow: 120, lapse: 300, floorGap: 100, tick: 20, stopWait: 20, ...link }),
    store: { read: () => kept, write: (l) => { kept = l; } }, summarize: async () => ({ summary: 's', followups: [] }), tail: 20, pollMs: 40,
  });
  return { it, ws, logs, get saved() { return saved; } };
}

test('two sessions, one per language, with none of the conversation settings', async () => {
  const r = rig(), { id } = await r.it.start('he', 'en');
  assert.deepEqual(r.ws.made.map((s) => s.target), ['he', 'en']);
  for (const s of r.ws.made) {
    assert.equal(s.setup.model, 'models/gemini-3.5-live-translate-preview'); assert.deepEqual(s.setup.generationConfig.inputAudioTranscription, { languageCodes: ['he-IL', 'en-US'] });
    assert.equal(s.setup.generationConfig.translationConfig.echoTargetLanguage, false);
    for (const k of ['systemInstruction', 'tools', 'realtimeInputConfig', 'sessionResumption']) assert.equal(s.setup[k], undefined, k);
    assert.ok(!s.url.includes('SECRET')); assert.equal(s.opts.headers['x-goog-api-key'], 'SECRET');
  }
  r.it.audio(id, loud(1, 1600));
  assert.deepEqual(r.ws.made.map((s) => s.sound), [1, 1], 'every piece goes to both');
  assert.equal(r.saved.model, 'gemini-3.5-live-translate-preview');
  await r.it.stop(id);
  assert.equal(r.ws.live().length, 0);
});

test('the preview model keeps the writing inside generationConfig', () => {
  const s = new TranslateLive({ model: 'gemini-3.5-live-translate-preview' }); s.target = 'zh';
  const { setup } = s.setupMessage();
  assert.deepEqual(setup.generationConfig.inputAudioTranscription, {});
  assert.equal(setup.generationConfig.translationConfig.targetLanguageCode, 'zh-Hans');
});

test('which language a piece of writing is in', () => {
  assert.equal(spokenIn('מה שלומך', undefined, ['he', 'en']), 'he');
  assert.equal(spokenIn(' 40', undefined, ['he', 'en']), null);
  assert.equal(spokenIn('hola', 'es-ES', ['en', 'es']), 'es');
  assert.equal(spokenIn('hola', undefined, ['en', 'es']), null);
});

test('both directions, continuous with no turnComplete: each sentence written once, sound at once and never shuffled', async () => {
  const r = rig(), { id } = await r.it.start('he', 'en'), [toHe, toEn] = r.ws.made;
  for (const s of [toHe, toEn]) s.server(heard('כמה זה עולה'));
  toEn.server(said('How much ')); toEn.server(out(loud(1000)));
  await wait();
  let p = await r.it.pull(id, { rev: -1, an: 0 });
  assert.deepEqual(p.live, { o: 'כמה זה עולה', t: 'How much' });
  assert.equal(Buffer.from(p.audio, 'base64').length, 480, 'sound is passed on while the sentence is still going');
  toHe.server(out(Buffer.alloc(480))); // silence from the side with nothing to say
  toEn.server(said('is it?'));
  for (const s of [toHe, toEn]) s.server(heard('Forty shekels'));
  toHe.server(said('ארבעים שקלים')); toHe.server(out(loud(3000))); toEn.server(out(loud(1000)));
  await wait(500);
  p = await r.it.pull(id, { rev: -1, an: p.an });
  assert.deepEqual(p.rows, [{ o: 'כמה זה עולה', t: 'How much is it?' }, { o: 'Forty shekels', t: 'ארבעים שקלים' }]);
  assert.deepEqual(p.live, { o: '', t: '' });
  const pcm = Buffer.from(p.audio, 'base64');
  assert.equal(pcm.length, 960, 'the silence was left out');
  assert.equal(pcm.readInt16LE(0), 1000, 'the first voice finishes first'); assert.equal(pcm.readInt16LE(480), 3000);
  await r.it.stop(id);
  assert.equal(r.it.record(id).rows.length, 2);
});

test('same alphabet and no language tag: still one row per sentence; stop keeps the open row', async () => {
  const r = rig(), { id } = await r.it.start('en', 'es'), [toEn, toEs] = r.ws.made;
  toEn.server(heard('where is the station')); toEs.server(heard('where is the station'));
  toEs.server(said('dónde está la estación'));
  toEn.server(heard(' station')); // late writing from the silent side
  await wait(600);
  assert.deepEqual((await r.it.pull(id)).rows, [{ o: 'where is the station', t: 'dónde está la estación' }]);
  toEs.server(heard('thank you very much')); toEs.server(said('muchas gracias'));
  await wait(10);
  await r.it.stop(id);
  assert.deepEqual(r.it.record(id).rows[1], { o: 'thank you very much', t: 'muchas gracias' });
});

for (const how of ['close', 'error']) {
  test(`newest model refuses setup (${how}): the other; both refuse: the conversational session`, async () => {
    const a = rig({ refuse: (m) => (m.startsWith('gemini-3.5') ? how : null) });
    let { id } = await a.it.start();
    assert.equal(a.saved.model, 'gemini-4-live-translate');
    assert.deepEqual(a.ws.live().map((s) => s.model), Array(2).fill('gemini-4-live-translate'));
    await a.it.stop(id);
    const b = rig({ refuse: (m) => (m.includes('translate') ? how : null) });
    ({ id } = await b.it.start());
    const [s] = b.ws.live();
    assert.equal(b.ws.live().length, 1); assert.equal(s.model, 'gemini-4-live');
    assert.equal(s.setup.realtimeInputConfig.automaticActivityDetection.silenceDurationMs, 350);
    assert.equal(s.setup.generationConfig.thinkingConfig, undefined);
    b.it.audio(id, loud(1, 1600)); assert.equal(s.sound, 1);
    s.server(heard('שלום')); s.server(said('Hello')); s.server(out(loud())); s.server({ serverContent: { turnComplete: true } });
    await wait();
    assert.deepEqual((await b.it.pull(id)).rows, [{ o: 'שלום', t: 'Hello' }]);
    assert.equal(b.saved, null, 'the slow backup is never remembered');
    await b.it.stop(id);
  });
}

test('the one that worked last time is tried first, for a day', async () => {
  const four = 'gemini-4-live-translate', old = 'gemini-3.5-live-translate-preview';
  for (const [engine, first] of [[{ model: four, at: Date.now(), order: 2 }, four], [{ model: four, at: Date.now() - 2 * 86_400_000, order: 2 }, old], [{ model: four, at: Date.now() }, old]]) { const a = rig({ engine }), { id } = await a.it.start(); assert.equal(a.ws.made[0].model, first); await a.it.stop(id); } // the last: kept from before the order changed
});

test('a model that drops the line right after setup is left for the next one', async () => {
  const r = rig(), { id } = await r.it.start();
  r.ws.made[0].drop(); await wait(700);
  assert.deepEqual(r.ws.live().map((s) => s.model), Array(2).fill('gemini-4-live-translate'));
  await r.it.stop(id);
});

test('one side dropping reconnects alone, keeps the sound meanwhile; stop closes both', async () => {
  const r = rig({ link: { early: 0 } }), { id } = await r.it.start(), [first, second] = r.ws.made;
  first.drop(); r.it.audio(id, loud(1, 1600));
  await wait(700);
  assert.equal(r.ws.made.length, 3); assert.equal(second.readyState, 1);
  const again = r.ws.made[2];
  assert.equal(again.target, first.target); assert.ok(again.sent[0].setup, 'setup goes before any sound');
  r.it.audio(id, loud(1, 1600));
  assert.equal(again.sound, 2); assert.equal(second.sound, 2);
  again.server({ goAway: { timeLeft: '50s' } }); again.server(heard('hi')); await wait(700);
  assert.equal(r.ws.live().length, 2);
  await r.it.stop(id);
  assert.equal(r.ws.live().length, 0);
});

test('without earphones his own voice is not translated back', async () => {
  const r = rig(), { id } = await r.it.start('he', 'en'), [toHe, toEn] = r.ws.made;
  toEn.server(heard('מה קורה')); toEn.server(said('What is up?')); toEn.server(out(loud(1000, 24000))); await wait();
  for (const word of ['What', ' is up']) { toHe.server(heard(word)); toHe.server(said('מה קורה?')); toHe.server(out(loud(1000))); await wait(); }
  toHe.server(heard('Nothing much, how are you')); toHe.server(said('לא הרבה, מה שלומך')); await wait(400);
  const p = await r.it.pull(id, { rev: -1, an: 0 });
  assert.deepEqual(p.rows.map((x) => x.t), ['What is up?', 'לא הרבה, מה שלומך'], 'the echo is not written or spoken, a real answer is');
  await r.it.stop(id);
});
test('a translation whose original was not written down says which language it was', async () => {
  const r = rig(), { id } = await r.it.start('he', 'en'); r.ws.made[1].server(said('I am happy with it')); await wait(400);
  assert.deepEqual((await r.it.pull(id, { rev: -1, an: 0 })).rows, [{ o: '', t: 'I am happy with it', from: 'he' }]); await r.it.stop(id);
});
