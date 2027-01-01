import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { readJson, writeJson } from '../store.mjs';
import { createGoals, parseGoals, runGoals } from '../goals.mjs';
import { amount, takeExport, createImports, moneyView, parseCsv, readHealthXml, readPayPal, readStrava } from '../importdata.mjs';
import { mergeWorkouts } from '../healthkinds.mjs';
import { answerFrom, createDashboard, lifeView, parseDashboard } from '../dashboard.mjs';
import { airNow } from '../weather.mjs';

const NOW = new Date(2026, 11, 22, 14).getTime();
const tmp = () => fs.mkdtemp(path.join(os.tmpdir(), 'dash-'));
const lines = async function* (s) { yield* s.split('\n'); };
const XML = `<Record type="HKQuantityTypeIdentifierStepCount" sourceName="iPhone" startDate="2026-12-21 09:00:00 +0200" endDate="2026-12-21 09:10:00 +0200" value="4000"/>
<Record type="HKQuantityTypeIdentifierStepCount" sourceName="Watch" startDate="2026-12-21 09:00:00 +0200" endDate="2026-12-21 09:10:00 +0200" value="4500"/>
<Record type="HKQuantityTypeIdentifierStepCount" sourceName="Watch" startDate="2026-12-21 19:00:00 +0200" endDate="2026-12-21 19:10:00 +0200" value="500"/>
<Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="Watch" startDate="2026-12-20 23:30:00 +0200" endDate="2026-12-21 03:30:00 +0200" value="HKCategoryValueSleepAnalysisAsleepCore"/>
<Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="Watch" startDate="2026-12-21 03:30:00 +0200" endDate="2026-12-21 06:42:00 +0200" value="HKCategoryValueSleepAnalysisAsleepREM"/>
<Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="Watch" startDate="2026-12-20 22:30:00 +0200" endDate="2026-12-21 07:00:00 +0200" value="HKCategoryValueSleepAnalysisInBed"/>
<Record type="HKQuantityTypeIdentifierRestingHeartRate" sourceName="Watch" startDate="2026-12-21 08:00:00 +0200" endDate="2026-12-21 08:00:00 +0200" value="58"/>
<Record type="HKQuantityTypeIdentifierStepCount" sourceName="iPhone" startDate="2020-01-01 09:00:00 +0200" endDate="2020-01-01 09:10:00 +0200" value="9"/>
 <Workout workoutActivityType="HKWorkoutActivityTypeTraditionalStrengthTraining" duration="45.2" durationUnit="min" startDate="2026-12-20 18:00:00 +0200" endDate="2026-12-20 18:45:00 +0200">`;

