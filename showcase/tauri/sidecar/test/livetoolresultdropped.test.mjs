// A tool result that cannot be sent because the Live socket is closed is logged, never dropped silently. Run: npm test
import assert from 'node:assert/strict';
import { GeminiLive } from '../geminilive.mjs';

const logs = [];
const s = new GeminiLive({ getKey: async () => 'k', model: 'gemini-3.8-live', system: 's', WebSocketImpl: class {}, log: (k, d) => logs.push([k, d]) });
assert.equal(s.sendToolResults([{ id: '1', name: 'open', text: 'ok', isError: false }]), false);
assert.deepEqual(logs, [['live_toolresult_dropped', { n: 1, names: ['open'] }]]);
console.log('live tool result dropped tests: passed');
