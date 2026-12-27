// Calls answer fast (hold line, calendar cache) and several questions in one sentence. Everything faked.
import assert from 'node:assert/strict';
process.env.TZ = 'Europe/Berlin';
const { holdLine, withHold, splitAsk, planAsks, runAsks, parseWeatherAsk, weatherLine } = await import('../quickturn.mjs');
const { createCalCache, isCalendarWrite } = await import('../calcache.mjs');
const { createFailLog } = await import('../failures.mjs');
const { parseCalendarAsk } = await import('../calendarask.mjs');
const { parseHealthDay } = await import('../healthday.mjs');

const answerer = (p) => (parseCalendarAsk(p) ? () => 'CAL.' : parseWeatherAsk(p) ? () => 'SKY.' : parseHealthDay(p) ? () => ({ say: 'STEPS.' }) : null);
for (const s of ["what's the weather and what's on my calendar today", "what's on my calendar tomorrow and how many steps did I do yesterday", 'Hey Jarvis, can you tell me the weather, my calendar and any new mail?']) assert.ok(planAsks(s, answerer), s);
assert.equal(await runAsks(planAsks("what's the weather and what's on my calendar today", answerer)), 'SKY. CAL.');
assert.equal(await runAsks(planAsks("what's on my calendar tomorrow and how many steps did I do yesterday", answerer)), 'CAL. STEPS.');
assert.equal(planAsks('the weather, my calendar and any new mail', answerer).rest, 'any new mail');
for (const s of ["send Erez a message saying I'm late and hungry", "Send Erez a WhatsApp, I'm late and hungry", 'tell Dana the weather is nice and I will be late', 'text mom I love you and miss you', 'email myself: weather and calendar', "what's the weather and remind me to call mom and buy milk", 'add dinner with Dana and Erez to my calendar tomorrow at 7'])
  assert.equal(splitAsk(s), null, s);
assert.equal(planAsks("what's on my calendar today", answerer), null);
assert.equal(planAsks('what is the weather and who won the game', answerer), null, 'only one part code can answer: it stays whole');

assert.deepEqual(parseWeatherAsk("what's the weather tomorrow?"), { day: 1 });
assert.equal(parseWeatherAsk("what's the weather in Paris"), null);
assert.match(weatherLine({ text: 'clear, high 20°C' }, 0), /^Today: clear, high 20 degrees\.$/);
assert.equal(holdLine("what's on my calendar"), 'Checking your calendar.');
assert.equal(holdLine('how did it go'), 'One moment.');

const after = (ms, v) => new Promise((r) => setTimeout(() => r(v), ms));
let said = 0;
assert.equal(await withHold(after(5, 'a'), { ms: 40, hold: async () => { said++; } }), 'a'); assert.equal(said, 0, 'the answer came first: nothing extra');
assert.equal(await withHold(after(60, 'b'), { ms: 10, hold: async () => { said++; } }), 'b'); assert.equal(said, 1);

let clock = new Date(2026, 11, 25, 9).getTime(), reads = 0;
const ev = (d, h, allDay = false) => ({ title: `e${d}`, start: new Date(2026, 11, d, h).getTime(), end: new Date(2026, 11, d, h + 1).getTime(), allDay });
const cache = createCalCache({ now: () => clock, read: async () => { reads++; return { state: 'ok', events: [ev(25, 10), ev(26, 11), ev(26, 0, true)], server: 'x' }; } });
const day = (d) => [new Date(2026, 11, d).getTime(), new Date(2026, 11, d + 1).getTime()];
await cache.refresh(); assert.equal((await cache.events(...day(26))).events.length, 1); assert.equal((await cache.events(...day(26), { allDay: true })).events.length, 2); assert.equal(reads, 1);
clock += 16 * 60_000; await cache.events(...day(25)); assert.equal(reads, 2, 'too old: read again');
cache.invalidate(); await cache.events(...day(25)); assert.equal(reads, 3, 'written to: read again');
await cache.events(...day(40)); assert.equal(reads, 4, 'outside the window: read live');
const run = (slug) => isCalendarWrite('composio', 'COMPOSIO_MULTI_EXECUTE_TOOL', { tools: [{ tool_slug: slug }] });
assert.equal(run('GOOGLECALENDAR_CREATE_EVENT'), true); assert.equal(run('GOOGLECALENDAR_DELETE_EVENT'), true); assert.equal(run('GOOGLECALENDAR_EVENTS_LIST'), false); assert.equal(run('GMAIL_SEND_EMAIL'), false);
assert.equal(isCalendarWrite('google', 'create_event', {}), true); assert.equal(isCalendarWrite('google', 'list_events', {}), false);

let mem = null; const log = createFailLog({ load: () => mem, save: (v) => { mem = v; }, now: () => clock });
log.note('A message', 'Not sent: no number'); assert.equal(log.today().length, 1);
console.log('quickturn ok');
