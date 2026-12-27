// How is this Mac doing? Reads what macOS already knows (disk, memory, battery, busy apps, backups, protection) and says what matters, with one fix each.
// Only looks: nothing is changed, closed or deleted. Installing an app goes through Homebrew and always asks first.
const GB = 1e9, num = (s) => Number(String(s ?? '').replace(/[^\d.]/g, '')) || 0;

/** Pure: the commands' output → [{ id, state: 'ok'|'warn'|'bad', text, fix }] */
export function readHealth(o, now = Date.now()) {
  const out = [], add = (id, state, text, fix = '') => out.push({ id, state, text, fix });
  const df = String(o.df ?? '').trim().split('\n').at(-1)?.split(/\s+/) ?? [], free = num(df[3]) * 1024, size = num(df[1]) * 1024;
  if (size) { const g = Math.round(free / GB); add('disk', free < 10 * GB ? 'bad' : free < 25 * GB ? 'warn' : 'ok', `${g} GB free of ${Math.round(size / GB)} GB.`, free < 25 * GB ? 'Open System Settings, General, Storage, and empty the Trash.' : ''); }
  const pct = /free percentage:\s*(\d+)%/i.exec(o.memory ?? ''), swap = /used = ([\d.]+)([MG])/.exec(o.swap ?? ''), sw = swap ? num(swap[1]) * (swap[2] === 'G' ? 1 : 1 / 1024) : 0;
  if (pct) add('memory', +pct[1] < 10 ? 'bad' : +pct[1] < 25 || sw > 6 ? 'warn' : 'ok', `${pct[1]}% of the memory is free${sw >= 1 ? `, and ${sw.toFixed(1)} GB had to move to the disk` : ''}.`, +pct[1] < 25 || sw > 6 ? 'Close apps you are not using, or restart the Mac.' : '');
  const busy = String(o.ps ?? '').trim().split('\n').slice(1).map((l) => /^\s*([\d.]+)\s+([\d.]+)\s+(.+)$/.exec(l)).filter(Boolean).map((m) => ({ cpu: +m[1], mem: +m[2], name: m[3].trim() }));
  const hot = busy.filter((x) => x.cpu > 80 && !/kernel_task|WindowServer/.test(x.name)).slice(0, 2); if (busy.length) add('cpu', hot.length ? 'warn' : 'ok', hot.length ? `${hot.map((x) => `${x.name} (${Math.round(x.cpu)}%)`).join(' and ')} ${hot.length > 1 ? 'are' : 'is'} working hard.` : 'Nothing is using too much power.', hot.length ? `If you don't need ${hot[0].name}, quit it.` : '');
  const b = /(\d+)%;\s*(\w[\w ]*)/.exec(o.battery ?? ''); if (b) add('battery', +b[1] < 15 && /discharg/i.test(b[2]) ? 'warn' : 'ok', `Battery ${b[1]}%, ${/discharg/i.test(b[2]) ? 'not charging' : 'plugged in'}.`, +b[1] < 15 && /discharg/i.test(b[2]) ? 'Plug it in.' : '');
  const up = /up\s+(\d+)\s+days?/.exec(o.uptime ?? ''); if (up && +up[1] > 14) add('uptime', 'warn', `Not restarted for ${up[1]} days.`, 'Restart it when it suits you.');
  const bk = /(\d{4})-(\d\d)-(\d\d)-\d{6}/.exec(o.backup ?? ''); if (o.backup != null) { const days = bk ? Math.floor((now - new Date(+bk[1], bk[2] - 1, +bk[3])) / 864e5) : null; add('backup', days == null || days > 30 ? 'warn' : 'ok', days == null ? 'I see no Time Machine backup.' : `Last backup ${days < 1 ? 'today' : `${days} days ago`}.`, days == null || days > 30 ? 'Connect a disk, then System Settings, General, Time Machine.' : ''); }
  if (/FileVault is Off/i.test(o.filevault ?? '')) add('filevault', 'warn', 'The disk is not encrypted.', 'System Settings, Privacy & Security, FileVault, Turn On.'); else if (/is On/i.test(o.filevault ?? '')) add('filevault', 'ok', 'The disk is encrypted.');
  if (/disabled|State = 0/i.test(o.firewall ?? '')) add('firewall', 'warn', 'The firewall is off.', 'System Settings, Network, Firewall, on.'); else if (/enabled/i.test(o.firewall ?? '')) add('firewall', 'ok', 'The firewall is on.');
  if (/status: disabled/i.test(o.sip ?? '')) add('sip', 'bad', 'macOS’s own protection (SIP) is off.', 'Ask me how to turn it back on.');
  const upd = num(o.updates); if (upd > 0) add('updates', 'warn', `${upd} macOS update${upd === 1 ? '' : 's'} waiting.`, 'System Settings, General, Software Update.');
  return out;
}
export const LOOKS = { df: ['/bin/df', ['-k', '/System/Volumes/Data']], memory: ['/usr/bin/memory_pressure', ['-Q']], swap: ['/usr/sbin/sysctl', ['vm.swapusage']], ps: ['/bin/ps', ['-Aceo', 'pcpu,pmem,comm', '-r']], battery: ['/usr/bin/pmset', ['-g', 'batt']], uptime: ['/usr/bin/uptime', []], backup: ['/usr/bin/tmutil', ['latestbackup']],
  filevault: ['/usr/bin/fdesetup', ['status']], firewall: ['/usr/libexec/ApplicationFirewall/socketfilterfw', ['--getglobalstate']], sip: ['/usr/bin/csrutil', ['status']], updates: ['/usr/bin/defaults', ['read', '/Library/Preferences/com.apple.SoftwareUpdate', 'LastUpdatesAvailable']] };
