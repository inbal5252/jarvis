// The Rust shell's side of notifications (cannot be compiled where the tests run, so these are source checks; the Mac build and rust tests cover the rest). Run: npm test
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const main = read('../../src-tauri/src/main.rs'), notify = read('../../src-tauri/src/notify.rs'), cargo = read('../../src-tauri/Cargo.toml');
assert.match(cargo, /tauri-plugin-notification = "=2\.(?:[6-9]|\d\d)\.\d+"/, 'a release that reports clicks on desktop (on_action, 2.6.0+), pinned like the other plugins');
assert.match(main, /\.plugin\(tauri_plugin_notification::init\(\)\)/); assert.match(main, /^mod notify;$/m);
assert.match(main, /Some\("notify_native"\) => notify::show\(app, &msg\)/, 'the sidecar message reaches the shell');
assert.ok(main.indexOf('notify::init(app.handle())') > 0 && main.indexOf('notify::init(app.handle())') < main.indexOf('spawn_sidecar(app.handle());\n            Ok(())'), 'the click listener exists before the first notification can be sent');
assert.match(notify, /\.on_action\(/); assert.match(notify, /action_id\(\) != "tap"/, 'only a click on the notification');
assert.match(notify, /"type": "notify_click", "id": id/); assert.doesNotMatch(notify, /json!\(\{ "type": "notify_click"[^\n]*(body|title|text)/, 'the click carries only the opaque id');
assert.match(notify, /"type": "notify_result"/); assert.match(notify, /"ok": false/, 'a failure is reported so the sidecar can fall back');
assert.doesNotMatch(notify + main, /osascript|Script Editor/, 'no AppleScript notification (it shows as Script Editor)');
assert.match(notify, /clip\(.*240\)/, 'body capped'); assert.match(notify, /s\.len\(\) <= 64/, 'the id is bounded');
console.log('notify shell tests: passed');
