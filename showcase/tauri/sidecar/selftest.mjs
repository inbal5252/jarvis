// The self-test (30 Dec, Inbal: "find a way for someone else to run the tests for me all night"). Jarvis types each request into
// his own Chat, the way Inbal would, then checks what really happened: an app running, a file made, a tab closed, a log line,
// the seconds it took. A spoken promise is never a pass. After each check he tidies up (quits what he opened). The report goes
// to ~/Documents/Jarvis/Self-test <date>.txt. Nothing is sent, posted, bought or deleted; checks that need ears, the iPhone or
// his hands are not here.

export const SELFTEST_START = /^(?:(?:hey )?jarvis[, ]+)?(?:please )?(?:run|start|do) (?:the |a |your )?self[- ]?tests?(?: now)?(?: (?:at|from) (\d{1,2})(?::(\d{2}))? ?(am|pm)?)?(?: tonight)?[.!]?$/i;
export const SELFTEST_STOP = /^(?:(?:hey )?jarvis[, ]+)?(?:stop|cancel|end) (?:the )?self[- ]?tests?[.!]?$/i;

let SCALE = 1; // tests run the waits faster
const sleep = (ms, signal) => new Promise((r) => { const t = setTimeout(r, ms * SCALE); signal?.addEventListener('abort', () => { clearTimeout(t); r(); }, { once: true }); });

/** The checks. Each: id, title, ask (typed as he would), wait (most seconds), check(ctx) → true | string (why it failed), after(ctx). */
export function selfChecks() {
  return [
    { id: 'open-calc', title: 'Open Calculator', before: (c) => c.quit('Calculator'), ask: 'Open Calculator', wait: 8, check: async (c) => (await c.running('Calculator')) || 'Calculator is not running', after: (c) => c.quit('Calculator') },
    { id: 'open-chrome', title: 'Open Chrome (no Safari instead)', ask: 'Open Chrome', wait: 8, check: async (c) => ((await c.running('Google Chrome')) && !c.said(/no app called/i)) || 'Chrome did not open, or he said there is no app called Chrome' },
    { id: 'new-doc', title: 'A new document (TextEdit)', before: (c) => c.quit('TextEdit'), ask: 'Open a new document in TextEdit', wait: 12, check: async (c) => (await c.running('TextEdit')) || 'TextEdit is not running', after: (c) => c.quit('TextEdit') },
    { id: 'circle-ac', title: 'Circle the AC button', before: async (c) => { await c.openApp('Calculator'); await sleep(1500); }, ask: 'Circle the AC button in Calculator', wait: 20, check: (c) => c.logged('tool_done', /All Clear|“AC”|"AC"|“C”/) || 'no ring was drawn on All Clear', after: (c) => c.quit('Calculator') },
    { id: 'key-switch', title: 'Switch Gemini keys', ask: 'Switch to my second Gemini key', wait: 6, check: (c) => (c.config().geminiBackupSaved ? c.config().geminiKeyPref === 'backup' : c.said(/second Gemini key yet/i)) || 'the key did not switch', after: async (c) => { await c.send('Go back to my first Gemini key'); await sleep(3000); } },
    { id: 'extreme', title: 'Extreme focus closes YouTube', ask: 'Extreme focus for 3 minutes', wait: 5,
      check: async (c) => { await c.openUrl('https://www.youtube.com/'); for (let i = 0; i < 10; i++) { await sleep(1000); if (c.logged('extreme_focus', /"closed":"tab"/)) return true; } return 'the YouTube tab was not closed within 10 s'; },
      after: async (c) => { await c.send('Stop extreme focus'); await sleep(2000); } },
    { id: 'watch', title: 'Watch and act says it naturally', before: (c) => c.quit('Calculator'), ask: 'Watch and act, when I open Calculator, tell me to check totals', wait: 6,
      check: async (c) => { await c.openApp('Calculator'); for (let i = 0; i < 15; i++) { await sleep(1000); if (c.said(/time to check your totals/i)) return true; } return 'no "Time to check your totals" within 15 s'; },
      after: async (c) => { await c.send('Stop watch'); c.quit('Calculator'); } },
    { id: 'routine', title: 'One-word routine', before: (c) => c.quit('Calculator'), ask: 'One-word routine Selfcheck: open Calculator, then tell me to check totals', wait: 6,
      check: async (c) => { await c.send('Selfcheck'); for (let i = 0; i < 12; i++) { await sleep(1000); if (await c.running('Calculator')) return true; } return 'the routine did not open Calculator'; }, after: (c) => c.quit('Calculator') },
    { id: 'goal', title: 'Goal mode (even as "go mode")', ask: 'Go mode for 30 minutes: draft a short study note', wait: 10, check: (c) => c.logged(/^goal/, /start|running|"on"/i) || c.said(/goal mode (?:is )?(?:on|started|running)|(?:started|working on) (?:the |your )?goal|work on this mac for up to|already working on/i) || 'goal mode did not start', after: async (c) => { await c.send('Stop goal mode'); await sleep(2000); } },
    { id: 'long', title: 'A long answer opens as a page', ask: 'Second opinion on studying at night', wait: 120, check: async (c) => (await c.newFile('Documents/Jarvis')) || 'no page appeared in Documents/Jarvis', after: (c) => c.quit('TextEdit') },
    { id: 'model', title: 'A 3D model, then a change to it', ask: 'Make a 3D model of Saturn', wait: 90,
      check: async (c) => { if (!(await c.newFile('Roamies/Models', /\.usdz$/i))) return 'no Saturn model file'; c.mark(); await c.send('Add a rocket ship flying to it'); for (let i = 0; i < 90; i++) { await sleep(1000); if (await c.newFile('Roamies/Models', /\.usdz$/i)) return true; } return 'the changed model was not made within 90 s'; } },
    { id: 'motion', title: 'A 6-second motion video', ask: 'Make a 6 second motion graphics video saying Look then Listen', wait: 150, check: async (c) => (await c.newFile('Roamies/Videos', /\.(?:mp4|mov|m4v)$/i)) || 'no finished video file', after: (c) => c.quit('QuickTime Player') },
    { id: 'big-build', title: 'A big website goes to the Builder', ask: 'Build a website for a local stargazing club with multiple pages and real content', wait: 15, check: (c) => c.logged('big_job', /"step":"start"/) || 'no Builder helper started', after: async (c) => { await c.send('Stop the job'); await sleep(2000); } },
    { id: 'docs-rename', title: 'Rename a Google Doc', before: async (c) => { await c.openUrl('https://docs.google.com/document/create'); await sleep(9000); }, ask: 'Name this document Jarvis self-test delete me', wait: 25,
      check: async (c) => /jarvis self-test delete me/i.test(String((await c.front())?.title ?? '')) || `the title reads "${String((await c.front())?.title ?? '').slice(0, 60)}"` },
  ];
}

