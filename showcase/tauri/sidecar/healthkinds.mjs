// Every health measure Jarvis knows, in one place: how Apple's export names it, how the Shortcuts app names it, and how the samples of a day become one number.
//   how      sum: the day's total (the fullest single source, never two devices added up); mean: the average; last: the newest reading; sleep: hours, on the morning the night ends
//   label    the name inside the Shortcuts app; null: Shortcuts can't read it, only the export can. An unknown name stops the whole shortcut, so the doubtful ones are asked last.
//   grouped  the iPhone adds up the day itself: 365 numbers for a year instead of tens of thousands
//   watch    needs an Apple Watch (or another sensor): when one of these has nothing, the others are not asked either
const KM = { km: 1, m: 0.001, mi: 1.609344, ft: 0.0003048, yd: 0.0009144 }, KCAL = { kcal: 1, Cal: 1, kJ: 1 / 4.184, cal: 0.001 }, MIN = { min: 1, s: 1 / 60, hr: 60, h: 60 }, KG = { kg: 1, g: 0.001, lb: 0.45359237, st: 6.35029318 }, BPM = { 'count/min': 1, 'count/s': 60, bpm: 1 };
export const KINDS = [
  { key: 'steps', title: 'Steps', hk: 'StepCount', label: 'Steps', how: 'sum', unit: '', d: 0, lo: 0, hi: 200_000, grouped: true, group: 'Activity' },
  { key: 'distance', title: 'Walking and running', hk: 'DistanceWalkingRunning', label: 'Walking + Running Distance', how: 'sum', unit: 'km', units: KM, d: 2, lo: 0, hi: 400, grouped: true, group: 'Activity' },
  { key: 'flights', title: 'Floors climbed', hk: 'FlightsClimbed', label: 'Flights Climbed', how: 'sum', unit: '', d: 0, lo: 0, hi: 2000, grouped: true, group: 'Activity' },
  { key: 'energy', title: 'Active energy', hk: 'ActiveEnergyBurned', label: 'Active Calories', how: 'sum', unit: 'kcal', units: KCAL, d: 0, lo: 0, hi: 20_000, grouped: true, group: 'Activity' },
  { key: 'sleep', title: 'Sleep', hk: 'SleepAnalysis', label: 'Sleep', how: 'sleep', unit: 'h', d: 2, group: 'Sleep' },
  { key: 'rhr', title: 'Resting heart rate', hk: 'RestingHeartRate', label: 'Resting Heart Rate', how: 'mean', unit: 'bpm', units: BPM, d: 0, lo: 20, hi: 220, watch: true, group: 'Heart' },
  { key: 'hrv', title: 'Heart rate variability', hk: 'HeartRateVariabilitySDNN', label: 'Heart Rate Variability', how: 'mean', unit: 'ms', units: { ms: 1, s: 1000 }, d: 0, lo: 1, hi: 500, watch: true, group: 'Heart' },
  { key: 'walkhr', title: 'Heart rate, walking', hk: 'WalkingHeartRateAverage', label: 'Walking Heart Rate Average', how: 'mean', unit: 'bpm', units: BPM, d: 0, lo: 20, hi: 250, watch: true, group: 'Heart' },
  { key: 'vo2', title: 'Fitness (VO2 max)', hk: 'VO2Max', label: 'VO2 Max', how: 'last', unit: '', d: 1, lo: 5, hi: 100, watch: true, group: 'Heart' },
  { key: 'oxygen', title: 'Blood oxygen', hk: 'OxygenSaturation', label: 'Oxygen Saturation', how: 'mean', unit: '%', d: 0, lo: 50, hi: 100, watch: true, group: 'Body' },
  { key: 'resp', title: 'Breathing rate', hk: 'RespiratoryRate', label: 'Respiratory Rate', how: 'mean', unit: 'a min', units: BPM, d: 1, lo: 3, hi: 80, watch: true, group: 'Body' },
  { key: 'hr', title: 'Heart rate', hk: 'HeartRate', label: 'Heart Rate', how: 'mean', unit: 'bpm', units: BPM, d: 0, lo: 20, hi: 250, watch: true, grouped: true, group: 'Heart' },
  { key: 'exercise', title: 'Exercise', hk: 'AppleExerciseTime', label: 'Exercise Time', how: 'sum', unit: 'min', units: MIN, d: 0, lo: 0, hi: 1440, watch: true, grouped: true, group: 'Activity' },
  { key: 'cycling', title: 'Cycling', hk: 'DistanceCycling', label: null, how: 'sum', unit: 'km', units: KM, d: 2, lo: 0, hi: 1000, group: 'Activity' },
  { key: 'swimming', title: 'Swimming', hk: 'DistanceSwimming', label: null, how: 'sum', unit: 'km', units: KM, d: 2, lo: 0, hi: 100, group: 'Activity' },
  { key: 'mindful', title: 'Mindful minutes', hk: 'MindfulSession', label: null, how: 'minutes', unit: 'min', d: 0, group: 'Body' },
  { key: 'daylight', title: 'Time in daylight', hk: 'TimeInDaylight', label: null, how: 'sum', unit: 'min', units: MIN, d: 0, lo: 0, hi: 1440, group: 'Body' },
  { key: 'weight', title: 'Weight', hk: 'BodyMass', label: 'Weight', how: 'last', unit: 'kg', units: KG, d: 1, lo: 20, hi: 400, group: 'Body' },
];
export const KIND = Object.fromEntries(KINDS.map((k) => [k.key, k]));
const BY_HK = new Map(KINDS.map((k) => [k.hk, k]));
/** "HKQuantityTypeIdentifierStepCount" → its measure, or undefined. */
export const kindOf = (type) => BY_HK.get(String(type).replace(/^HK(?:Quantity|Category)TypeIdentifier/, ''));
/** A value in the measure's own unit, or NaN when it is not believable. Oxygen comes as 0.97 from the export and as 97 from Shortcuts. */
export function valueOf(k, v, unit) {
  let n = Number(v); if (!Number.isFinite(n)) return NaN;
  const u = String(unit ?? '').trim(), f = k.units && u ? k.units[u] ?? k.units[u.toLowerCase()] : 1; if (f == null) return NaN;
  n *= f; if (k.key === 'oxygen' && n <= 1) n *= 100;
  return k.lo == null || (n >= k.lo && n <= k.hi) ? n : NaN;
}
/** A unit this file does not know (another language, or none at all): kilometres and metres are told apart by the usual day. → the values in the measure's own unit */
export const knows = (k, unit) => { const u = String(unit ?? '').trim(); return !k.units || !!(u && (k.units[u] ?? k.units[u.toLowerCase()])); };
export function guess(k, values) { const l = values.filter((v) => v > 0).sort((a, b) => a - b), mid = l[l.length >> 1] ?? 0; return k.units === KM && mid > 60 ? 0.001 : k.units === KCAL && mid > 6000 ? 0.001 : 1; }
/** Collects samples and turns them into { day: { key: value } }. */
export function dayBook(now = null) {
  const by = {};
  return {
    add(k, day, v, src = '', at = 0) { const m = by[k.key] ??= new Map(), d = m.get(day) ?? m.set(day, { src: new Map(), t: 0, n: 0, last: null, at: -1 }).get(day); if (k.how === 'mean') { d.t += v; d.n++; } else if (k.how === 'last') { if (at >= d.at) { d.at = at; d.last = v; } } else d.src.set(src, (d.src.get(src) ?? 0) + v); },
    days() { const out = {}; for (const [key, m] of Object.entries(by)) for (const [day, d] of m) (out[day] ??= {})[key] = Math.round((KIND[key].how === 'mean' ? d.t / d.n : KIND[key].how === 'last' ? d.last : Math.max(...d.src.values())) * 100) / 100; return out; },
    now,
  };
}
/** A workout's name in plain words: "HKWorkoutActivityTypeTraditionalStrengthTraining" and "Traditional Strength Training" are the same. */
export const sport = (t) => { const s = String(t ?? '').replace(/^HKWorkoutActivityType/, '').replace(/([a-z])([A-Z])/g, '$1 $2').trim().slice(0, 40); return s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : 'Workout'; };
export const isRun = (w) => /\brun(?:ning)?\b|jog/i.test(w?.type ?? '');
/** The same workout from two places (the export, the iPhone, Strava) is one: same minute, or the same day, kind and length. */
export function mergeWorkouts(lists) {
  const out = [], same = (a, b) => (a.start && b.start ? Math.abs(a.start - b.start) < 3 * 60_000 : a.day === b.day && a.type === b.type && Math.abs(a.min - b.min) <= 1);
  for (const w of lists.flat()) { const i = out.findIndex((x) => x.day === w.day && same(x, w)); if (i < 0) out.push({ ...w }); else out[i] = { ...w, ...Object.fromEntries(Object.entries(out[i]).filter(([, v]) => v != null)) }; }
  return out.sort((a, b) => (a.day === b.day ? (b.start ?? 0) - (a.start ?? 0) : a.day < b.day ? 1 : -1));
}
