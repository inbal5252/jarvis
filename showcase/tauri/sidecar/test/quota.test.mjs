// Quota awareness (Fix D1): quotaFrom on the real Gemini 429 shapes from the logs, per-model marks, recovery rules.
import assert from 'node:assert/strict';
import { quotaFrom, limitFrom, createLimits, firstFree, redactQuota } from '../limits.mjs';
import { classifyFailure, nextAction } from '../recovery.mjs';

const now = 1_000_000;
// The body of the 12-13 15:19 429 (gemini-3.5-flash-lite, per minute, free tier, retry in 38 s), as gg-ai surfaces it.
const PERMIN = 'Gemini API error (429): {"error":{"code":429,"message":"You exceeded your current quota, please check your plan and billing details.","status":"RESOURCE_EXHAUSTED","details":[{"@type":"type.googleapis.com/google.rpc.QuotaFailure","violations":[{"quotaMetric":"generativelanguage.googleapis.com/generate_content_free_tier_input_token_count","quotaId":"GenerateContentInputTokensPerModelPerMinute-FreeTier","quotaDimensions":{"location":"global","model":"gemini-3.5-flash-lite"},"quotaValue":"250000"}]},{"@type":"type.googleapis.com/google.rpc.RetryInfo","retryDelay":"38s"}]}}';
const DAILY = 'Gemini API error (429): {"error":{"code":429,"message":"You exceeded your current quota","status":"RESOURCE_EXHAUSTED","details":[{"violations":[{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier","quotaDimensions":{"model":"gemini-3.6-flash"},"quotaValue":"20"}]}]}}';
const MS = 'You exceeded your current quota. Please retry in 2.5s. quotaId GenerateContentInputTokensPerModelPerMinute-FreeTier model gemini-3.1-flash-lite';

const q = quotaFrom(PERMIN);
assert.equal(q.model, 'gemini-3.5-flash-lite'); assert.equal(q.quotaValue, 250000); assert.equal(q.retryDelayMs, 38_000);
assert.equal(q.perMinute, true); assert.equal(q.free, true); assert.match(q.quotaId, /PerMinute-FreeTier/);
const d = quotaFrom(DAILY);
assert.equal(d.model, 'gemini-3.6-flash'); assert.equal(d.perMinute, false); assert.equal(d.retryDelayMs, null); assert.equal(d.free, true);
assert.equal(quotaFrom(MS).retryDelayMs, 2500);
assert.equal(quotaFrom('Something else'), null);
assert.equal(quotaFrom(''), null);

// limitFrom carries the model and whether waiting is enough
const l = limitFrom(new Error(PERMIN), now);
assert.equal(l.kind, 'limit'); assert.equal(l.model, 'gemini-3.5-flash-lite'); assert.equal(l.perMinute, true); assert.equal(l.until, now + 38_000);
assert.equal(limitFrom(new Error(DAILY), now).perMinute, false);

// redaction: keys never reach the log
assert.ok(!redactQuota('x AIzaSyA1234567890abcdefghijklmnopqrstuv y key=abc123secret').includes('AIza'));
assert.ok(!redactQuota('url?key=abc123secret&b=1').includes('abc123secret'));
assert.ok(redactQuota('a'.repeat(5000)).length <= 1500);

// recovery: per-minute with a short delay -> rate, wait; daily -> modelLimited
const rate = classifyFailure({ state: 'failed', reason: 'You exceeded your current quota, please check your plan a', reasonFull: PERMIN, label: 'scout' });
assert.equal(rate.kind, 'rate'); assert.equal(rate.waitMs, 38_000); assert.equal(rate.model, 'gemini-3.5-flash-lite');
assert.equal(nextAction(rate, 1), 'wait_retry');
const day = classifyFailure({ state: 'failed', reason: 'You exceeded your current quota', reasonFull: DAILY, label: 'scout' });
assert.equal(day.kind, 'limit'); assert.equal(day.modelLimited, true); assert.equal(day.model, 'gemini-3.6-flash');
assert.equal(nextAction(day, 1), 'switch_model');
// a retryDelay over 90 s is not waited for
const long = classifyFailure({ state: 'failed', reason: 'x', reasonFull: PERMIN.replace('38s', '600s'), label: 'scout' });
assert.equal(long.kind, 'limit'); assert.equal(long.modelLimited, true);
// without the full text the old behaviour holds (no model known: not switchable)
const old = classifyFailure({ state: 'failed', reason: '429 quota exceeded', label: 'scout' });
assert.equal(old.kind, 'limit'); assert.equal(old.modelLimited, undefined); assert.equal(nextAction(old, 1), 'give_up');

// per-model marks: one limited model does not black out the platform
const lim = createLimits({ now: () => now });
lim.mark('gemini:gemini-3.6-flash', now + 60_000);
const order = [{ provider: 'gemini', spec: 'gemini:gemini-3.6-flash' }, { provider: 'gemini', spec: 'gemini:gemini-3.5-flash-lite' }];
assert.equal(firstFree(order, lim).pick.spec, 'gemini:gemini-3.5-flash-lite');
lim.mark('gemini:gemini-3.5-flash-lite', now + 90_000);
assert.equal(firstFree(order, lim).pick, null);
console.log('quota ok');
