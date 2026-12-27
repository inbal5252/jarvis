// Panel faults seen on the Mac on 22 Dec that only a picture shows: words in a circle too small for them, and options painted the colour of their words.
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read = (f) => fs.readFileSync(new URL(`../../../panel/${f}`, import.meta.url), 'utf8'), js = read('panel.js'), css = read('dash.css');
assert.ok(!/id: 'chat-stop'[^\n]*icon\('stop'\), 'Stop'/.test(js), 'the round Stop button holds its icon only');
assert.match(js, /id: 'chat-stop'[^\n]*'aria-label': `Stop/);
assert.match(css, /\.frame\.glass \.px\.cap \{ background: none; \}/);
console.log('panelread ok');
