// The helpers he asked for on 27 December, put together in one place: the video editor, lesson notes, flashcards, goals worked on every day, quiet checks, where his time went,
// morning finds, the drop shelf, writing by voice and snippets. Each lives in its own file and is tested there; here is only who is asked first, which screen shows what, and Stop.
import path from 'node:path';
import { existsSync } from 'node:fs';
import { createCapCut } from './capcut.mjs';
import { createFlashcards } from './flashcards.mjs';
import { createDesk, secondLocal } from './localdesk.mjs';
import { tidy } from './phrases.mjs';
import { createBuilder, parseBuild } from './builder.mjs';
/** A build the quick template maker can't do well: several pages, real content, many parts, or a long brief. */
export const bigBuild = (t) => { const x = String(t ?? ''); return x.length > 140 || /\b(?:multi(?:ple|-)?|several|many|\d+|two|three|four|five|six|seven|eight|nine|ten)[ -]?pages?\b|\bpages\b|\b(?:real|full|complete|detailed|proper|professional|working)\b|\b(?:sections?|log ?in|sign ?up|database|backend|checkout|cart|search bar)\b.*\b(?:and|with)\b/i.test(x); };
const clipText = (t, n) => { const s = String(t ?? ''); return s.length > n ? s.slice(0, n) + '…' : s; };
import { createGoalMode, parseGoalMode } from './goalmode.mjs';
import { createLiveGuide, guideFallback } from './liveguide.mjs';
import { createKeepWorking } from './keepworking.mjs';
import { createLessonNotes } from './lessonnotes.mjs';
import { createMorningFinds } from './morningfinds.mjs';
import { createQuietCheck } from './quietcheck.mjs';
import { createShelf } from './dropshelf.mjs';
import { createTimeUse } from './timeuse.mjs';
import { createRoutines } from './routines.mjs';
import { createModelMaker } from './modelmaker.mjs';
import { createVideoEditor, parseVideo } from './videoeditor.mjs';
import { createCleaner, createRewriter, createSnippets, parseRewrite } from './voicewrite.mjs';

