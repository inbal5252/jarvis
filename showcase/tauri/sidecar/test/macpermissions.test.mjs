// A signed bundle (hardened runtime) can only send Apple events (Messages, Contacts, Spotify, System Events) and read Contacts
// when the plist says why and the entitlement is present. Without them macOS denies silently. Real prompts: unverified.
import assert from 'node:assert/strict';
import fs from 'node:fs';
const rd = (p) => fs.readFileSync(new URL(`../../src-tauri/${p}`, import.meta.url), 'utf8');
const info = rd('Info.plist'), ent = rd('Roamies.entitlements');
for (const k of ['NSAppleEventsUsageDescription', 'NSContactsUsageDescription']) assert.match(info, new RegExp(`<key>${k}</key>\\s*<string>[^<]{20,}</string>`), k);
assert.match(ent, /<key>com\.apple\.security\.automation\.apple-events<\/key>\s*<true\/>/);
for (const f of [info, ent]) assert.equal((f.match(/<dict>/g) || []).length, (f.match(/<\/dict>/g) || []).length, 'plist is well formed');
console.log('mac permissions plist: passed');
