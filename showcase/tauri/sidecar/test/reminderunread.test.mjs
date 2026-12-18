// N2: a reminder that fired stays on Inbal's list marked 'not yet read' until he hears/opens it. Temp HOME only. Run: npm test
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'roamies-unread-test-'));
process.env.HOME = TMP; process.env.USERPROFILE = TMP;
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
const S = await import('../store.mjs');
assert.ok(S.DIR.startsWith(TMP));
const now = Date.now();

const plain = await S.addCommitment('buy milk', now - 1000, 'reminder');
const commit = await S.addCommitment('call mum', now - 1000, 'commitment');
const later = await S.addCommitment('later thing', now + 3600_000, 'reminder');
assert.equal(S.unreadReminders().length, 0, 'nothing fired yet');

const fired = await S.takeDueReminders(now);
assert.equal(fired.length, 2);
// a plain reminder is done once fired, but it stays listed and unread
let L = S.listItems(now), all = [...L.today, ...L.later];
const m = all.find((i) => i.id === plain.id), c = all.find((i) => i.id === commit.id);
assert.ok(m, 'the fired plain reminder is still on the list'); assert.equal(m.unread, true, 'marked not yet read');
assert.equal(c.unread, true); assert.equal(all.find((i) => i.id === later.id).unread, false);
assert.deepEqual(S.unreadReminders().map((x) => x.id).sort(), [plain.id, commit.id].sort());

// still there tomorrow, and the midnight clean does not delete it
const tomorrow = now + 30 * 3600_000;
assert.ok([...S.listItems(tomorrow).today, ...S.listItems(tomorrow).later].some((i) => i.id === plain.id), 'an unread reminder outlives the day');
assert.equal(await S.clearFinished(tomorrow), 0, 'unread is never cleaned');

// reading it clears the mark; it then goes the usual way
assert.equal((await S.markRead(plain.id)).id, plain.id);
assert.equal(S.unreadReminders().length, 1);
assert.equal([...S.listItems(now).today, ...S.listItems(now).later].find((i) => i.id === plain.id).unread, false);
assert.equal(await S.clearFinished(tomorrow), 1, 'read and finished: cleaned the next day');
assert.equal(await S.markRead('nope'), null);
// a snooze or tick-off means he saw it
await S.updateCommitment(commit.id, { dueMs: now + 600_000 });
assert.equal(S.unreadReminders().length, 0);

// a repeating reminder: each firing marks it unread again; the file stays valid json with the field optional (old files read as read)
const rep = await S.addCommitment('stretch', now - 500, 'reminder', 'daily');
await S.takeDueReminders(now);
assert.equal(S.unreadReminders().some((x) => x.id === rep.id), true);
const raw = JSON.parse(fs.readFileSync(path.join(S.DIR, 'memory.json'), 'utf8'));
assert.ok(raw.commitments.every((x) => x.unread === undefined || x.unread === true), 'only true is ever stored');
// ignored reminders do not pile up forever: after 30 days an unread mark ends, and the midnight clean can then remove the finished one
{ const old = await S.addFiredNotice('ancient', now - 40 * 864e5), fresh = await S.addFiredNotice('recent', now - 5 * 864e5);
  const day = now + 1000; await S.clearFinished(day);
  assert.equal(S.unreadReminders().some((x) => x.id === old.id), false, 'older than 30 days: no longer unread'); assert.equal(S.unreadReminders().some((x) => x.id === fresh.id), true, 'younger stays');
  assert.equal(S.getCommitment(old.id), null, 'and a finished one is cleaned'); await S.markRead(fresh.id); }

// a reminder with no commitment behind it (a scheduled reminder, a bill deadline) is recorded as done + unread, and is read the same way
const note = await S.addFiredNotice('  Pay the\n rent  ', now);
assert.equal(note.text, 'Pay the rent'); assert.equal(note.status, 'done'); assert.equal(note.unread, true);
assert.ok([...S.listItems(now).today, ...S.listItems(now).later].some((i) => i.id === note.id && i.unread && i.done));
assert.equal(S.openCommitments().some((c) => c.id === note.id), false, 'not an open commitment');
await S.markRead(note.id); assert.equal(S.unreadReminders().some((x) => x.id === note.id), false);
console.log('reminder unread tests: passed');
