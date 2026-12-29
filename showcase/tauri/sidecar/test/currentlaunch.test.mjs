import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

const home=await fs.mkdtemp(path.join(os.tmpdir(),'jarvis-launch-'));
const shell=await fs.readFile(new URL('../../src-tauri/src/main.rs',import.meta.url),'utf8');
assert.match(shell,/RunEvent::Reopen \{ \.\. \}[\s\S]{0,80}show_panel\(app, None, false\)/,'a macOS reopen event also raises Chat without starting a second process');
try {
  const dir=path.join(home,'Developer/roamies-src/showcase/tauri/src-tauri/target/debug');await fs.mkdir(dir,{recursive:true});
  const target=path.join(dir,'roamies');
  await fs.writeFile(target,'#!/bin/bash\ntouch "$HOME/started"\nprintf "%s\\n" "$*" >> "$HOME/launch-args"\n',{mode:0o700});
  const bin=path.join(home,'test-bin');await fs.mkdir(bin);
  await fs.writeFile(path.join(bin,'pgrep'),'#!/bin/bash\ntest -f "$HOME/started"\n',{mode:0o700});
  await fs.writeFile(path.join(bin,'open'),'#!/bin/bash\nprintf "%s\\n" "$*" >> "$HOME/opened"\nexec /bin/bash "$1"\n',{mode:0o700});
  await fs.writeFile(path.join(home,'Developer/jarvis-run.command'),'#!/bin/bash\nexec "$HOME/Developer/roamies-src/showcase/tauri/src-tauri/target/debug/roamies" --panel\n');
  const script=new URL('../../launch-current.sh',import.meta.url);
  for(let i=0;i<2;i++)execFileSync('/bin/bash',[script.pathname],{env:{...process.env,HOME:home,PATH:bin+':'+process.env.PATH}});
  assert.deepEqual((await fs.readFile(path.join(home,'launch-args'),'utf8')).trim().split('\n'),['--panel','--panel'],'first and repeated launches ask the current app to show Chat');
  assert.equal((await fs.readFile(path.join(home,'Developer/jarvis-run.log'),'utf8')).split('open current Jarvis').length-1,2,'opening appends diagnostics without erasing earlier launch evidence');
  assert.equal((await fs.readFile(path.join(home,'opened'),'utf8')).trim(),path.join(home,'Developer/jarvis-run.command'),'only a cold start uses the existing Terminal permission identity');
} finally {await fs.rm(home,{recursive:true,force:true});}
console.log('current launcher tests passed');
