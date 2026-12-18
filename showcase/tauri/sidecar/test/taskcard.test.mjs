import assert from 'node:assert/strict';
import { createTaskCard } from '../taskcard.mjs';

let t = 1000; const c = createTaskCard({ now: () => t });
assert.equal(c.state(), null);
assert.equal(c.start('a', 'read_file', {}, 'x'), false, 'non-effect tools make no card');
assert.equal(c.exists, false);
assert.equal(c.start('1', 'focus_app', { app: 'Safari' }, 'open safari and go to news'), true);
assert.equal(c.state().current, 'Switching to Safari');
assert.equal(c.state().active, true);
t += 2000; c.end('1', false, 'Focused Safari');
c.start('2', 'act_in_app', { target: 'Safari', steps: [{ do: 'type', text: 'SECRET' }] });
t += 3000; c.end('2', false, 'Typed, not confirmed: the page did not show it');
c.start('3', 'open', { target: 'https://news.example.com/x' });
t += 1000; c.end('3', true, 'Error: no network at /Users/me/private/file.txt');
let s = c.state();
assert.deepEqual(s.steps.map((x) => x.status), ['done', 'unconfirmed', 'failed']);
assert.equal(s.elapsedMs, 6000);
assert.match(s.steps[2].note, /no network/); assert.doesNotMatch(JSON.stringify(s), /SECRET|\/Users\/me/);
assert.match(c.finish(), /^Didn't finish: Error: no network/);
s = c.state(); assert.equal(s.active, false); t += 9000; assert.equal(c.state().elapsedMs, 6000, 'time stops at the end');
// All fine -> Done; unconfirmed -> never plain Done; cut off -> failed step, Stopped.
c.start('4', 'play_music', {}, 'play jazz'); assert.equal(c.state().title, 'play jazz'); c.end('4', false, 'Playing');
assert.equal(c.finish(), 'Done');
c.start('5', 'window_control', {}, 'close it'); c.end('5', false, 'Clicked. Not confirmed it closed.');
assert.match(c.finish(), /not confirmed/);
c.start('6', 'pointer_drag', {}, 'drag'); assert.equal(c.finish({ stopped: true }), 'Stopped');
assert.equal(c.state().steps[0].status, 'failed');
