// Sending a finished Short to YouTube, and the small local video server the panel plays it from.
// Only shorts.mjs calls this, and only after he pressed Yes. Composio keeps the file in its own storage first (that is how its YouTube
// upload takes a file), so the video goes up in pieces through Composio's workbench. If any of that is not possible, nothing is lost:
// YouTube Studio is opened with the title and description copied, and he drags the file in.
import fs from 'node:fs/promises';
import { createReadStream, statSync } from 'node:fs';
import http from 'node:http';
import crypto from 'node:crypto';

const CHUNK = 300 * 1024;
const flat = (o) => (typeof o === 'string' ? o : JSON.stringify(o ?? '')).replace(/\\+"/g, '"').replace(/\\+n/g, '\n');

/** createPoster({ mcp, account() -> name|null, manual({ file, title, description }), log }) → post(video) */
export function createPoster({ mcp, account = () => null, manual, log = () => {} }) {
  return async function post({ file, title, description, tags, privacy }) {
    const fallback = async (why) => {
      log({ step: 'post_manual', ok: false, why });
      await manual({ file, title, description }).catch(() => {});
      return { ok: false, say: `I could not upload it myself (${why}), so nothing was posted. I opened YouTube Studio, showed you the video file and copied the title and description: press Create, Upload videos, drag the file in, paste, and choose ${privacy}.` };
    };
    let s3key;
    try {
      const bench = await mcp.tool('composio', 'COMPOSIO_REMOTE_WORKBENCH');
      const run = async (code, want) => { const out = flat(await bench.execute({ code_to_execute: code }, {})); if (!out.includes(want)) throw new Error('workbench'); return out; };
      const data = await fs.readFile(file), name = `short-${crypto.randomBytes(5).toString('hex')}.mp4`, remote = `/tmp/${name}`, sha = crypto.createHash('sha256').update(data).digest('hex');
      for (let at = 0, n = 0; at < data.length; at += CHUNK, n++) await run(`import base64\nwith open('${remote}','${n ? 'ab' : 'wb'}') as f: f.write(base64.b64decode('${data.subarray(at, at + CHUNK).toString('base64')}'))\nprint('PART_${n}_OK')`, `PART_${n}_OK`);
      const up = await run(`import hashlib, json\nassert hashlib.sha256(open('${remote}','rb').read()).hexdigest() == '${sha}'\nr, e = upload_local_file('${remote}')\nprint('S3KEY=' + str((r or {}).get('s3key') or (r or {}).get('data', {}).get('s3key')) + ' ERR=' + str(e))`, 'S3KEY=');
      s3key = /S3KEY=([\w./-]+)/.exec(up)?.[1];
      if (!s3key || s3key === 'None') throw new Error('no file key');
    } catch (e) { return fallback(e.message === 'workbench' ? 'Composio would not take the file' : 'Composio did not answer'); }
    let out;
    try {
      const t = await mcp.tool('composio', 'COMPOSIO_MULTI_EXECUTE_TOOL');
      out = flat(await t.execute({ tools: [{ tool_slug: 'YOUTUBE_UPLOAD_VIDEO', arguments: { title, description, tags, categoryId: '22', privacyStatus: privacy, videoFilePath: { name: 'short.mp4', mimetype: 'video/mp4', s3key } }, ...(account() ? { account: account() } : {}) }], sync_response_to_workbench: false }, {}));
    } catch (e) { out = flat(e?.message); }
    if (/quotaExceeded|exceeded your[^"]{0,60}quota|uploadLimitExceeded/i.test(out)) return fallback('YouTube’s daily upload limit on Composio is used up');
    if (/"successful":\s*true/.test(out) && !/"successful":\s*false/.test(out)) {
      const videoId = /"kind":\s*"youtube#video"[^}]*?"id":\s*"([\w-]{11})"/.exec(out)?.[1] ?? /"(?:videoId|video_id|id)":\s*"([\w-]{11})"/.exec(out)?.[1] ?? null;
      return { ok: true, videoId, say: `Uploaded to YouTube as ${privacy}.${videoId ? ` https://youtube.com/shorts/${videoId}` : ' Check it in YouTube Studio.'}` };
    }
    // Not clearly done: it may still have gone through, so it is never sent twice by itself.
    log({ step: 'post_unclear', ok: false });
    return { ok: false, say: 'YouTube did not confirm the upload. Look in YouTube Studio before pressing Post again, so it is not there twice.' };
  };
}

/** A player in the panel needs an address: this Mac only, a random secret in the path, finished Shorts only. */
export function createVideoServer({ file }) {
  const token = crypto.randomBytes(16).toString('hex');
  let port = null;
  const server = http.createServer((req, res) => {
    const m = new RegExp(`^/${token}/(\\w+)\\.mp4`).exec(req.url ?? ''), f = m && file(m[1]);
    let size; try { size = f ? statSync(f).size : null; } catch { size = null; }
    if (size == null) { res.writeHead(404); return res.end(); }
    const r = /bytes=(\d*)-(\d*)/.exec(req.headers.range ?? '');
    let a = 0, b = size - 1; if (r) { if (r[1]) { a = +r[1]; if (r[2]) b = Math.min(+r[2], b); } else a = Math.max(0, size - +r[2]); }
    if (a > b) { res.writeHead(416); return res.end(); }
    res.writeHead(r ? 206 : 200, { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'content-length': b - a + 1, 'cache-control': 'no-store', ...(r ? { 'content-range': `bytes ${a}-${b}/${size}` } : {}) });
    createReadStream(f, { start: a, end: b }).pipe(res);
  });
  server.listen(0, '127.0.0.1', () => { port = server.address().port; });
  server.unref();
  return { url: (id, version = 0) => (port ? `http://127.0.0.1:${port}/${token}/${id}.mp4?v=${version}` : null), close: () => server.close() };
}
