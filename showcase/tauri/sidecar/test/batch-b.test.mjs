// Batch B: user-requested repeats run, claims follow results, tab-close guard, log text redaction, "not caught" wiring.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { z } from 'zod';
import { runLiveTool } from '../livetools.mjs';
import { claimsAction, claimsDone, liveSaid } from '../geminilive.mjs';
import { activeTabCloseProblem } from '../tools.mjs';

// A second identical click AFTER the first returned (the user said "twice") runs; the same call id or an in-flight twin does not.
{
  let n = 0;
  const tools = [{ name: 'act_in_app', parameters: z.object({ k: z.string() }), execute: async () => { n++; await new Promise((r) => setTimeout(r, 10)); return 'clicked (ran; not confirmed, the effect was not checked)'; } }];
  const call = (id) => ({ id, name: 'act_in_app', args: { k: 'pause' } });
  await runLiveTool(tools, call('a')); await runLiveTool(tools, call('b'));
  assert.equal(n, 2, 'a user-requested repeat runs');
  await runLiveTool(tools, call('b')); assert.equal(n, 2, 'the very same call id is not run again');
  const [, twin] = await Promise.all([runLiveTool(tools, call('c')), runLiveTool(tools, call('d'))]);
  assert.equal(n, 3); assert.match(twin.text, /not run twice/);
}

// Claims: zero-tool "I paused it / clicked it" are caught; plain speech is not.
assert.ok(claimsAction("I clicked the pause button twice."));
assert.ok(claimsAction("I've paused it."));
assert.ok(claimsDone('Done, it is playing now.'));
assert.ok(!claimsAction("I have not clicked anything yet."));

// Log text: 80 chars, key-like and long numbers removed.
assert.ok(liveSaid('x'.repeat(200)).length <= 80);
assert.ok(!/sk-[A-Za-z0-9]{20}/.test(liveSaid('my key is sk-abcdefghijklmnopqrstuvwxyz123456 ok')));
assert.ok(!/4111/.test(liveSaid('card 4111 1111 1111 1111 please')));

// Tab guard: bare Close in a browser is refused; with near/index, other apps, other words are fine.
assert.match(activeTabCloseProblem('Google Chrome', [{ do: 'click_text', text: 'Close' }]), /tabs before/);
assert.match(activeTabCloseProblem('Safari', [{ do: 'click_text', text: 'close tab' }]), /CURRENT tab/);
assert.equal(activeTabCloseProblem('Chrome', [{ do: 'click_text', text: 'Close', near: 'Inbox' }]), null);
assert.equal(activeTabCloseProblem('Chrome', [{ do: 'close_tab', text: 'Inbox' }]), null);
assert.equal(activeTabCloseProblem('Finder', [{ do: 'click_text', text: 'Close' }]), null);
assert.equal(activeTabCloseProblem('Chrome', [{ do: 'click_text', text: 'Closed captions' }]), null);

// Wiring: sidekick marks aborted/tool turns, the notch settles instead of failing.
const sk = fs.readFileSync(new URL('../sidekick.mjs', import.meta.url), 'utf8');
const notch = fs.readFileSync(new URL('../../../roamies/notch.js', import.meta.url), 'utf8');
assert.match(sk, /turnToolEnds > 0 \? \{ ran: true \}/); assert.match(sk, /controller\.signal\.aborted \? \{ quiet: true \}/);
assert.match(notch, /if \(quiet \|\| heard \|\| ran\) settle\(\)/);
console.log('batch-b ok');
