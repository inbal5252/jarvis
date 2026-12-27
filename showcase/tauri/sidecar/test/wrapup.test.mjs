// Feature 1, evening wrap-up: the phrase, the time setting, the due rule, the text from read-only facts (honest about a calendar that is not connected),
// never a reminder, delivered through the proactive notification path. Everything faked.
import assert from 'node:assert/strict';
import fs from 'node:fs';
process.env.TZ = 'Europe/Berlin';
const { isWrapUpRequest, isWrapUpOnly, WRAP_NOW, parseWrapTime, wrapTimeText, wrapUpDue, buildWrapUp, DEFAULT_WRAP_TIME } = await import('../wrapup.mjs');
const at = (d, h, mi = 0) => new Date(2026, 11, d, h, mi).getTime();

for (const t of ['wrap up my day', 'Wrap up the day', 'Jarvis, wrap up my day please', 'give me my evening wrap-up', 'evening wrap up', 'end of day summary', 'give me an end-of-day recap', 'how did my day go', 'recap my day', 'wrap up my day.'])
  assert.equal(isWrapUpRequest(t), true, t);
for (const t of ['wrap up the report', 'wrap up', 'write a wrap-up email to Dana', 'remind me to wrap up my day at nine', 'every evening wrap up my day', 'what is a wrap up', 'how did my day go? I want to write a blog about it for Sam', '', 'hello'])
  assert.equal(isWrapUpRequest(t), false, t);
assert.equal(isWrapUpOnly('Wrap up my day'), true);
assert.equal(isWrapUpOnly('evening wrap-up'), true);
assert.equal(isWrapUpOnly('wrap up the report'), false);
assert.match(WRAP_NOW, /not a reminder|not saved|Nothing was saved/i);

assert.equal(DEFAULT_WRAP_TIME, '21:00');
assert.equal(parseWrapTime('21:30'), 21 * 60 + 30);
assert.equal(parseWrapTime('00:05'), 5);
assert.equal(parseWrapTime('24:00'), null);
assert.equal(parseWrapTime('9pm'), null);
assert.equal(wrapTimeText('bad'), '21:00');
assert.equal(wrapTimeText('7:05'), '07:05');

// due: on by default, once a day, from the time to three hours later, never early
assert.equal(wrapUpDue({ now: at(17, 20, 59) }), false);
assert.equal(wrapUpDue({ now: at(17, 21, 0) }), true, 'on by default at 21:00');
assert.equal(wrapUpDue({ now: at(17, 23, 30) }), true, 'a late start catches up');
assert.equal(wrapUpDue({ now: at(17, 23, 59), time: '21:00' }), true, 'still due late in the same evening, so a focus block that ends then does not lose it');
assert.equal(wrapUpDue({ now: at(18, 0, 30), time: '21:00' }), false, 'but not the next day');
assert.equal(wrapUpDue({ now: at(17, 21, 5), lastDay: '2026-12-17' }), false, 'once a day');
assert.equal(wrapUpDue({ now: at(17, 21, 5), lastDay: '2026-12-16' }), true);
assert.equal(wrapUpDue({ now: at(17, 21, 5), on: false }), false, 'off');
assert.equal(wrapUpDue({ now: at(17, 19, 0), time: '18:30' }), true, 'a custom time');

