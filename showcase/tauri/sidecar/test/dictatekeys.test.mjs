import test from 'node:test';
import assert from 'node:assert/strict';
import { dictateChord, dictateChords } from '../platform.mjs';

const TALK = ['control', 'option'], WRITE = ['option', 'command'];

test('dictation keys: on by default on a Mac, never the talk or type-to-ask pair', () => {
  assert.deepEqual(dictateChord('darwin', TALK, WRITE, undefined), ['control', 'shift']);
  assert.deepEqual(dictateChord('darwin', TALK, WRITE, ['option', 'shift']), ['option', 'shift']);
  assert.deepEqual(dictateChord('darwin', TALK, WRITE, ['command', 'control']), ['control', 'command'], 'either order');
  assert.deepEqual(dictateChord('darwin', ['control', 'shift'], WRITE, ['shift', 'control']), ['control', 'command'], 'talk took the pair: the next free one');
  assert.deepEqual(dictateChord('darwin', TALK, ['control', 'shift'], undefined), ['control', 'command'], 'type-to-ask took the default');
  assert.equal(dictateChord('darwin', TALK, WRITE, 'off'), null);
  for (const c of dictateChords('darwin')) assert.equal(c.length, 2);
});

test('dictation keys: none on Windows and Linux yet', () => {
  assert.deepEqual(dictateChords('win32'), []);
  assert.equal(dictateChord('win32', TALK, ['control', 'shift'], undefined), null);
  assert.equal(dictateChord('linux', TALK, null, ['control', 'shift']), null);
});
