// The finisher end to end: the real agent library (ApiChat) against a small server that answers like NVIDIA's, with a real tool loop.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { z } from 'zod';
import { registerRuntimeModels, toModelInfo } from '@kenkaiiii/gg-core';
import { ApiChat, chatHistory } from '../chat.mjs';
import { agentEvents } from '../agentstream.mjs';
import { createFinisher } from '../finisher.mjs';

test('a silent live turn is finished by the second model, with a real tool call', async () => {
  const seen = [];
  const server = http.createServer(async (req, res) => {
    let b = ''; for await (const c of req) b += c; const body = JSON.parse(b || '{}'); seen.push(body);
    const did = body.messages.some((m) => m.role === 'tool'), delta = did ? { content: 'The dentist is on your calendar, tomorrow at three.' } : { tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: 'add_event', arguments: '{"title":"Dentist"}' } }] };
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify({ id: '1', object: 'chat.completion.chunk', choices: [{ index: 0, delta: { role: 'assistant', ...delta }, finish_reason: null }] })}\n\n`);
    res.write(`data: ${JSON.stringify({ id: '1', object: 'chat.completion.chunk', choices: [{ index: 0, delta: {}, finish_reason: did ? 'stop' : 'tool_calls' }], usage: { prompt_tokens: 5, completion_tokens: 5, total_tokens: 10 } })}\n\ndata: [DONE]\n\n`); res.end();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); const baseUrl = `http://127.0.0.1:${server.address().port}/v1`;
  try {
    const info = { ...toModelInfo({ rawId: 'fake/worker', name: 'fake', supportsTools: true, supportsImages: false }, { id: 'fake', label: 'Fake', baseUrl, kind: 'openai' }), contextWindow: 32768, maxOutputTokens: 4096 }; registerRuntimeModels([info]);
    const added = [], tools = [{ name: 'open', description: 'open', parameters: z.object({ target: z.string() }), execute: async () => 'ok' }, { name: 'add_event', description: 'add', parameters: z.object({ title: z.string() }), execute: async (a) => { added.push(a.title); return 'Added to your Google Calendar on Thursday 15:00'; } }];
    const f = createFinisher({
      judge: async () => '{"verdict":"unfinished","todo":"Add dentist tomorrow 15:00"}', name: () => 'Inbal', tools: () => tools.map((t) => t.name), speak: async function* (text) { yield { type: 'text_delta', text }; },
      work: async function* ({ prompt, system, signal }) { yield* agentEvents(new ApiChat({ model: info.id, provider: 'local', baseUrl, system, priorMessages: [], tools, toolSearch: false, maxTurns: 6, signal, transformContext: (m) => chatHistory(m), resolveCredentials: async () => ({ apiKey: 'x' }) }).prompt(prompt)); },
    });
    const ev = []; for await (const e of f.after({ words: 'Add dentist tomorrow at 3 to my calendar', reply: '', calls: [{ name: 'connect_app', args: {}, result: 'connected' }] })) ev.push(e);
    assert.deepEqual(added, ['Dentist']); assert.equal(ev.filter((e) => e.type === 'text_delta').map((e) => e.text).join(''), 'The dentist is on your calendar, tomorrow at three.');
    assert.ok(seen.length >= 2); assert.match(JSON.stringify(seen[0].messages), /finishing a request/);
  } finally { server.close(); }
});