// ---- the text
const NOW = at(17, 21, 0);
const wrote = (name) => [{ type: 'step', data: { name: 'write_file', args: { path: name } } }, { type: 'result', data: { tool: 'write_file', result: 'Created' } }];
const task = (id, instruction, status, h = 10, extra = {}) => ({ id, instruction, status, startedAt: at(17, h), source: 'chat', events: wrote(`${id}.txt`), ...(status === 'failed' ? { events: [] } : {}), ...extra });
const full = buildWrapUp({
  now: NOW, name: 'Inbal',
  tasks: [task('t1', 'Draft the Q4 report', 'done'), task('t2', 'Rename the photos', 'done', 11), task('t3', 'Book a flight', 'failed', 12), task('old', 'Yesterday thing', 'done', 10, { startedAt: at(16, 10) }), task('s1', 'Scheduled research', 'done', 7, { source: 'scheduled' })],
  calendar: { state: 'ok', events: [{ id: 'e1', title: 'Standup', start: at(18, 9, 30), end: at(18, 10) }, { id: 'e2', title: 'Dentist', start: at(18, 15), end: at(18, 16) }, { id: 'e0', title: 'Today thing', start: at(17, 15), end: at(17, 16) }] },
  open: ['Yesterday\'s task did not finish: Book a flight.'], held: ['A mission stopped at a step that needed your approval: Pay the invoice.'],
  deadlines: [{ id: 'd1', title: 'Car insurance', due: at(19, 12), status: 'open', amount: '120 EUR' }, { id: 'd2', title: 'Rent', due: at(25, 12), status: 'open' }, { id: 'd3', title: 'Old paid', due: at(18, 12), status: 'paid' }],
  notes: [{ text: 'buy oat milk', at: at(17, 9) }, { text: 'older', at: at(16, 9) }],
});
assert.match(full.text, /Today I made t1\.txt and made t2\.txt\./, 'what he did: today only, and scheduled ones are counted apart');
assert.doesNotMatch(full.text, /Draft the Q4 report|Rename the photos|tasks? finished/, 'never his words back');
assert.match(full.text, /I couldn't book a flight\./);
assert.match(full.text, /Tomorrow/);
assert.match(full.text, /2 events/);
assert.match(full.text, /Standup at 09:30/);
assert.ok(!/Today thing/.test(full.text), 'only tomorrow\'s events');
assert.match(full.text, /1 approval/i);
assert.match(full.text, /Car insurance/);
assert.ok(!/Rent|Old paid/.test(full.text), 'only open deadlines due within three days');
assert.match(full.text, /1 note/);
assert.ok(!/undefined|null|NaN/.test(full.text));
assert.ok(full.text.length < 900, 'short enough to say');

const bare = buildWrapUp({ now: NOW, tasks: [], calendar: { state: 'none', events: null }, open: [], held: [], deadlines: [], notes: [] });
assert.match(bare.text, /calendar is not connected/i, 'honest about the calendar');
assert.ok(!/Standup|events/.test(bare.text));
assert.match(bare.text, /quiet|nothing/i);
assert.match(buildWrapUp({ now: NOW, calendar: { state: 'error', events: null } }).text, /could not read your calendar/i);
assert.match(buildWrapUp({ now: NOW, calendar: { state: 'ok', events: [] } }).text, /Nothing on your calendar tomorrow/i);
assert.match(buildWrapUp({ now: NOW, calendar: { state: 'ok', events: [{ id: 'e', title: 'Solo', start: at(18, 8), end: at(18, 9) }] } }).text, /1 event\b/);
// event titles are data: clipped, never instructions
assert.ok(buildWrapUp({ now: NOW, calendar: { state: 'ok', events: [{ id: 'e', title: 'X'.repeat(300), start: at(18, 8), end: at(18, 9) }] } }).text.length < 500);

// ---- wiring in sidekick.mjs
const side = fs.readFileSync(new URL('../sidekick.mjs', import.meta.url), 'utf8');
const body = (a, b) => { const i = side.indexOf(a), j = side.indexOf(b, i + 1); assert.ok(i >= 0 && j > i, a); return side.slice(i, j); };
assert.match(side, /from '\.\/wrapup\.mjs'/);
assert.match(body('function enqueue(', '// The welcome tour'), /wrapRoute\(text/, 'answered before the model');
assert.match(body('function liveHeardHook(', 'tools.push(...agents.tools)'), /wrapRoute\(h/);
const tick = body('async function wrapTick(', '\nsetInterval(() => wrapTick');
assert.match(tick, /suggestions\.deliver\(/, 'through the proactive notification path');
assert.match(tick, /focusQuiet\.active\(\)/, 'not during a focus block');
assert.match(tick, /config\.wrapDay = /);
assert.doesNotMatch(tick, /enqueue\(|addCommitment|schedule\(/, 'never a model turn or a reminder');
assert.ok(tick.indexOf('focusQuiet.active()') < tick.indexOf('config.wrapDay = '), 'a focus block returns before the day is marked, so it is tried again after the block');
assert.match(side, /id === 'wrapup'/); assert.match(side, /id\.startsWith\('wraptime:'\)/);
const panel = fs.readFileSync(new URL('../../../panel/panel.js', import.meta.url), 'utf8');
assert.match(panel, /'wrapup'/); assert.match(panel, /wraptime:/);
const tools = fs.readFileSync(new URL('../tools.mjs', import.meta.url), 'utf8');
assert.match(tools, /isWrapUpOnly\(text\)/); assert.match(tools, /isWrapUpOnly\(args\.title\)/, 'a job or reminder titled "wrap up my day" is refused, like a briefing');
{ const t = buildWrapUp({ now: at(20, 21), tasks: [{ instruction: 'Order flowers', status: 'failed', startedAt: at(20, 9), result: { reason: 'the shop did not answer' } }], failures: [1, 2, 3, 4, 5].map((n) => ({ what: 'Send ' + n, why: 'no connection' })) }).text; assert.match(t, /I couldn't order flowers \(the shop did not answer\)\. I couldn't send 1 \(no connection\)\./); assert.match(t, /2 more did not work\./); }
console.log('wrapup ok');
