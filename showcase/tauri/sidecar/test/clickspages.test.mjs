// 1 Jan: play/pause is checked in the page, "Claude" means the app, a rename means the title, and pointing holds on Retina and at 110% zoom.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mediaIntent, playPause } from '../realclick.mjs';
import { appId, appInstead } from '../appfind.mjs';
import { wantsRename } from '../docs.mjs';
import { shotMap, toScreen } from '../pointing.mjs';

const wait = async () => {};
const player = (states, { real = true } = {}) => { const did = []; return { did, read: async () => states.state, press: async () => { did.push('press'); states.onPress?.(); return 'pressed'; }, real: async () => { did.push('real'); if (real) states.onReal?.(); return real; }, wait }; };

test('a play/pause step is recognised', () => {
  assert.deepEqual(mediaIntent([{ do: 'click_text', text: 'Pause (k)' }]), { want: 'paused' });
  assert.deepEqual(mediaIntent([{ do: 'key', key: 'k' }], 'in chrome on youtube, press pause on the video.'), { want: 'paused' });
  assert.equal(mediaIntent([{ do: 'key', key: 'k' }], 'type k'), null);
  assert.equal(mediaIntent([{ do: 'click_text', text: 'Playlist' }]), null);
});
test('an ignored press is redone with the real mouse, and confirmed only by the page', async () => {
  const st = { state: 'playing' }; st.onReal = () => { st.state = 'paused'; };
  const p = player(st);
  assert.match(await playPause({ want: 'paused', ...p }), /now paused with a real mouse click/);
  assert.deepEqual(p.did, ['press', 'real']);
  const stuck = player({ state: 'playing' });
  assert.match(await playPause({ want: 'paused', ...stuck }), /not confirmed: the video is still playing/);
});
test('already paused: nothing is pressed', async () => {
  const p = player({ state: 'paused' });
  assert.match(await playPause({ want: 'paused', ...p }), /already paused/);
  assert.deepEqual(p.did, []);
});
test('page script blocked: one real click only, never called done', async () => {
  const p = player({ state: null });
  assert.match(await playPause({ want: 'paused', ...p }), /Not confirmed/);
  assert.deepEqual(p.did, ['real']);
});
test('a plain app name means the installed app', async () => {
  const deps = { home: '/h', readdir: (d) => (d === '/Applications' ? ['Claude.app', 'Google Chrome 2.app'] : []) };
  assert.equal(appInstead('https://claude.ai', 'paste it into Claude but do nothing', deps), 'Claude');
  assert.equal(appInstead('https://claude.ai', 'open claude.ai', deps), null);
  assert.equal(appInstead('https://claude.ai', 'open Claude in Chrome', deps), null);
  assert.equal(appInstead('https://claude.ai/chat/abc', 'open Claude', deps), null);
  assert.equal(appInstead('https://chatgpt.com', 'paste into ChatGPT', deps), null, 'not installed');
  assert.equal(await appId('Google Chrome', deps), 'com.google.Chrome');
  assert.equal(await appId('Claude', { ...deps, read: () => 'com.anthropic.claudefordesktop\n' }), 'com.anthropic.claudefordesktop');
});
test('rename words', () => {
  assert.ok(wantsRename('rename the untitled document to jarvis rename test'));
  assert.ok(!wantsRename('write a document about a dog called Rex'));
});
test('screenshot points map to screen points on a 2x Retina display and at 110% page zoom', () => {
  // A 1440×900 pt screen is 2880×1800 px, sent to the model as 1568×980; page zoom changes what is drawn, not this mapping.
  const px = shotMap([0, 0, 1440, 900], 1568, 980);
  assert.deepEqual(toScreen(px, 784, 490), [720, 450]);
  assert.deepEqual(toScreen(shotMap([0, 0, 1440, 900], 1568, 980, 'norm1000'), 500, 500), [720, 450]);
  // A button at CSS (100, 200) in a page at 110% starts 80 pt down the window at (100, 50): screen (210, 350), image pixel = (210, 350) × 1568/1440.
  assert.deepEqual(toScreen(px, 210 * 1568 / 1440, 350 * 980 / 900), [210, 350]);
});
