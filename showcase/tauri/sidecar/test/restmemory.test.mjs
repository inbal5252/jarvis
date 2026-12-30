// Resting models survive a restart (30 Dec: the first job after a rebuild retried the silent NVIDIA queue and a full
// Gemini Flash Lite before working). Run: npm test
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { restMemory } from '../restmemory.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rest-')), file = path.join(dir, 'cache', 'resting.json');
let t = 1_000_000;
const a = restMemory(file, 600_000, { now: () => t });
a.set('local:local/nvidia', t); a.set('google:gemini-flash-lite', t - 500_000);
// "Restart": a new map from the same file still knows both.
const b = restMemory(file, 600_000, { now: () => t });
assert.deepEqual([...b.keys()].sort(), ['google:gemini-flash-lite', 'local:local/nvidia']);
// Ten minutes on, the older one has rested long enough and is dropped when read back.
t += 200_000;
const c = restMemory(file, 600_000, { now: () => t });
assert.deepEqual([...c.keys()], ['local:local/nvidia']);
c.delete('local:local/nvidia');
assert.equal(restMemory(file, 600_000, { now: () => t }).size, 0, 'a delete is saved too');
// A broken file is not an error: it starts empty.
fs.writeFileSync(file, '{oops');
assert.equal(restMemory(file, 600_000).size, 0);
console.log('restmemory ok');
