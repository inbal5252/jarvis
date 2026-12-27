import test from 'node:test';
import assert from 'node:assert/strict';
import { TurnGuard, effectLimit, asksBlank, sensitiveStep } from '../turnguard.mjs';
import { toolbarNotes, profileButton, asksProfileIcon, profileMixup, axTabs, axOtherTabs, AUTOMATION_HELP } from '../chromeui.mjs';
import { clickAtCheck, shotMap } from '../pointing.mjs';
import { closeTabsScript } from '../tools.mjs';

const act = (...steps) => ({ name: 'act_in_app', args: { steps } });

test('destructive steps need this turn to ask for them', () => {
  const g = new TurnGuard('click on my profile icon');
  assert.match(g.check(act({ do: 'close_tab', others: true })), /did not ask/);
  assert.match(g.check({ name: 'quit_app', args: { app: 'Chrome' } }), /did not ask/);
  assert.match(g.check(act({ do: 'click_text', text: 'Open Inbal profile' })), /did not ask/);
  assert.match(g.check(act({ do: 'click_text', text: 'Close' })), /did not ask/);
  assert.equal(new TurnGuard('please close all the other tabs').check(act({ do: 'close_tab', others: true })), null);
  assert.equal(new TurnGuard('switch to my other profile').check(act({ do: 'click_text', text: 'Open Dana profile' })), null);
  assert.equal(new TurnGuard('yes').check({ name: 'quit_app', args: {} }), null, 'a bare yes is not judged');
});

test('a simple single action allows one effect, then says stop', () => {
  assert.equal(effectLimit('click on my profile icon'), 1);
  assert.equal(effectLimit('click twice on the button'), 2);
  assert.equal(effectLimit('click the button 3 times'), 3);
  assert.equal(effectLimit('click it and then close the tab'), Infinity);
  const g = new TurnGuard('click on my profile icon');
  const c = act({ do: 'click', id: 7 });
  assert.equal(g.check(c), null);
  g.record(c, { text: 'Clicked button "Inbal"' });
  assert.match(g.check(act({ do: 'click_text', text: 'Extensions' })), /The requested click was done \(on Inbal\)\. Stop and report it; do nothing else\./);
  assert.equal(g.check(act({ do: 'read_window' })), null);
  const g2 = new TurnGuard('click twice on the plus');
  g2.record(act({ do: 'click', id: 1 }), { text: 'ok' });
  assert.equal(g2.check(act({ do: 'click', id: 1 })), null);
});

test('blank-space requests', () => {
  assert.ok(asksBlank('click anywhere on the white space'));
  assert.ok(!asksBlank('click the save button'));
  const map = shotMap([0, 30, 1440, 777], 1568, 846);
  const controls = [{ id: 1, role: 'link', label: 'Google', bounds: [600, 300, 100, 50] }];
  const empty = clickAtCheck(map, 100, 100, controls, { blank: true });
  assert.equal(empty.refuse, undefined); assert.match(empty.note, /empty spot/);
  const onLink = clickAtCheck(map, 700, 350, controls, { blank: true }); // pixel mapping lands on the link
  assert.ok(onLink.refuse === undefined || /not empty space/.test(onLink.refuse));
});

const bar = [
  { id: 5, role: 'dropdown', label: 'Extensions', bounds: [900, 60, 30, 30] },
  { id: 6, role: 'button', label: 'Inbal', bounds: [940, 60, 30, 30] },
  { id: 7, role: 'dropdown', label: 'Chrome', bounds: [970, 60, 30, 30] },
];
test('Chrome toolbar annotations and profile resolution', () => {
  assert.equal(profileButton(bar).id, 6);
  const n = toolbarNotes(bar);
  assert.equal(n.get(6), '(profile icon)'); assert.equal(n.get(7), '(Chrome menu, three dots)'); assert.equal(n.get(5), '(extensions puzzle)');
  assert.ok(asksProfileIcon('profile icon') && asksProfileIcon('my profile') && !asksProfileIcon('Profile settings'));
  assert.match(profileMixup(bar[2], bar, 'click my profile icon'), /three dots.*not the profile icon \(id 6/);
  assert.match(profileMixup(bar[0], bar, 'click my profile icon'), /Extensions/);
  assert.equal(profileMixup(bar[2], bar, 'open the menu'), null);
  assert.equal(toolbarNotes([{ id: 1, role: 'button', label: 'Back' }]).size, 0);
});

test('Chrome by bundle id, and the AX tab fallback picks inactive tabs with their Close', () => {
  assert.match(closeTabsScript('Google Chrome').join('\n'), /tell application id "com\.google\.Chrome"/);
  const ui = [
    { id: 1, role: 'radio button', label: 'Gmail', value: '1' }, { id: 2, role: 'button', label: 'Close' },
    { id: 3, role: 'radio button', label: 'YouTube', value: '0' }, { id: 4, role: 'button', label: 'Close' },
    { id: 5, role: 'radio button', label: 'Docs', value: '0' }, { id: 6, role: 'button', label: 'Close' },
  ];
  assert.equal(axTabs(ui).length, 3);
  assert.deepEqual(axOtherTabs(ui).map((t) => t.close.id), [4, 6]);
  assert.match(AUTOMATION_HELP, /Automation > Jarvis > turn on Google Chrome/);
});

test('connection_tools never tells him to stop searching for an app', async () => {
  const { createMcpTools } = await import('../mcp.mjs');
  const mcp = { has: () => true, tools: async () => [], status: () => [] };
  const T = Object.fromEntries(createMcpTools({ mcp, ask: async () => 'Allow', isYes: () => true, skipAllow: () => true, userName: 'I', checkCall: () => ({ level: 'safe' }), allowActions: () => true }).map((t) => [t.name, t]));
  assert.match(await T.connection_tools.execute({ server: 'composio', query: 'YouTube' }), /Call connect_app with app youtube/);
  assert.match(await T.connection_tools.execute({ server: 'composio', query: 'Google Drive' }), /COMPOSIO_SEARCH_TOOLS/);
});
