// The Mac-side parts that workplace.mjs, productbuilder.mjs and the night shift need from outside (kept out of sidekick.mjs).
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';

const CLI = ['/Applications/Tailscale.app/Contents/MacOS/Tailscale', '/usr/local/bin/tailscale', '/opt/homebrew/bin/tailscale'];
/** tailscale …: → { ok, out, all }. A command that waits for him (Funnel not switched on) is cut off, keeping what it printed. */
export const tailscaleRun = (args) => new Promise((res) => {
  const bin = CLI.find((p) => existsSync(p)); if (!bin) return res({ ok: false, out: '', all: 'Tailscale is not installed.' });
  execFile(bin, args, { timeout: 15_000, env: { ...process.env, TAILSCALE_BE_CLI: '1' } }, (e, out, err) => res({ ok: !e, out: `${out ?? ''}`, all: `${out ?? ''}\n${err ?? ''}` }));
});

/** Jarvis's computer: the settings screen and the Connect row. d: workplace, ask, say(line), copy(text), script: path of server-setup.sh, changed() */
export function createComputerSettings({ workplace, ask, say, copy, script, changed = () => {} }) {
  let working = false;
  return async function computer(what = 'setup') {
    if (working) return; working = true;
    try {
      if (what === 'test') return say(await workplace.say());
      if (what === 'remove') return say(await workplace.configure('off'));
      if (what === 'copy') { await copy(await fs.readFile(script, 'utf8')); return say('The server setup is copied. Paste it into the server’s terminal once and press Return.'); }
      const address = await ask({ prompt: 'The Tailscale name or address of Jarvis’s computer (user@name if the user is not ubuntu)', placeholder: 'jarvis-server' });
      if (!String(address ?? '').trim()) return;
      const key = await ask({ prompt: 'Where is the SSH key file for it on this Mac?', placeholder: '~/.ssh/jarvis' });
      if (!String(key ?? '').trim()) return;
      return say(await workplace.configure(address, key));
    } catch (e) { return say(`I could not do that: ${String(e?.message ?? e).slice(0, 120)}`); } finally { working = false; changed(); }
  };
}
export const COMPUTER_ROW = { unset: ['off', 'Not set up.', 'Optional: a free server does the long jobs, so this Mac stays free.'], down: ['bad', 'Not answering.', 'Check the server is on and Tailscale is connected on both.'], nonode: ['bad', 'It answers but is not ready.', 'Run the server setup on it once.'] };
