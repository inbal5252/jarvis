import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stockRefusal, answerAgain } from '../refusal.mjs';

test('knows the stock refusal, also glued to half an answer', () => {
  assert.ok(stockRefusal("The latest videos in your subscriptions are mostly fromI'm just a language model and can't help with that"));
  assert.ok(stockRefusal('I am a large language model, so I cannot assist with this.'));
  assert.ok(!stockRefusal('This video explains how a language model works.'));
  assert.ok(!stockRefusal("I can't help with that without your password."));
});
test('answers again from what the tools returned, never with another refusal', async () => {
  assert.equal(await answerAgain(async () => '**Two** new videos.', { words: 'what is new', seen: 'page' }), 'Two new videos.');
  assert.equal(await answerAgain(async () => "I'm just a language model and can't help with that.", { words: 'x', seen: 'page' }), null);
  assert.equal(await answerAgain(async () => 'x', { words: 'x', seen: '' }), null);
});
