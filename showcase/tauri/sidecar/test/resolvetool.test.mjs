// A tool the model calls by its exact name, without load_tools first, is loaded and run (it used to come back as "Unknown tool", and the model tried again).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { ApiChat, LOAD_TOOLS } from '../chat.mjs';

const tool = (name) => ({ name, description: name, parameters: z.object({}), execute: async () => 'ok' });
test('a deferred tool called by name is loaded; a made-up name is not', () => {
  const tools = [tool('read_file'), tool('connection_tools'), tool('focus_app')];
  const chat = new ApiChat({ provider: 'openai', model: 'x', system: 's', tools, toolSearch: true, ready: ['read_file'], transformContext: (m) => m });
  const resolve = chat.options.resolveTool, offered = () => chat.options.tools.map((t) => t.name);
  assert.equal(typeof resolve, 'function');
  assert.ok(offered().includes(LOAD_TOOLS) && !offered().includes('connection_tools'));
  assert.equal(resolve('connection_tools')?.name, 'connection_tools');
  assert.ok(offered().includes('connection_tools'), 'stays loaded for the rest of the request');
  assert.equal(resolve('run_shell'), undefined);
});
