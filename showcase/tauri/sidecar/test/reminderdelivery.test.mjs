// N1/N2/N5: a fired reminder is a notification (not speech), unread on the list, read only on request / click / 'aloud'. Fakes only. Run: npm test
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'roamies-rd-test-')); process.env.HOME = TMP; process.env.USERPROFILE = TMP;
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
const S = await import('../store.mjs'); const { createNotices } = await import('../notices.mjs'); const { createReminderDelivery } = await import('../reminderdelivery.mjs');
const rig = (opt = {}) => {
  const log = { sent: [], chips: [], said: [], changed: 0 }, set = { notify: true, aloud: false, ...opt };
  const notices = createNotices({ send: (m) => log.sent.push(m), enabled: () => set.notify });
  const D = createReminderDelivery({ notices, chip: (c) => log.chips.push(c), speak: (t) => log.said.push(t), notifyOn: () => set.notify, aloudOn: () => set.aloud,
    store: { get: S.getCommitment, markRead: S.markRead, unread: S.unreadReminders, record: (t) => S.addFiredNotice(t) }, changed: () => log.changed++ });
  return { D, log, set, notices };
};
const now = Date.now();
const fire = async (text) => { const c = await S.addCommitment(text, now - 5, 'reminder'); const [f] = await S.takeDueReminders(now); assert.equal(f.id, c.id); return f; };

// default: one notification, nothing spoken, no chip; unread stays on the list
{ const { D, log } = rig(); const f = await fire('buy milk');
  const via = await D.fired([f]);
  assert.deepEqual(via, ['notification']); assert.equal(log.sent.length, 1); assert.equal(log.sent[0].body, 'buy milk'); assert.equal(log.sent[0].title, 'Reminder');
  assert.equal(log.said.length, 0, 'not read aloud when it fires'); assert.equal(log.chips.length, 0);
  assert.equal(S.unreadReminders().some((x) => x.id === f.id), true, 'unread on the list');
  // later: "what are my reminders" reads and marks them
  const texts = await D.open('*'); assert.deepEqual(texts, ['buy milk']); assert.deepEqual(log.said, ['buy milk']);
  assert.equal(S.unreadReminders().length, 0); assert.deepEqual(await D.open('*'), [], 'nothing left to read'); }

// a click on one notification reads only that one
{ const { D, log, notices } = rig(); const a = await fire('call Dan'), b = await fire('pay rent');
  await D.fired([a]); await D.fired([b]);
  const click = notices.resolve(log.sent[1].id); assert.equal(click.ref, b.id);
  assert.deepEqual(await D.open(click.ref), ['pay rent']); assert.deepEqual(log.said, ['pay rent']);
  assert.deepEqual(S.unreadReminders().map((x) => x.id), [a.id]); await D.open('*'); }

// 'Read reminders aloud' ON: spoken at once and counted read
{ const { D, log } = rig({ aloud: true }); const f = await fire('stretch');
  await D.fired([f]); assert.deepEqual(log.said, ['stretch']); assert.equal(S.unreadReminders().length, 0); assert.equal(log.sent.length, 1, 'still a notification too'); }

// the model's own nudge speaks when the caller says so: no second voice
{ const { D, log } = rig({ aloud: true }); const f = await fire('nudged'); await D.fired([f], { speak: false }); assert.equal(log.said.length, 0); assert.equal(S.unreadReminders().length, 0); }

// notifications switched off: chip instead, no speech; answering the chip counts as read
{ const { D, log } = rig({ notify: false }); const f = await fire('water plants');
  assert.deepEqual(await D.fired([f]), ['chip']); assert.equal(log.sent.length, 0); assert.equal(log.said.length, 0); assert.equal(log.chips[0].id, `rem:${f.id}`);
  assert.equal(S.unreadReminders().length, 1); assert.equal(await D.chipAnswered(`rem:${f.id}`), true); assert.equal(S.unreadReminders().length, 0);
  assert.equal(await D.chipAnswered('s:1'), false); }

// the shell reports it could not show the notification (denied): that reminder falls back to the chip, and the next ones go straight to chips
{ const { D, log, notices } = rig(); const a = await fire('first'), b = await fire('second');
  await D.fired([a]); assert.equal(log.chips.length, 0);
  notices.result({ id: log.sent[0].id, ok: false, reason: 'denied' });
  assert.equal(log.chips.length, 1, 'fell back'); assert.equal(log.chips[0].text, 'first');
  assert.deepEqual(await D.fired([b]), ['chip']); assert.equal(log.sent.length, 1);
  await D.open('*'); }

// many at once: one notification that reads them all
{ const { D, log, notices } = rig(); const fs_ = []; for (const t of ['a1', 'a2', 'a3', 'a4', 'a5']) fs_.push(await fire(t));
  await D.fired(fs_); assert.equal(log.sent.length, 1); assert.match(log.sent[0].body, /^5 reminders/); assert.equal(notices.resolve(log.sent[0].id).ref, '*');
  assert.deepEqual((await D.open('*')).sort(), ['a1', 'a2', 'a3', 'a4', 'a5']); }

// a scheduled reminder / deadline with no commitment: recorded first (so it is on the list), then notified, never spoken
{ const { D, log } = rig(); const { ref, via } = await D.notice('Pay the electricity bill');
  assert.equal(via, 'notification'); assert.equal(log.said.length, 0); assert.ok(S.unreadReminders().some((x) => x.id === ref && x.text === 'Pay the electricity bill'));
  assert.deepEqual(await D.open(ref), ['Pay the electricity bill']); }

// a notification that fired during a focus block is delivered after it, from the record; a read one is not sent again
{ const { D, log } = rig(); const rec = await S.addFiredNotice('held one'); await D.again(rec.id); assert.equal(log.sent.length, 1);
  await D.open(rec.id); await D.again(rec.id); assert.equal(log.sent.length, 1); }
// "what are my reminders" via the tool: handed over WITHOUT marking; marked only once the turn's reply was actually given
{ const { D, log } = rig(); const f = await fire('presented one'); await D.fired([f]);
  const got = D.present(); assert.deepEqual(got.map((c) => c.text), ['presented one']); assert.equal(S.unreadReminders().length, 1, 'not marked by looking');
  D.dropPresented(); await D.commitPresented(); assert.equal(S.unreadReminders().length, 1, 'a failed/interrupted turn loses nothing');
  D.present(); assert.equal(await D.commitPresented(), 1); assert.equal(S.unreadReminders().length, 0, 'marked once presented'); assert.equal(await D.commitPresented(), 0, 'once');
  const g = await fire('background one'); await D.fired([g]);
  D.present({ attended: false }); await D.commitPresented(); assert.equal(S.unreadReminders().length, 1, 'an agent / unattended caller never marks'); await D.open('*'); }
console.log('reminder delivery tests: passed');
