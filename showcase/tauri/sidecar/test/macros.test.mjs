import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMacro, applyMacro, splitSteps, runText } from '../macros.mjs';

test('create, run, list, delete', () => {
  const c = parseMacro('Create a macro called good morning: read my briefing, then open Gmail, then focus for 30 minutes');
  assert.equal(c.kind, 'create'); assert.equal(c.name, 'good morning');
  assert.deepEqual(c.steps, ['read my briefing', 'open Gmail', 'focus for 30 minutes']);
  let { list, say } = applyMacro([], c); assert.match(say, /Saved/);
  assert.equal(parseMacro('Good morning.', list).kind, 'run');
  assert.equal(parseMacro('run my good morning routine', list).kind, 'run');
  assert.equal(parseMacro('good morning Jarvis how are you', list), null);
  assert.match(runText(parseMacro('good morning', list)), /1\. read my briefing 2\. open Gmail/);
  assert.equal(parseMacro('what macros do I have', list).kind, 'list');
  ({ list, say } = applyMacro(list, parseMacro('delete the macro good morning', list))); assert.equal(list.length, 0);
});
test('when I say …', () => {
  const c = parseMacro('when I say "movie night", open Netflix and set volume to 40');
  assert.equal(c.name, 'movie night'); assert.deepEqual(c.steps, ['open Netflix and set volume to 40']);
  assert.equal(parseMacro('when I say yes, do it'), null);
});
test('ordinary speech is not a macro', () => {
  for (const s of ['open Gmail', 'what is a macro', 'remind me to call mom then buy milk']) assert.equal(parseMacro(s, []), null, s);
  assert.deepEqual(splitSteps('a; b and then c'), ['a', 'b', 'c']);
});
test('a name with "to" or "that" inside it stays whole', () => {
  assert.equal(parseMacro('create a macro called customer check: open Gmail').name, 'customer check');
  assert.equal(parseMacro('create a macro called morning stop: open Gmail').name, 'morning stop');
  assert.deepEqual(parseMacro('create a macro called good night that pauses the music then quits Safari'), { kind: 'create', name: 'good night', steps: ['pauses the music', 'quits Safari'] });
});
test('a near name runs it, a longer sentence does not; a reserved name is refused', () => {
  const list = [{ name: 'good morning', steps: ['open Gmail'] }];
  assert.equal(parseMacro('Good morning, Jarvis', list)?.kind, 'run');
  assert.equal(parseMacro('good morning to everyone', list), null);
  assert.match(applyMacro([], { kind: 'create', name: 'stop', steps: ['x'] }).say, /already listen for/);
});
