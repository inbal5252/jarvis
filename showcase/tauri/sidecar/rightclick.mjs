// "Ask Jarvis" in the right-click menu of every app (select text, right-click, Services). macOS runs a small Quick Action that writes the selected words
// into a folder of Jarvis's own, and Jarvis asks what to do with them. The action holds no key and uses no network, and the words are only ever
// information: nothing in them is done, he picks from fixed choices. UNVERIFIED on a real Mac: that the menu shows it without signing out once.
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export const TITLE = 'Ask Jarvis', MAX = 20_000;
const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'), HEAD = '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n';
const plist = (v) => (Array.isArray(v) ? `<array>${v.map(plist).join('')}</array>` : typeof v === 'boolean' ? `<${v}/>` : Number.isInteger(v) ? `<integer>${v}</integer>` : typeof v === 'string' ? `<string>${xml(v)}</string>` : `<dict>${Object.entries(v).map(([k, x]) => `<key>${xml(k)}</key>${plist(x)}`).join('')}</dict>`);
/** The two files of the Quick Action. box: the folder the words go to. */
export function buildAction(box) {
  if (/['\r\n]/.test(box)) throw new Error('That folder name cannot be used.');
  const cmd = `umask 077; f='${box}/'"$(/usr/bin/uuidgen)"; /usr/bin/head -c ${MAX} > "$f.part" && /bin/mv "$f.part" "$f.txt"`, id = () => randomUUID().toUpperCase();
  const kinds = { Container: 'List', Optional: true, Types: ['com.apple.cocoa.string'] };
  return { 'Info.plist': `${HEAD}${plist({ NSServices: [{ NSMenuItem: { default: TITLE }, NSMessage: 'runWorkflowAsService', NSSendTypes: ['public.utf8-plain-text'] }] })}</plist>\n`,
    'document.wflow': `${HEAD}${plist({ AMApplicationBuild: '521', AMApplicationVersion: '2.10', AMDocumentVersion: '2', actions: [{ action: { AMAccepts: kinds, AMActionVersion: '2.0.3', AMApplication: ['Automator'], AMParameterProperties: { COMMAND_STRING: {}, CheckedForUserDefaultShell: {}, inputMethod: {}, shell: {}, source: {} }, AMProvides: { Container: 'List', Types: ['com.apple.cocoa.string'] },
      ActionBundlePath: '/System/Library/Automator/Run Shell Script.action', ActionName: 'Run Shell Script', ActionParameters: { COMMAND_STRING: cmd, CheckedForUserDefaultShell: true, inputMethod: 0, shell: '/bin/bash', source: '' }, BundleIdentifier: 'com.apple.RunShellScript', CFBundleVersion: '2.0.3', CanShowSelectedItemsWhenRun: false, CanShowWhenRun: true, Category: ['AMCategoryUtilities'], 'Class Name': 'RunShellScriptAction', InputUUID: id(), Keywords: ['Shell'], OutputUUID: id(), UUID: id(), UnlocalizedApplications: ['Automator'], arguments: {}, isViewVisible: 1 }, isViewVisible: 1 }],
      connectors: {}, workflowMetaData: { serviceApplicationBundleID: '', serviceApplicationPath: '', serviceInputTypeIdentifier: 'com.apple.Automator.text', serviceOutputTypeIdentifier: 'com.apple.Automator.nothing', serviceProcessesInput: 0, workflowTypeIdentifier: 'com.apple.Automator.servicesMenu' } })}</plist>\n` };
}
export function createRightClick({ home, box, run, got, log = () => {} }) {
  const dir = path.join(home, 'Library', 'Services', `${TITLE}.workflow`); let on = false;
  const there = () => fs.stat(path.join(dir, 'Contents', 'document.wflow')).then(() => (on = true), () => (on = false));
  return { on: () => on, there,
    async add() { await fs.mkdir(box, { recursive: true, mode: 0o700 }); await fs.mkdir(path.join(dir, 'Contents'), { recursive: true }); for (const [n, t] of Object.entries(buildAction(box))) await fs.writeFile(path.join(dir, 'Contents', n), t); await run('/System/Library/CoreServices/pbs', ['-update']).catch(() => {}); on = true; log('right_click', { on }); return 'Done. Select some words in any app, right-click, then Services, then Ask Jarvis. If it is not there yet, close that app and open it again.'; },
    async drop() { await fs.rm(dir, { recursive: true, force: true }); on = false; return 'It is out of the menu.'; },
    /** Words that came in since the last look. Each file is read once and goes away. */
    async look() { if (!on) return; for (const n of (await fs.readdir(box).catch(() => [])).filter((x) => /^[\w-]+\.txt$/.test(x)).slice(0, 3)) { const f = path.join(box, n), s = await fs.lstat(f).catch(() => null), t = s?.isFile() && s.size <= MAX + 10 ? await fs.readFile(f, 'utf8').catch(() => '') : ''; await fs.rm(f, { force: true }); if (t.trim() && Date.now() - s.mtimeMs < 120_000) await got(t.trim()); } } };
}
