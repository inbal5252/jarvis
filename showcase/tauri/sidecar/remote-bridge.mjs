// Runs on Jarvis's computer (workplace.mjs copies it there): starts one helper and passes its messages over the SSH connection, one JSON per line.
// Sign-ins stay on the Mac: a key the helper needs is asked for over this connection and only ever held in memory. The connection ends → the helper ends.
import { fork } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

let child = null;
const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  let m; try { m = JSON.parse(line); } catch { return; }
  if (child) { if (child.connected) child.send(m); return; }
  child = fork(fileURLToPath(new URL('./agentrun.mjs', import.meta.url)), [], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'], serialization: 'advanced', env: { ...process.env, ...(m.env ?? {}) } });
  child.on('message', (x) => process.stdout.write(`@J${JSON.stringify(x)}\n`));
  child.on('close', (code) => process.stdout.write('', () => process.exit(code ?? 1)));
  child.send(m.msg);
});
rl.on('close', () => { child?.kill(); setTimeout(() => process.exit(1), 2000).unref(); if (!child) process.exit(0); });
