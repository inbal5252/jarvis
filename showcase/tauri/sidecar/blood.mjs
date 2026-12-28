// Disposable background reader. No network, user profile, browser bridge, shell or host files.
// Only the parent may fetch a checked public page. Its contents are never instructions.
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { checkFetch } from './safety.mjs';
import { readPage } from './pagewatch.mjs';
import { clip } from './phrases.mjs';

const binary=fileURLToPath(new URL('./blood-browser',import.meta.url));
const pinned='99c524a7a932ea9b488ee0bec560ad8a389326d085e4774e954b72915f71bd84';
const policy=`(version 1)
(deny default)
(allow process-exec (literal (param "BIN")))
(allow file-read* file-map-executable (literal (param "BIN")) (subpath "/usr/lib") (subpath "/System/Library") (subpath "/System/Volumes/Preboot/Cryptexes/OS"))
(allow file-read* (literal "/dev/null") (literal "/dev/urandom") (literal "/dev/random") (literal "/"))
(allow sysctl-read)
(allow file-read* file-write* (subpath (param "TMP")))`;

export async function bloodText(html, signal, bin=binary) {
  const bytes=await fs.readFile(bin);
  if(createHash('sha256').update(bytes).digest('hex')!==pinned) throw Error('Browser version mismatch');
  const dir=await fs.mkdtemp('/private/tmp/jarvis-reader-');
  try {
    const exe=path.join(dir,'reader');
    await fs.writeFile(exe,bytes,{flag:'wx',mode:0o700});
    const args=['-D','BIN='+exe,'-D','TMP='+dir,'-p',policy,exe,'text','--html',html.replaceAll('\0','').slice(0,44000)];
    const {stdout}=await promisify(execFile)('/usr/bin/sandbox-exec',args,{cwd:dir,env:{HOME:dir,TMPDIR:dir,PATH:'/usr/bin:/bin'},signal,timeout:8000,maxBuffer:300000});
    return clip(stdout,1800);
  } finally {await fs.rm(dir,{recursive:true,force:true});}
}
export async function backgroundRead(url,signal) {
  const check=async s=>{
    const u=new URL(s);
    if(u.protocol!=='https:' || u.port || u.search || u.username || u.password || u.hash || /(?:login|signin|sign-in|oauth|logout|account|checkout)/i.test(u.pathname))
      throw Error('Public HTTPS pages only');
    return checkFetch(u.href);
  };
  const {html}=await readPage(url,{check,fetch:(u,o)=>fetch(u,{...o,credentials:'omit',signal:AbortSignal.any([signal,o.signal])})});
  return await bloodText(html,signal) || 'No readable text in the public page.';
}
