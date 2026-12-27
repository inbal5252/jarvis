// Jobs on websites or on the screen are many small steps, so they want the model that answers soonest, and a model that just said
// "full" or nothing at all is left alone for a while instead of being waited for again on the next job.
export const REST_MS = 15 * 60_000, SCREEN_FIRST_MS = 6000;
const SCREEN = /\b(?:you ?tube|google|web ?site|web ?page|chrome|safari|browser|on (?:my |the )?screen|click|scroll|amazon|aliexpress|ebay|netflix|reddit|wikipedia|online|video)\b|\b[\w-]+\.(?:com|org|net|co\.il)\b/i;
export const isScreenJob = (words) => SCREEN.test(String(words ?? ''));
/** → until when to leave this model alone, or null. Gemini says itself how long it is full (limits.mjs), so it is not held longer than that. */
export function restUntil(spec, error, now = Date.now()) {
  if (String(spec).startsWith('gemini')) return null;
  return /\b429\b|RESOURCE_EXHAUSTED|rate.?limit|timed? ?out|no answer/i.test(String(error?.message ?? error)) ? now + REST_MS : null;
}
