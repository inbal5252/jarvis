// Every sidecar .mjs (and the overlay scripts) must parse: a stray comment before a catch once made sidekick.mjs fail to start
// while its tests (which stub it out) still passed. Run: npm test
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const root = new URL('../', import.meta.url), overlay = new URL('../../../roamies/', import.meta.url);
const files = [
  ...readdirSync(root).filter((f) => f.endsWith('.mjs')).map((f) => new URL(f, root)),
  ...readdirSync(overlay).filter((f) => f.endsWith('.js')).map((f) => new URL(f, overlay)),
];
assert.ok(files.length > 20, 'found the sources');
const bad = [];
for (const u of files) {
  const r = spawnSync(process.execPath, ['--check', u.pathname], { encoding: 'utf8' });
  if (r.status !== 0) bad.push(`${u.pathname}: ${String(r.stderr).split('\n').find((l) => /Error/.test(l)) ?? 'failed'}`);
}
assert.deepEqual(bad, [], 'every source file parses');
console.log('syntax check tests: passed');
