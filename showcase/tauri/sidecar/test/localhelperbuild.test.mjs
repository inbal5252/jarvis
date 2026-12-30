import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const script=fileURLToPath(new URL('../../scripts/build-local-helper.sh',import.meta.url));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'jarvis-local-build-'));
try {
  const bin=path.join(tmp,'bin'),src=path.join(tmp,'ondevice.swift'),out=path.join(tmp,'out'),cache=path.join(tmp,'cache');
  fs.mkdirSync(bin);fs.writeFileSync(src,'unchanged source');
  fs.writeFileSync(path.join(bin,'swiftc'),'#!/bin/bash\n[ -e "$HOME/compiler-missing" ] && exit 1\nfor last; do :; done\nprintf "#!/bin/bash\\necho local\\n" > "$last"\nchmod +x "$last"\n',{mode:0o755});
  const run=()=>spawnSync('/bin/bash',[script,src,out],{env:{...process.env,HOME:tmp,JARVIS_LOCAL_CACHE:cache,JARVIS_PREBUILT_LOCAL:'',PATH:bin+':'+process.env.PATH},encoding:'utf8'});
  let r=run();assert.equal(r.status,0,r.stderr);assert.ok(fs.existsSync(path.join(cache,'binary.sha256')));
  const original=fs.readFileSync(out);
  fs.writeFileSync(path.join(tmp,'compiler-missing'),'');fs.rmSync(out);
  r=run();assert.equal(r.status,0,r.stderr);assert.match(r.stdout,/verified local helper/);assert.deepEqual(fs.readFileSync(out),original);
  fs.writeFileSync(src,'changed source');r=run();assert.notEqual(r.status,0,'changed Swift never reuses an older binary');
  fs.writeFileSync(src,'unchanged source');fs.appendFileSync(path.join(cache,'jarvis-local'),'tampered');
  r=run();assert.notEqual(r.status,0,'a modified cached binary is never trusted');
  console.log('Local helper builds: verified unchanged-source fallback, changed-source and tamper refusal passed.');
} finally {fs.rmSync(tmp,{recursive:true,force:true});}