test('Apple Health: the phone and the watch are not added together, in-bed is not sleep, old days are dropped', async () => {
  const r = await readHealthXml(lines(XML), { now: NOW });
  assert.deepEqual(r.days, { '2026-12-21': { steps: 5000, sleep: 7.2, rhr: 58 } });
  assert.deepEqual(r.workouts, [{ day: '2026-12-20', start: Date.parse('2026-12-20T18:00:00+02:00'), type: 'Traditional strength training', min: 45 }]);
  const v = lifeView({ health: { days: r.days, at: NOW }, workouts: { list: r.workouts, at: NOW, source: 'Apple Health' } }, NOW);
  assert.deepEqual(v.metrics.map((m) => m.key), ['steps', 'sleep', 'rhr'], 'a measure with no data is not listed');
  assert.equal(v.workouts.gym, 1);
  assert.match(answerFrom({ life: v }, 'sleep', NOW), /You slept 7 hours 12 minutes yesterday, the newest day I have\.$/);
  assert.match(answerFrom({ life: v }, 'hrv', NOW), /no heart rate variability/);
  assert.match(answerFrom({}, 'steps', NOW), /no health data yet/);
});
test('the export: every measure, in one unit, and runs with their distance', async () => {
  const rec = (type, value, unit, day = '2026-12-21', src = 'Watch', h = '09') => `<Record type="HKQuantityTypeIdentifier${type}" sourceName="${src}" unit="${unit}" startDate="${day} ${h}:00:00 +0200" endDate="${day} ${h}:10:00 +0200" value="${value}"/>`;
  const xml = [rec('DistanceWalkingRunning', 2, 'mi'), rec('DistanceWalkingRunning', 1, 'km', '2026-12-21', 'iPhone'), rec('ActiveEnergyBurned', 418.4, 'kJ'), rec('OxygenSaturation', 0.97, '%'), rec('BodyMass', 81, 'kg'), rec('BodyMass', 80.4, 'kg', '2026-12-21', 'Scale', '20'), rec('HeartRate', 60, 'count/min'), rec('HeartRate', 80, 'count/min'), rec('HeartRate', 9000, 'count/min'), rec('DietaryWater', 1, 'L'),
    '<Record type="HKCategoryTypeIdentifierMindfulSession" sourceName="Watch" startDate="2026-12-21 08:00:00 +0200" endDate="2026-12-21 08:12:00 +0200"/>',
    '<Workout workoutActivityType="HKWorkoutActivityTypeRunning" duration="31" durationUnit="min" startDate="2026-12-20 07:00:00 +0200" endDate="2026-12-20 07:31:00 +0200">', ' <WorkoutStatistics type="HKQuantityTypeIdentifierDistanceWalkingRunning" sum="5.204" unit="km"/>', ' <WorkoutStatistics type="HKQuantityTypeIdentifierActiveEnergyBurned" sum="312.4" unit="kcal"/>', '</Workout>',
    '<Workout workoutActivityType="HKWorkoutActivityTypeYoga" duration="20" durationUnit="min" totalDistance="0" totalDistanceUnit="km" startDate="2026-12-19 07:00:00 +0200" endDate="2026-12-19 07:20:00 +0200"/>', rec('StepCount', 10, 'count')].join('\n');
  const r = await readHealthXml(lines(xml), { now: NOW }); assert.deepEqual(r.days['2026-12-21'], { distance: 3.22, energy: 100, oxygen: 97, weight: 80.4, hr: 70, mindful: 12, steps: 10 });
  assert.deepEqual(r.workouts.map(({ start, ...w }) => w), [{ day: '2026-12-20', type: 'Running', min: 31, km: 5.2, kcal: 312 }, { day: '2026-12-19', type: 'Yoga', min: 20 }]);
  const v = lifeView({ health: { days: r.days, at: NOW }, workouts: { list: r.workouts, at: NOW, source: 'Apple Health' } }, NOW); assert.deepEqual([v.workouts.runs.month, v.workouts.runs.km, v.workouts.total], [1, 5.2, 2]);
  assert.match(answerFrom({ life: v }, 'runs', NOW), /You ran once in the last thirty days, 5.2 kilometres in all. Your last run was on Sunday 20 December: 5.2 kilometres in 31 minutes\./); assert.match(answerFrom({ life: v }, 'distance', NOW), /3.22 kilometres yesterday/);
  for (const [q, what] of [['how much did I run this month', 'runs'], ['How far did I run?', 'runs'], ['how far did I walk today', 'distance'], ['how many times did i run last week', 'runs']]) assert.equal(parseDashboard(q)?.what, what, q);
});
test('one workout from two places is one', () => {
  const a = { day: '2026-12-20', start: 1000 * 6e4, type: 'Running', min: 31, km: 5.2 }, b = { day: '2026-12-20', start: 1001 * 6e4, type: 'Outdoor run', min: 30, kcal: 300 }, c = { day: '2026-12-20', type: 'Running', min: 31 };
  assert.deepEqual(mergeWorkouts([[a], [b], [c]]), [{ ...a, kcal: 300 }]); assert.equal(mergeWorkouts([[a], [{ ...a, start: 1400 * 6e4 }]]).length, 2, 'two runs on one day are two');
});
test('PayPal: dates either way round, transfers and conversions are not spending, currencies are never mixed', () => {
  const csv = '\uFEFF"Date","Time","TimeZone","Name","Type","Status","Currency","Gross","Fee","Net","Transaction ID"\n"22/12/2026","10:00:00","IST","Shop, Ltd","Express Checkout Payment","Completed","ILS","-1,250.50","0.00","-1,250.50","AAA1"\n"20/12/2026","10:00:00","IST","Shop, Ltd","Express Checkout Payment","Completed","ILS","-1,250.50","0.00","-1,250.50","AAA2"\n"05/12/2026","10:00:00","IST","Streamer","PreApproved Payment Bill User Payment","Completed","ILS","-39.90","0","-39.90","AAA3"\n"04/12/2026","10:00:00","IST","","General Currency Conversion","Completed","ILS","-90","0","-90","AAA4"\n"03/12/2026","10:00:00","IST","Friend","Mobile Payment","Completed","ILS","200","0","200","AAA5"\n"02/12/2026","10:00:00","IST","Game","Express Checkout Payment","Completed","USD","-10","0","-10","AAA6"\n"01/12/2026","10:00:00","IST","X","Express Checkout Payment","Pending","ILS","-999","0","-999","AAA7"\n';
  const { list } = readPayPal(parseCsv(csv), { now: NOW }), v = moneyView([...list, ...list], { now: NOW });
  assert.equal(v.currency, 'ILS'); assert.deepEqual(v.others, ['USD']);
  assert.deepEqual(v.months, [{ month: '2026-12', out: 2540.9, in: 200 }], 'an overlapping file adds nothing twice');
  assert.deepEqual(v.recurring, [{ name: 'Streamer', amount: 39.9, last: '2026-12-05' }]);
  assert.match(answerFrom({ money: v }, 'spent', NOW), /In December you paid ILS|₪/);
  const us = readPayPal(parseCsv('Date,Name,Type,Status,Currency,Gross\n12/21/2026,A,Pay,Completed,USD,-5\n'), { now: NOW });
  assert.equal(us.list[0].day, '2026-12-21');
  assert.equal(readPayPal(parseCsv('a,b\n1,2\n')), null);
  assert.deepEqual(['1,234.56', '1.234,56', '-12,5', '1,000', '-39.90', 'x'].map(amount), [1234.56, 1234.56, -12.5, 1000, -39.9, NaN]);
});
test('Strava dates are UTC', () => {
  const r = readStrava(parseCsv('Activity ID,Activity Date,Activity Name,Activity Type,Elapsed Time,Moving Time\n1,"Dec 20, 2026, 5:01:12 PM",Padel,Workout,3600,3000\n'), { now: NOW });
  assert.deepEqual(r.workouts, [{ day: '2026-12-20', start: Date.UTC(2026, 11, 20, 17, 1, 12), type: 'Workout', min: 50 }]);
});
test('the Import folder: read once, cached, a strange file is named', async () => {
  const root = await tmp(), dir = path.join(root, 'Import'), cacheFile = path.join(root, 'c.json');
  const make = () => createImports({ dir, cacheFile, readJson, writeJson, now: () => NOW });
  let r = await make().scan(); assert.equal(r.health, null); assert.ok((await fs.readdir(dir)).includes('READ ME.txt'));
  await fs.writeFile(path.join(dir, 'export.xml'), XML);
  await fs.writeFile(path.join(dir, 'health-2026-12-22.json'), '{"date":"2026-12-22","steps":123,"sleep_hours":6}');
  await fs.writeFile(path.join(dir, 'other.csv'), 'a,b\n1,2\n');
  r = await make().scan();
  assert.equal(r.health.days['2026-12-21'].steps, 5000); assert.equal(r.health.days['2026-12-22'].sleep, 6);
  assert.equal(r.problems.length, 1); assert.match(r.problems[0], /^other\.csv has columns/);
  assert.equal(r.workouts.source, 'Apple Health');
  const cached = JSON.parse(await fs.readFile(cacheFile, 'utf8')); assert.ok(cached['export.xml'].days);
  await fs.writeFile(cacheFile, JSON.stringify({ ...cached, 'export.xml': { ...cached['export.xml'], days: { '2026-12-21': { steps: 1 } } } }));
  assert.equal((await make().scan()).health.days['2026-12-21'].steps, 1, 'an unchanged file is not read again');
});
test('a real zip is read', async (t) => {
  const root = await tmp(), dir = path.join(root, 'Import'), inner = path.join(root, 'apple_health_export');
  await fs.mkdir(inner, { recursive: true }); await fs.mkdir(dir); await fs.writeFile(path.join(inner, 'export.xml'), XML);
  try { execFileSync('python3', ['-c', 'import zipfile,sys\nz=zipfile.ZipFile(sys.argv[1],"w")\nz.write(sys.argv[2],"apple_health_export/export.xml")\nz.close()', path.join(dir, 'export.zip'), path.join(inner, 'export.xml')]); } catch { return t.skip('no python'); }
  const r = await createImports({ dir, cacheFile: path.join(root, 'c.json'), readJson, writeJson, now: () => NOW }).scan();
  assert.equal(r.health?.days['2026-12-21'].steps, 5000);
});
test('the export is found in Downloads by what is in it, under any name, and read once although it holds two copies', async (t) => {
  const root = await tmp(), from = path.join(root, 'Downloads'), dir = path.join(root, 'Import'); await fs.mkdir(from);
  const zip = (n, files) => execFileSync('python3', ['-I', '-c', 'import zipfile,sys,json\nz=zipfile.ZipFile(sys.argv[1],"w")\nfor n,b in json.loads(sys.argv[2]).items(): z.writestr(n,b)\nz.close()', path.join(from, n), JSON.stringify(files)]);
  assert.equal(await takeExport({ from: path.join(root, 'nope'), dir }), 'no'); assert.equal(await takeExport({ from, dir }), 'none');
  try { zip('photos.zip', { 'a.txt': 'x' }); } catch { return t.skip('no python'); } assert.equal(await takeExport({ from, dir }), 'none');
  zip('ייצוא 2.zip', { 'apple_health_export/ייצוא.xml': XML, 'apple_health_export/export_cda.xml': XML }); assert.equal(await takeExport({ from, dir }), 'ok');
  const r = await createImports({ dir, cacheFile: path.join(root, 'c.json'), readJson, writeJson, now: () => NOW }).scan(); assert.equal(r.health.days['2026-12-21'].steps, 5000); assert.equal(r.health.past, true); assert.equal(r.workouts.list.length, 1); assert.deepEqual(r.problems, []);
});
test('tiles: not connected, error, and an old answer kept and marked', async () => {
  let ev = { state: 'none' }, t = NOW;
  const d = createDashboard({ now: () => t, events: async () => ev, mail: async () => ({ state: 'ok', messages: [{ from: 'Dana <d@x.com>', subject: 'Hi' }, { from: 'Dana <d@x.com>', subject: 'Again' }] }), music: async () => null, imports: { scan: async () => ({ health: null, workouts: null, money: null, problems: [] }) } });
  assert.equal(d.view('home').calendar.state, 'loading');
  await d.want('home'); assert.equal(d.view('home').calendar.state, 'not_connected'); assert.equal(d.view('home').music.state, 'not_connected');
  ev = { state: 'ok', events: [{ title: 'Gym', start: NOW + 36e5, end: NOW + 72e5 }, { title: 'Over', start: NOW - 72e5, end: NOW - 36e5 }] };
  await d.want('home', { force: true }); assert.deepEqual(d.view('home').calendar.value.map((e) => e.title), ['Gym']);
  ev = { state: 'error' }; t += 6 * 60_000; await d.want('home');
  const c = d.view('home').calendar; assert.equal(c.state, 'stale'); assert.equal(c.at, NOW); assert.equal(c.value.length, 1);
  await d.want('content'); assert.deepEqual(d.view('content').mail.value.senders, [{ name: 'Dana', n: 2 }]); assert.equal(d.view('content').files.state, 'not_connected');
  await d.want('life'); assert.equal(d.view('life').life.state, 'not_connected'); assert.equal(d.view('money').money.state, 'not_connected');
});
test('goals and habits by voice', async () => {
  const g = createGoals({ file: path.join(await tmp(), 'goals.json'), now: () => NOW });
  const has = (k, q) => (k === 'habit' ? g.view().habits : g.view().goals).some((x) => x.title.toLowerCase().includes(q.toLowerCase()) || (x.unit && q.toLowerCase().includes(x.unit.replace(/s$/, ''))));
  const say = async (s) => { const c = parseGoals(s, { has, now: NOW }); assert.ok(c, s); return runGoals(g, c); };
  assert.match(await say('Add a goal to read 12 books this year'), /0 of 12/);
  assert.match(await say('I finished a book'), /1 of 12/);
  assert.match(await say('add 2 to my books goal'), /3 of 12/);
  assert.match(await say('new habit: stretch'), /Added/);
  assert.match(await say('mark stretch done'), /done today/);
  assert.equal(g.view().habits[0].today, true); assert.equal(g.view().habits[0].streak, 1);
  assert.match(await say('uncheck stretch'), /not done/);
  assert.match(await say('I read for half an hour'), /30 minutes/); assert.match(await say('I read 15 minutes today'), /45 today/);
  assert.match(await say('set my savings goal to 5000 shekels for a laptop'), /0 of 5,000/); assert.match(await say('add 200 to my savings'), /laptop: 200 of 5,000/);
  assert.match(await say('count down to my exam on March 3'), /exam/); assert.match(await say('add a trip to Rome from January 3 to January 10'), /Rome/);
  assert.equal(g.view().travel.next.place, 'Rome'); assert.match(await say('how are my goals'), /3 of 12/);
  assert.match(await say('remove the goal read 12 books'), /Removed/);
  for (const s of ['mark it paid', 'remind me to read 12 books', 'read my briefing', 'I read that already', 'check my email', 'set a goal for me by Friday please']) assert.equal(parseGoals(s, { has, now: NOW }), null, s);
});
test('dashboard phrases', () => {
  assert.deepEqual(parseDashboard('show me my dashboard'), { kind: 'open', area: null });
  assert.deepEqual(parseDashboard('Jarvis, open the money screen.'), { kind: 'open', area: 'money' });
  assert.deepEqual(parseDashboard('show my goals'), { kind: 'open', area: 'goals' });
  assert.deepEqual(parseDashboard('close the dashboard'), { kind: 'close' });
  assert.deepEqual(parseDashboard('dashboard full screen'), { kind: 'size', full: true }); assert.deepEqual(parseDashboard('dashboard panel'), { kind: 'size', full: false });
  assert.equal(parseDashboard('how did I sleep last night?').what, 'sleep'); assert.equal(parseDashboard('how many steps did I do today').what, 'steps'); assert.equal(parseDashboard('how much did I spend this month').what, 'spent');
  for (const s of ['open my home folder', 'show me the content of this file', 'how did he sleep', 'open Gmail', 'how much did I spend at the hotel']) assert.equal(parseDashboard(s), null, s);
});
test('air quality in words; unset or offline is nothing', async () => {
  const f = async (u) => { assert.match(u, /^https:\/\/air-quality-api\.open-meteo\.com\/v1\/air-quality\?latitude=32\.08&longitude=34\.78&current=us_aqi/); return { ok: true, json: async () => ({ current: { us_aqi: 61.4 } }) }; };
  assert.deepEqual(await airNow('32.08, 34.78', { fetchImpl: f }), { aqi: 61, word: 'moderate' });
  assert.equal(await airNow(null, { fetchImpl: f }), null); assert.equal(await airNow('32,34', { fetchImpl: async () => { throw new Error('x'); } }), null);
});

test('the Money screen cannot be opened (removed on his request)', async () => {
  const { AREAS, SCREENS } = await import('../dashboard.mjs');
  assert.ok(AREAS.includes('money'), 'the money data is still gathered for goals and summaries');
  assert.ok(!SCREENS.includes('money'));
  assert.deepEqual(SCREENS, AREAS.filter((a) => a !== 'money'));
});