const FILM = /\.(?:mp4|mov|m4v|mkv|webm|avi)$/i, SONG = /\.(?:mp3|m4a|wav|aac|flac|aiff?|ogg)$/i;
/** Finds films and songs by name with Spotlight, the closest name and the newest first. run(cmd, args) → { ok, out } */
export function createFinder({ run, home, read }) {
  const PLACES = ['Movies', 'Desktop', 'Downloads', 'Documents', 'Music', 'Pictures', 'Roamies/Videos'].map((p) => path.join(home, p)), hidden = (p) => /\/(?:Library|node_modules|\.[^/]+)\//.test(p.slice(home.length));
  const age = async (l) => Promise.all(l.map(async (p) => ({ p, at: (await read.stat(p).catch(() => null))?.mtimeMs ?? 0 })));
  return async (words, kind) => {
    if (kind === 'newest') { const out = []; for (const dir of PLACES.slice(0, 3)) for (const f of await read.list(dir).catch(() => [])) if (FILM.test(f) && !f.startsWith('.')) out.push(path.join(dir, f)); const l = (await age(out)).sort((a, b) => b.at - a.at)[0]; return l && Date.now() - l.at < 2 * 36e5 ? [l.p] : []; } // only one he made just now: never a guess from last month
    const q = String(words).replace(/["*\\]/g, ' ').trim(); if (!q) return []; if (path.isAbsolute(q.replace(/^~/, home)) && existsSync(q.replace(/^~/, home))) return [q.replace(/^~/, home)]; const all = q.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [], few = all.filter((w) => !/^(?:the|my|from|of|in|on|and|videos?|clips?|films?|footage|photos?|pictures?|recording|folder|song|mp4|mov|mp3)$/.test(w)), want = few.length ? few : all, re = kind === 'song' ? SONG : null, r = await run('mdfind', ['-onlyin', home, want.map((w) => `kMDItemFSName == "*${w}*"cd`).join(' && ')], { timeout: 8000 });
    const l = r.out.split('\n').filter((p) => p && !hidden(p) && (re ? re.test(p) : FILM.test(p) || !path.extname(p))), rows = (await age(l.slice(0, 200))).map((x) => ({ ...x, v: (path.basename(x.p, path.extname(x.p)).toLowerCase() === q.toLowerCase() ? 2 : 0) + (PLACES.some((d) => x.p.startsWith(`${d}/`)) ? 1 : 0) - (FILM.test(x.p) || re ? 0 : 0.5) })).sort((a, b) => b.v - a.v || b.at - a.at); return rows.slice(0, 1).map((x) => x.p);
  };
}

export function createHelpers(d) {
  const store = (n) => d.file(n), changed = d.changed, log = d.log, base = { changed, log }, shelf = createShelf({ ...base, home: d.home, checkRead: d.checkRead, checkWrite: d.checkWrite, exists: existsSync, move: d.move, open: d.open, undo: d.undo });
  const picked = async () => { const l = shelf.files(); return l.length ? l : d.selection(); };
  const report = d.localTell ?? d.tell;
  const desk = createDesk({...d,tell:report,perform:t=>direct(t,true)??d.timer(t)});
  const builder = createBuilder({ ...d, tell:report, ...store('private-builder') });
  const goalMode = createGoalMode({ ...d, tell:report, ...store('goal-mode'), builder });
  const guide = createLiveGuide({...d,capture:d.guideCapture??d.capture,local:guideFallback(d.local,secondLocal,{log})});
  // Only direct words on this Mac may start local work or screen observation.
  function direct(text,routine=false) {
    const t=tidy(text);
    if (!routine) {
      const request=desk.said(t);
      if (request) return request;
    }
    if (/^open (?:my |the )?(?:last )?(?:3d )?(model|video)$/i.test(t)) {
      const isVideo=/video$/i.test(t);
      const file=isVideo?store('video-edits').load().edits?.find(x=>x.kind==='motion')?.file:store('models-made').load().file;
      if (!d.may()||!file||!existsSync(file)||d.checkRead(file).level!=='safe'||path.dirname(file)!==path.join(d.dir,isVideo?'Videos':'Models')||!file.endsWith(isVideo?'.mp4':'.usdz')) return Promise.resolve('No matching local file to open yet.');
      d.open(file);return Promise.resolve('Opening it on your Mac.');
    }
    if (/^(?:stop|cancel)$/i.test(t) && (goalMode.busy||builder.busy||models.busy||video.busy||desk.busy||desk.watching)) {
      stopLocal();return Promise.resolve('Stopped local work.');
    }
    const goal = parseGoalMode(text);
    if (goal) return goalMode.run(goal);
    const walk = guide.said(text);
    if (walk) return walk;
    const media=t.replace(/^(?:i (?:want|need)|give me)(?: to (?:make|create))? /i,'make ').replace(/^(?:a )?motion[ -]graphics? (?:video )?(?:of |about |for )?/i,'make a motion graphics video about ');
    const command=parseVideo(media);
    if (command?.do==='motion'||(command?.do==='stop'&&video.busy)) return d.may()?video.said(media):Promise.resolve('Actions are off.');
    if (/\b(?:3 ?d|three[- ]d|hologram)\b/i.test(media)||/^stop (?:the )?model$/i.test(media)||/^(?:(?:now|and|also|please|ok(?:ay)?|can you|could you)[, ]+)*(?:add|put|give it|include|make it|change it to|turn it|with)\b/i.test(media)) { // a change right after a model: models.said takes it only then
      const r=d.may()?models.said(media):Promise.resolve('Actions are off.');
      if(r)return r;
    }
    const build = parseBuild(text);
    // The quick page maker fills one small template in a few seconds. A site with several pages, real sections or a long brief
    // goes to a helper that writes it properly, and he hears why (30 Dec: "multiple pages" came back as one empty page in 2 s).
    if (build?.op === 'make' && bigBuild(text) && d.bigJob) {
      const line = d.bigJob(`Build this ${build.kind} as real files in ~/Roamies/Builder (a folder of its own), then open it: ${clipText(text, 1200)}`);
      if (line) return Promise.resolve(`That needs more than my quick one-page maker, so a Builder helper is writing it properly. It takes a few minutes, and I'll tell you when it's open. ${line}`);
    }
    return build ? builder.run(build) : null;
  }
  function stopLocal() {
    desk.stop();builder.stop();models.stop();video.stop();rewrite.cancel();if(guide.active)void guide.command('stop');
    if (goalMode.busy) void goalMode.run({op:'stop'});
  }
  const models = createModelMaker({...d,tell:report,modelFiles:store('models-made')});
  const video = createVideoEditor({ ...base, local:d.local, dir: path.join(d.dir, 'Videos'), ...store('video-edits'), key: d.key, find: createFinder({ run: d.run, home: d.home, read: d.read }), picked, checkRead: d.checkRead, checkWrite: d.checkWrite, open: d.open, show: d.show, sips: d.sips, watch: d.watch, tell: report, choose: d.choose, openApp: d.openApp, capcut: createCapCut({ home: d.home, log }) });
  const cards = createFlashcards({ ...base, ...store('flashcards'), write: d.writeQuiz, quiz: d.quiz, tell: d.tell, material: async (from) => { const [f] = from === 'this' ? shelf.files() : []; if (f) return d.material({ source: 'file', target: f }); if (/^this(?: page| article| screen)?$/i.test(from)) return d.material({ source: 'page' }); if (/^this (?:file|pdf|document)$/i.test(from)) { const [g] = await picked(); return g ? d.material({ source: 'file', target: g }) : { ok: false, say: 'Which file? Drop it on me, or select it in Finder.' }; } return { ok: true, text: `Topic: ${from}`, title: from }; } });
  const notes = createLessonNotes({ ...base, dir: path.join(d.dir, 'Lessons'), ...store('lessons'), hear: d.hear, ask: d.ask, tell: d.tell, open: d.open, cards: (t, title) => cards.make(t, title), ...(d.start ? { start: d.start } : {}) });
  const goals = createKeepWorking({ ...base, ...store('keep-working'), ...d.agent, ready: d.ready, tell: d.tell, who: d.who, show: d.show, lastJob: d.lastJob });
  const time = createTimeUse({ ...base, ...store('time-use'), on: () => d.config.timeUse !== false }), finds = createMorningFinds({ ...base, ...store('morning-finds'), search: d.search, refresh: d.refresh, open: d.openUrl });
  const snippets = createSnippets({ ...base, ...store('snippets'), type: d.paste, clipboard: d.clipboard, secret: d.secret }), rewrite = createRewriter({ changed, copy: d.copy, put: d.paste, clip: d.clip, ask: d.ask, front: d.front, isPrivate: d.isPrivate, log, remember: d.undoTyping });
  const clean = createCleaner({ ask: d.askFast ?? d.ask, names: () => [...snippets.names(), ...d.names()], front: d.front, on: () => d.config.cleanDictation !== false, log });
  const today = (t) => new Date(t).toDateString() === new Date().toDateString();
  const check = createQuietCheck({ ...base, ...store('quiet-check'), tell: d.tell, quiet: () => d.busy() || !!notes.on, checks: [
    { id: 'people', name: 'People who wait for you', sub: 'Three days or longer', look: async () => { if (new Date().getHours() < 16) return []; const w = await d.waiting(); return w.filter((x) => Date.now() - x.at > 3 * 864e5).slice(0, 1).map((x) => ({ id: x.name, text: `${x.name} has waited ${Math.floor((Date.now() - x.at) / 864e5)} days for your answer.` })); } },
    { id: 'parcels', name: 'Packages that come today', sub: 'From your mail', look: async () => (await d.packages()).filter((p) => p.step && p.step !== 'on its way' && !/delivered/i.test(p.step)).slice(0, 2).map((p) => ({ id: p.shop, text: `Your package from ${p.shop} is ${p.step}.` })) },
    { id: 'prices', name: 'Subscriptions that got more expensive', sub: 'From your receipts', look: async () => { const l = await d.rises(); if (l.length) await d.risesSaid(l.map((x) => x.id)); return l; } },
    { id: 'cards', name: 'Flashcards to review', sub: 'After 17:00', look: async () => { const n = cards.due(); return n >= 3 && new Date().getHours() >= 17 ? [{ id: 'due', text: `${n} flashcards are due. Say “review my flashcards”.` }] : []; } },
    { id: 'goals', name: 'Decisions a goal waits for', sub: 'Goals I work on every day', look: async () => goals.asking().map((g) => ({ id: g.id, text: `I still wait for your decision. ${g.text}` })) },
    { id: 'disk', name: 'A disk that is almost full', sub: 'Under 8 GB free', look: async () => { const gb = await d.diskFree(); return gb != null && gb < 8 ? [{ id: 'low', text: `Your disk has only ${gb.toFixed(0)} GB left.` }] : []; } },
  ] });
  const routine = createRoutines({ ...base, ...store('routines'), tasks: d.tasks ?? (async () => []), act: d.act ?? (() => {}), here: d.here ?? (() => false), busy: d.busy, tell: d.tell });
  const ALL = { video, notes, cards, picks: finds, check };
  return {
    direct, watchTick:desk.tick, video, notes, routine, flash: cards, goals, time, finds, snippets, check, shelf, builder, today,
    /** His words → a promise of a line, or null. */
    said(text, { phone = false } = {}) {
      const t = String(text ?? '').trim(), o = { phone }; if (!t || t.startsWith('(')) return null; const how = phone ? null : parseRewrite(t); if (how) return rewrite.run(how);
      return notes.said(t, o) ?? cards.said(t) ?? (d.may() ? video.said(t, o) ?? models.said(t, o) : null) ?? (phone ? null : shelf.said(t)) ?? goals.said(t) ?? time.said(t) ?? finds.said(t) ?? check.said(t) ?? routine.said(t) ?? d.limit?.said(t) ?? snippets.said(t, o);
    },
    /** The same from the model's own tool, in his meaning: nothing that types, moves files or changes a text of his. */
    asked: (t, o = {}) => (d.may() ? video.said(t, o) ?? models.said(t, o) : null) ?? notes.said(t, { phone: true }) ?? cards.said(t) ?? goals.said(t) ?? time.said(t) ?? finds.said(t) ?? null,
    /** What is cut off at the end of a word he dictates: a snippet by its name, else his words made clean. */
    dictate: async (text) => snippets.expand(text) ?? await clean(text),
    /** The video editor is for the Mac only (his wish, 27 December). */
    cards: (area, from = 'mac') => (area === 'studio' ? [...(from === 'phone' ? [] : [builder.card(), ...video.cards(), models.card()]), finds.card()] : area === 'brain' ? [notes.card(), cards.card()] : area === 'command' ? [...(from === 'phone' ? [] : [goalMode.card(), guide.card()]), goals.card(), time.card(), routine.card(), check.card()] : []),
    /** A button of those cards. → { line } or null when it is not one of them */
    async button(what, from = 'mac') { const [k, rest] = String(what).split(/:(.*)/s); if (['builder','goal','guide'].includes(k)) {
      if (from !== 'mac') return {line:'Use that on this Mac.'};
      return {line:await (k === 'guide' ? guide.command(rest) : k === 'goal' ? goalMode.run({op:rest}) : builder.run({op:rest}))};
    }
    if (k === 'routine') return { line: await routine.button(rest) }; if (k === 'time') { if (rest === 'wipe') await time.wipe(); else { d.config.timeUse = d.config.timeUse === false; d.saveConfig(); changed(); } return { line: null }; } if (k === 'keep') return { line: await goals.button(rest) }; if (k === 'video' && from === 'phone') return { line: 'The video editor is on your Mac only.' }; if (k === 'notes' && from === 'phone' && rest === 'start') return { line: 'Say that to me on your Mac: it listens with the Mac’s microphone.' }; if (!Object.hasOwn(ALL, k)) return null; return { line: await ALL[k].button(rest) ?? null }; },
    lights() { const l = [], v = video.busy;if(rewrite.busy)l.push({id:'rewrite',label:'Rewriting your selection'}); if(guide.active)l.push({id:'liveGuide',label:'Live Guide — '+guide.status()}); if (desk.watching||desk.busy) l.push({id:'localDesk',label:desk.watching?'Watch and act':'Local work'}); if (goalMode.busy) l.push({id:'goalMode',label:goalMode.activity()});
      if (builder.busy) l.push({id:'builder',label:'Building a preview'});
      if (notes.on) l.push({ id: 'notes', at: notes.on.at, soon: true, label: 'Taking notes' }); if (models.busy) l.push({ id: 'model3d', label:'Making a 3D model' }); if (v) l.push({ id: 'video', label: `${v.say} · ${Math.round(v.part * 100)}%` }); return l; },
    stopLocal,
    stop(id) { if(id==='rewrite')rewrite.cancel();else if(id==='liveGuide')void guide.command('stop'); else if(id==='localDesk')desk.stop(); else if (id === 'goalMode') void goalMode.run({op:'stop'}); else if (id === 'builder') builder.stop(); else if (id === 'notes') void notes.stop(); else if (id === 'video') video.stop(); else if (id === 'model3d') models.stop(); else return false; return true; },
    async tick() { void goalMode.tick(); await goals.tick().catch((e) => log('keep_working', { error: String(e?.message ?? e).slice(0, 100) })); await check.tick(); await routine.tick(); },
    look: (f) => time.look(f, { priv: !!f && d.isPrivate(f) }), dropped(l) { const line = shelf.drop(l), f = shelf.files(); if (f.length) void video.add(f).catch(() => {}); return line; }, context: (t) => shelf.context(t), /** For a Live model, which hears him itself. */ liveNote: () => shelf.context('this'),
    async brief() { const f = await finds.brief().catch(() => ''); return [cards.line(), goals.brief() && `Goals I work on every day: ${goals.brief()}`, f].filter(Boolean).join('. '); },
  };
}
