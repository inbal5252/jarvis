// Feature 2A wiring (source checks, like statuswiring.test.mjs): the phrase route runs before the model on typed and Live turns, talking over the
// reading pauses it, Esc/stop ends it, the pill label and the playback tracker are connected, a mid-reading question gets the note, and no model tool
// was added (the prompt budget): read-to-me is all phrase routes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
const sk = fs.readFileSync(new URL('../sidekick.mjs', import.meta.url), 'utf8');
assert.match(sk, /from '\.\/readtome\.mjs'/, 'sidekick imports readtome');
assert.match(sk, /readRoute\(text, \{ textOnly \}\)/, 'typed turns go through the read route first');
assert.match(sk, /if \(readRoute\(h, \{ live: true \}\)\) return true;/, 'a Live model hears it too');
assert.match(sk, /reader\.pause\('talking'\)/, 'speaking over the reading pauses it');
assert.match(sk, /reader\.stop\(true\)/, 'stop and Esc end the reading');
assert.match(sk, /istate\('reading'/, 'the pill label');
assert.match(sk, /playback\.onSpeech\(msg\)/, 'the voice messages feed the playback tracker');
assert.match(sk, /readerAlong\(/, 'a question mid-reading is given the text read so far');
assert.match(sk, /reader\.pause\('question'\)/, 'a typed or spoken question pauses the reading');
assert.doesNotMatch(sk, /name: 'read_aloud'|name: 'read_to_me'/, 'no new model tool (prompt budget)');
console.log('readtomewiring ok');
