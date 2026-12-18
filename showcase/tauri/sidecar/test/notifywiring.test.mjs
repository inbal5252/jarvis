// The sidecar's wiring of notifications: where each reminder path goes, the settings, the click and result messages, the list marks. Source checks
// (sidekick.mjs is a script); the behaviour behind each is in notices / reminderdelivery / suggestnotify / reminderunread tests. Run: npm test
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const sk = read('../sidekick.mjs'), panel = read('../../../panel/panel.js'), ink = read('../../../roamies/ink.js'), tools = read('../tools.mjs'), sched = read('../scheduler.mjs');
const body = (re, label) => { const m = re.exec(sk); assert.ok(m, `${label}: not found`); return m[0]; };

// N5: the two switches, defaults ON / OFF, in the sidecar, the panel state and the panel
assert.match(sk, /config\.remindersNotify !== false/, 'Reminders as notifications defaults ON');
assert.match(sk, /config\.remindersAloud === true/, 'Read aloud defaults OFF');
assert.match(sk, /id === 'remnotify'[^\n]*config\.remindersNotify = config\.remindersNotify === false/);
assert.match(sk, /id === 'remaloud'[^\n]*config\.remindersAloud = config\.remindersAloud !== true/);
assert.match(sk, /id === 'remtest'/, 'a test notification button');
assert.match(panel, /'Reminders as notifications'/); assert.match(panel, /'Read reminders aloud when they fire'/);
assert.match(panel, /act\('remnotify'\)/); assert.match(panel, /act\('remaloud'\)/);

// N1: a due reminder no longer asks the model to speak unless 'aloud' is on
const tick = body(/async function remindTick\(\) \{[\s\S]*?\nfunction reminderRetry/, 'remindTick');
assert.match(tick, /reminders\.fired\(due, \{ speak: false \}\)/, 'goes through the delivery');
assert.match(tick, /if \(!reminderAloud\(\)\) return;/, 'no model nudge, no speech, when aloud is off');
assert.ok(tick.indexOf('reminders.fired(due') < tick.indexOf('enqueue('), 'delivery first, the spoken nudge only after the aloud check');
// scheduled reminders and deadlines are notices, never speakLine
const sch = body(/const scheduler = createScheduler\(\{[\s\S]*?\n\}\);/, 'scheduler');
assert.match(sch, /meta\?\.kind === 'reminder'[\s\S]*?reminders\.notice\(/, 'a scheduled reminder is a notification'); assert.match(sched, /kind: 'reminder', late, brief: j\.brief/);
const dl = body(/async function deadlineTick\(\) \{[\s\S]*?\n\}/, 'deadlineTick'); assert.match(dl, /reminders\.notice\(/); assert.doesNotMatch(dl, /suggestions\.deliver/);
// focus: held scheduled reminders are delivered after the block, as notifications
assert.match(sk, /heldReminders/); assert.match(body(/function endFocus\([\s\S]*?\n\}/, 'endFocus'), /reminders\.again\(/);

// N3/N4: notifications ride on notices (opaque ids); a click and a failure come back from the shell
assert.match(sk, /notify: \(m\) => notices\.post\(/, 'suggestions notify through notices');
assert.match(sk, /m\.type === 'notify_click'/); assert.match(sk, /m\.type === 'notify_result'/);
assert.match(sk, /notices\.resolve\(m\.id\)/); assert.match(sk, /reminders\.open\(r\.ref\)/); assert.match(sk, /type: 'proactive_accept', id: r\.ref/);
assert.match(sk, /reminders\.chipAnswered\(/);

// N2: the list shows the mark, and "what are my reminders" reads the unread ones
assert.match(sk, /unread: i\.unread/, 'the list card gets the mark'); assert.match(ink, /not read/, 'the card says so');
assert.match(sk, /i\.done && !i\.unread/, 'unread ones are not "done today" in the model memory');
assert.match(tools, /unreadText/, 'list_commitments reads the unread ones'); assert.match(tools, /went off unread/);
assert.match(sk, /reminders\.present\(\{ attended:/, 'the tool does not mark');
assert.doesNotMatch(body(/unreadText: async \(\) => \{[\s\S]*?\n  \},/, 'unreadText'), /markRead/);
assert.match(sk, /reminders\.commitPresented\(\)/, 'marked when the reply was given'); assert.match(sk, /reminders\.dropPresented\(\);/);
assert.match(panel, /Not yet read/, 'the panel list marks them');
console.log('notify wiring tests: passed');
// held scheduled reminders survive a restart during a focus block (kept in the config, delivered when the block ends)
assert.match(sk, /const heldReminders = \[\.\.\.\(Array\.isArray\(config\.heldReminders\)/, 'loaded at start');
assert.match(sk, /heldReminders\.push\(rec\.id\); config\.heldReminders = heldReminders\.slice\(-50\); saveConfig\(\)/, 'saved when one is held');
assert.match(body(/function endFocus\([\s\S]*?\n\}/, 'endFocus'), /heldReminders\.splice\(0\)[\s\S]*config\.heldReminders = \[\]/, 'cleared when delivered');
