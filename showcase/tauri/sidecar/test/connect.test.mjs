// The Connect screen, the newer tabs, and shortcuts that stay connected when they are made again.
import assert from 'node:assert/strict'; import test from 'node:test'; import fs from 'node:fs/promises'; import os from 'node:os'; import path from 'node:path';
import { bad, createCheckup, off, ok, paneUrl, parseCheckup } from '../checkup.mjs'; import { isWork, MORE, moreCards, offered } from '../moretabs.mjs'; import { createHealthLink } from '../healthlink.mjs'; import { AREAS, parseDashboard } from '../dashboard.mjs';
const zz = (ms) => new Promise((r) => setTimeout(r, ms));
test('Connect Check again runs the connection check instead of the quiet-check helper', async () => {
  const source = await fs.readFile(new URL('../sidekick.mjs', import.meta.url), 'utf8');
  const start = source.indexOf('async function moreRun('), end = source.indexOf('\nconst sh =', start);
  assert.ok(start >= 0 && end > start);
  let checks = 0, delegated = 0;
  const run = new Function('MORE', 'offered', 'moreCards', 'moreData', 'helpers', 'checkup', `${source.slice(start, end)}\nreturn moreRun;`)(
    MORE, offered, moreCards, () => ({}), { button: async () => { delegated++; return { line: null }; } }, { run: async () => { checks++; } });
  await run('connect', 'check');
  assert.equal(checks, 1); assert.equal(delegated, 0);
  await run('people', 'check');
  assert.equal(checks, 1, 'an action not offered on that screen remains blocked');
});
test('made again, the health shortcut on his iPhone keeps working; only turning it off ends it', async () => {
  const cfg = {}, sec = {}, seen = [], dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cn-')), secrets = { get: async (k) => sec[k] ?? null, set: async (k, v) => { sec[k] = v; } }, w = fs.writeFile; fs.writeFile = async (f, d, o) => { if (/\.shortcut$/.test(String(f))) seen.push(/Bearer ([\w-]+)/.exec(String(d))[1]); return w(f, d, o); };
  try { const h = createHealthLink({ dir, secrets, getConfig: () => cfg, setConfig: (p) => Object.assign(cfg, p), readJson: () => null, writeJson: async () => {}, address: () => 'https://m.ts.net/', run: async () => ({ ok: true }) });
    cfg.healthMadeAt = 1; assert.equal(h.view().old, true, 'one made before it could send the past is offered again'); await h.make({ open: false }); await h.make({ open: false }); assert.equal(h.view().old, false); assert.equal(seen[0], seen[1]); assert.ok(h.allowed(`Bearer ${seen[0]}`)); assert.ok(!h.allowed(`Bearer ${'x'.repeat(32)}`));
    await h.forget(); assert.ok(!h.allowed(`Bearer ${seen[0]}`)); await h.make({ open: false }); assert.notEqual(seen[2], seen[0]); } finally { fs.writeFile = w; await fs.rm(dir, { recursive: true, force: true }); }
});
test('the check: every line is really tried, a broken or slow one stops nothing, what it says is kept', async () => {
  const alive = setInterval(() => {}, 20); let kept = null, runs = 0; const logs = [], c = createCheckup({ limit: 40, load: () => kept ?? {}, save: async (v) => { kept = v; }, log: (_k, d) => logs.push(d), checks: () => [{ id: 'a', group: 'A', name: 'One', run: async () => { runs++; return ok(); } }, { id: 'b', group: 'A', name: 'Two', run: async () => { throw new Error('boom'); } }, { id: 'c', group: 'B', name: 'Three', run: () => new Promise(() => {}) }, { id: 'd', group: 'B', name: 'Four', run: async () => off('Not set up.') }] });
  assert.match(c.say(), /not checked yet/); const p = c.run(); assert.equal(c.view().running, true); c.run(); await p; assert.equal(runs, 1); const v = c.view(); assert.deepEqual(v.rows.map((x) => x.state), ['ok', 'bad', 'bad', 'off']); assert.deepEqual([v.ok, v.bad, v.off, v.running], [1, 2, 1, false]); assert.match(c.say(), /1 of 4 work\. 2 need you: Two, Three\. 1 is not set up/); assert.equal(logs.length, 5); assert.deepEqual(logs[4], { ok: 1, bad: 2, off: 1, quiet: false }); assert.equal(kept.rows.length, 4);
  { let k = null, n = 0, b = '1', q = null; const a = createCheckup({ build: () => b, load: () => k ?? {}, save: async (v) => { k = v; }, checks: (o) => { q = o.quiet; return [{ id: 'a', group: 'A', name: 'One', run: async () => { n++; return ok(); } }]; } }); assert.equal(await a.afterUpdate(), true); assert.equal(q, true); assert.equal(await a.afterUpdate(), false); assert.equal(n, 1); b = '2'; assert.equal(await a.afterUpdate(), true); assert.equal(n, 2); b = null; assert.equal(await a.afterUpdate(), false); }
  for (const s of ['check all my connections', 'check every connection', 'is everything connected?', 'test all features', 'run a connection check']) assert.ok(parseCheckup(s), s); for (const s of ['check my mail', 'is everything okay with Dana', 'check the weather']) assert.ok(!parseCheckup(s), s);
  assert.match(paneUrl('disk'), /^x-apple\.systempreferences:.*AllFiles$/); assert.equal(paneUrl('x'), null); assert.equal(paneUrl('constructor'), null); clearInterval(alive);
});
test('the newer tabs: drawn from what is known, also from nothing, and only their own buttons do anything', () => {
  for (const a of MORE) { assert.ok(AREAS.includes(a)); for (const d of [{}, { business: { tasks: [], ideas: [], money: [], target: null, next: null } }]) { const c = moreCards(a, d); assert.ok(c.length >= 1, a); for (const x of c) assert.ok(x.title && !/undefined|null|NaN/.test(JSON.stringify([x.title, x.note ?? '', x.big ?? '', x.lines ?? []])), `${a}: ${JSON.stringify(x)}`); } }
  const c = moreCards('connect', { checkup: { at: Date.now(), ok: 1, bad: 1, off: 1, rows: [{ id: 'hey', group: 'Phone', name: 'Hey Jarvis', ...bad('Old copy.', 'Add it again.', { label: 'Make it again', act: 'hey' }) }, { id: 'x', group: 'Phone', name: 'X', ...ok() }, { id: 'y', group: 'Apps', name: 'Y', ...off('No.') }] } });
  assert.deepEqual(c.map((x) => x.title), ['Connections', 'Needs you', 'Not set up', 'Working']); assert.equal(c[0].big, '1 of 3 work'); assert.ok(offered(c).has('go:hey')); assert.ok(offered(c).has('check')); assert.ok(!offered(c).has('go:x')); assert.ok(!offered(moreCards('calls', { calls: {} })).has('calltest'));
  const k = offered(moreCards('calls', { calls: { daily: { time: '08:00', weekdays: false } } })); for (const x of ['calltime', 'calloff', 'callweek', 'callneed', 'calllife']) assert.ok(k.has(x), x); assert.ok(offered(moreCards('people', {})).has('viawhatsapp'));
  // "Done lately" is for jobs: a greeting or half a misheard sentence is none, and nothing on a screen tells him to say something.
  assert.equal(isWork({ text: 'Hey Jarvis', status: 'done', steps: 0 }), false); assert.equal(isWork({ text: 'telefono non c\'è ma', status: 'failed', steps: 0 }), false); assert.equal(isWork({ text: 'Close every app that is not in my Dock', status: 'done', steps: 3 }), true);
  for (const a of MORE) assert.doesNotMatch(JSON.stringify(moreCards(a, {})), /\bSay [“"]/, a);
  assert.equal(parseDashboard('show my business screen')?.area, undefined); assert.equal(parseDashboard('open the connections page')?.area, 'connect'); assert.equal(parseDashboard('open my goals')?.area, 'goals');
});