export async function checkMac(run, now = Date.now()) {
  const got = Object.fromEntries(await Promise.all(Object.entries(LOOKS).map(async ([k, [cmd, args]]) => { const r = await run(cmd, args, { timeout: 12_000 }); return [k, r.ok ? r.out : k === 'backup' ? '' : null]; })));
  return readHealth(got, now);
}
export function healthLine(rows) {
  const bad = rows.filter((r) => r.state !== 'ok').sort((a, b) => (a.state === 'bad' ? 0 : 1) - (b.state === 'bad' ? 0 : 1)); if (!rows.length) return 'I could not read how this Mac is doing.';
  return bad.length ? `${bad.length === 1 ? 'One thing needs' : `${bad.length} things need`} you. ${bad.slice(0, 3).map((r) => `${r.text} ${r.fix}`.trim()).join(' ')}` : 'Your Mac is fine. ' + rows.filter((r) => ['disk', 'memory'].includes(r.id)).map((r) => r.text).join(' ');
}

const BREW = ['/opt/homebrew/bin/brew', '/usr/local/bin/brew'], NAME = /^[a-z0-9][a-z0-9@+._-]{0,60}$/;
/** Installs one app through Homebrew, after his yes to exactly that app. there(path) → exists; yes(question) → boolean */
export async function installApp(what, { run, there, yes }) {
  const brew = BREW.find(there); if (!brew) return 'I install apps through Homebrew, and it is not on this Mac. Open brew.sh, copy the line there into Terminal, press Return and follow it. Then ask me again.';
  const q = String(what).toLowerCase().trim().replace(/\s+/g, '-').replace(/[^a-z0-9@+._-]/g, ''); if (!NAME.test(q)) return 'Tell me the name of the app.';
  let hit = null;
  for (const flag of ['--cask', '--formula']) { const r = await run(brew, ['info', flag, '--json=v2', q], { timeout: 40_000 }); if (!r.ok) continue; try { const j = JSON.parse(r.out), x = j.casks?.[0] ?? j.formulae?.[0]; if (x) { hit = { flag, id: x.token ?? x.name, name: [].concat(x.name ?? q)[0], desc: x.desc ?? '', home: x.homepage ?? '', have: !!(x.installed?.length ?? x.installed) }; break; } } catch { /* the other kind */ } }
  if (!hit) return `Homebrew has nothing called “${what}”. Check the name, or get it from its own site.`; if (hit.have) return `${hit.name} is already installed.`; if (!NAME.test(hit.id)) return 'I could not read that app’s name safely, so I left it.';
  if (!await yes(`Install ${hit.name}? ${hit.desc}${hit.home ? ` (${hit.home})` : ''}`)) return 'Fine, I did not install it.';
  const r = await run(brew, ['install', hit.flag, hit.id], { timeout: 15 * 60_000 }); return r.ok ? `${hit.name} is installed.` : `${hit.name} did not install: ${String(r.err || r.out).trim().split('\n').at(-1).slice(0, 140)}`;
}
