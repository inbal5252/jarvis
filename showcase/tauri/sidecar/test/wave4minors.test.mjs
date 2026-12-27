import test from 'node:test';
import assert from 'node:assert/strict';
import { forDisk } from '../store.mjs';

test('the clipboard text is not kept in saved history', () => {
  const out = forDisk([
    { role: 'assistant', content: [{ type: 'tool_call', id: 'c1', name: 'read_clipboard', args: {} }] },
    { role: 'tool', content: [{ toolCallId: 'c1', content: 'my secret draft text' }] },
  ]);
  assert.doesNotMatch(JSON.stringify(out), /secret draft/);
  assert.match(JSON.stringify(out), /not kept/);
});
