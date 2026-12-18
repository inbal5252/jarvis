// A cheap guard: the voice prompt prefix must stay at least 300 characters under the 42500 cap (measured by prefix.test.mjs, no-hands build), so the
// Mac build (hands on, a few more tools) and later additions have margin. Add guidance to tool descriptions only after trimming something else.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
const out = execFileSync(process.execPath, [new URL('./prefix.test.mjs', import.meta.url).pathname], { encoding: 'utf8' });
const n = Number(/PREFIX_VOICE_MEASURED=(\d+)/.exec(out)?.[1]);
assert.ok(Number.isFinite(n), 'prefix.test.mjs prints PREFIX_VOICE_MEASURED');
const CAP = process.platform === 'darwin' ? 48000 : 42500; // the Mac build has the helper tools
assert.ok(n <= CAP - 300, `prefix headroom: ${CAP - n} characters left, need at least 300 (measured ${n})`);
console.log(`prefix headroom: ${CAP - n} characters free: passed`);