/** d: send(text), running(app), quit(app), openApp(app), openUrl(url), front(), files(dir) → [{name, mtimeMs}], config(), writeReport(text) → path, tell(line), log(k, v), awake(on), now(). */
export function createSelfTest(d) {
  SCALE = d.scale ?? 1;
  let ctl = null, events = [], timer = null, marked = 0;
  const observe = (kind, data) => { if (ctl) { events.push({ at: d.now(), kind, data }); if (events.length > 5000) events.shift(); } };
  async function runAll(why = '') {
    if (ctl) return; ctl = new AbortController(); const signal = ctl.signal, rows = [], t0 = d.now(); d.awake(true); d.log('selftest', { start: true, why });
    const checks = selfChecks();
    try {
      for (const x of checks) {
        if (signal.aborted) break;
        let since = d.now(), ok = false, why = '';
        const seen = (k) => events.filter((e) => e.at >= since && (k instanceof RegExp ? k.test(e.kind) : e.kind === k));
        const ctx = {
          ...d, said: (re) => seen(/^(?:live_line_text|say_text|reply_text)$/).some((e) => re.test(String(e.data?.text ?? ''))) || seen('turn_end').some((e) => re.test(String(e.data?.said ?? ''))),
          logged: (k, re) => seen(k).some((e) => !re || re.test(JSON.stringify(e.data ?? {}))),
          mark: () => { marked = d.now(); }, newFile: async (dir, ext) => (await d.files(dir)).some((f) => f.mtimeMs >= Math.max(since, marked) && (!ext || ext.test(f.name)) && (f.size == null || f.size > 2048) && d.now() - f.mtimeMs > 1500), // finished: big enough and not still being written (30 Dec: a half-written video passed in 1.5 s)
        };
        marked = 0;
        try {
          await x.before?.(ctx); since = d.now(); await d.send(x.ask);
          const until = d.now() + x.wait * 1000; let r;
          for (;;) { await sleep(d.pollMs ?? 1500, signal); r = await x.check(ctx); if (r === true || d.now() > until || signal.aborted) break; }
          ok = r === true; why = ok ? '' : String(r || 'failed');
        } catch (e) { why = `error: ${String(e?.message ?? e).slice(0, 160)}`; }
        const turns = seen('live_turn').map((e) => e.data?.firstMs).filter((n) => Number.isFinite(n));
        rows.push({ id: x.id, title: x.title, ok, why, secs: Math.round((d.now() - since) / 100) / 10, firstMs: turns.length ? Math.round(turns.reduce((a, b) => a + b, 0) / turns.length) : null, repeats: seen('live_line').filter((e) => e.data?.skipped === 'repeat').length, gaps: seen('playback').filter((e) => e.data?.event === 'underrun').length });
        d.log('selftest', { id: x.id, ok, why: why.slice(0, 120) });
        try { await x.after?.(ctx); } catch { /* tidy up only */ }
        await sleep(d.pauseMs ?? 4000, signal);
      }
    } finally {
      const pass = rows.filter((r) => r.ok).length;
      const text = [`Jarvis self-test, ${new Date(t0).toLocaleString('en-GB')}${why ? ` (${why})` : ''}`, `${pass} of ${rows.length} passed${signal.aborted ? ' (stopped early)' : ''}. ${Math.round((d.now() - t0) / 60000)} minutes.`, '',
        ...rows.map((r) => `${r.ok ? 'PASS' : 'FAIL'}  ${r.title}  (${r.secs} s${r.firstMs != null ? `, first words ${r.firstMs} ms` : ''}${r.repeats ? `, ${r.repeats} repeated line${r.repeats === 1 ? '' : 's'} held back` : ''}${r.gaps ? `, ${r.gaps} sound gap${r.gaps === 1 ? '' : 's'}` : ''})${r.ok ? '' : `\n      ${r.why}`}`),
        '', 'Not checked here (needs you): sound by ear, calls and the iPhone, the camera preview by hand, hand mode, claps, teach-by-showing with your own mouse.'].join('\n');
      let file = null; try { file = await d.writeReport(text); } catch { /* the log still has each line */ }
      d.log('selftest', { done: true, pass, of: rows.length }); d.awake(false); ctl = null; events = [];
      d.tell(`The self-test is done: ${pass} of ${rows.length} passed.${file ? ' The report is in Documents, Jarvis.' : ''}`);
    }
  }
  return {
    observe,
    running: () => !!ctl || !!timer,
    /** "run the self-test" now, or at a time tonight → the line for him. */
    start(hour, minute = 0, ampm) {
      if (ctl || timer) return 'The self-test is already set up. Say “stop the self-test” to cancel it.';
      if (hour == null) { void runAll(); return `Starting the self-test now: ${selfChecks().length} checks, about 25 minutes. Leave the Mac plugged in, with Chrome signed in. I’ll put the report in Documents, Jarvis.`; }
      let h = Number(hour) % 12 + (/pm/i.test(ampm ?? '') ? 12 : 0); if (!ampm && Number(hour) > 12) h = Number(hour);
      const at = new Date(d.now()); at.setHours(h, Number(minute) || 0, 0, 0); if (at.getTime() <= d.now()) at.setDate(at.getDate() + 1);
      d.awake(true); timer = setTimeout(() => { timer = null; void runAll(); }, at.getTime() - d.now());
      return `The self-test will start at ${at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}. I’ll keep the Mac awake until then. Leave it plugged in, with Chrome signed in, and the report will be in Documents, Jarvis in the morning.`;
    },
    /** Now, from the night loop (why goes in the report's first line). */
    runNow(why) { return runAll(why); },
    stop() { if (timer) { clearTimeout(timer); timer = null; d.awake(false); return 'The self-test is cancelled.'; } if (ctl) { ctl.abort(); return 'Stopping the self-test after this check.'; } return 'No self-test is running.'; },
  };
}
