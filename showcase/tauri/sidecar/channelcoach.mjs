// The channel coach: one or two sentences for the morning briefing, made by code from his own YouTube numbers (which Short is
// taking off, and what to make next), and reply drafts for new comments that wait on the Content screen. A reply is only sent
// when he presses Send and then Yes.
import { composioRead, quotaIn } from './composio.mjs';
import { commentsPrompt } from './channels.mjs';
import { jsonIn, clip } from './phrases.mjs';

export const NO_NUMBERS = 'YouTube numbers aren’t available this morning.';
const HOUR = 36e5, DAY = 864e5, YES_FOR = 5 * 60_000;
const items = (d) => { for (const x of [d, d?.response_data, d?.data, d?.response]) if (Array.isArray(x?.items)) return x.items; return Array.isArray(d) ? d : []; };
const median = (xs) => { const s = [...xs].sort((a, b) => a - b), k = s.length >> 1; return s.length ? (s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2) : 0; };
const count = (v) => Math.round(v).toLocaleString('en-US');
export const seconds = (iso) => { const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(String(iso ?? '')); return m ? (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0) : null; };
const vid = (v) => v?.snippet?.resourceId?.videoId ?? v?.contentDetails?.videoId ?? v?.id?.videoId ?? (typeof v?.id === 'string' && v.id.length === 11 ? v.id : null);

/** videos: [{ id, title, views, at }]; snaps: { id: views when about 2 days old }. → { rising, next } as sentences (either may be null). */
export function insight(videos, snaps, { now = Date.now(), series = [], mine = [] } = {}) {
  const age = (v) => (now - v.at) / HOUR;
  let rising = null;
  const fresh = videos.filter((v) => age(v) <= 60 && v.views > 0).sort((a, b) => b.views - a.views)[0];
  if (fresh) {
    const early = Object.entries(snaps).filter(([id]) => id !== fresh.id).map(([, n]) => n);
    const usual = early.length >= 4 ? median(early) : median(videos.filter((v) => age(v) > 7 * 24).map((v) => v.views));
    const what = early.length >= 4 ? 'your usual first two days' : 'what your older videos usually reach in all';
    if (usual > 0 && fresh.views >= 1.3 * usual) rising = `“${fresh.title}” is taking off: ${count(fresh.views)} views in ${Math.max(1, Math.round(age(fresh)))} hours, ${(fresh.views / usual).toFixed(1)} times ${what}.`;
  }
  const seriesOf = (v) => mine.find((m) => m.videoId === v.id)?.series ?? series.find((s) => v.title.toLowerCase().includes(s.name.toLowerCase()))?.name ?? null;
  const settled = videos.filter((v) => age(v) >= 48);
  let next = null;
  if (settled.length >= 3) {
    const by = new Map(); for (const v of settled) { const s = seriesOf(v); if (s) by.set(s, [...(by.get(s) ?? []), v.views]); }
    const best = [...by].filter(([, x]) => x.length >= 2).map(([name, x]) => ({ name, m: median(x) })).sort((a, b) => b.m - a.m)[0], top = [...settled].sort((a, b) => b.views - a.views)[0];
    if (best && best.m > median(settled.map((v) => v.views))) next = `For the next Short, do another episode of ${best.name}: it usually gets ${count(best.m)} views, your best series.`;
    else if (top) next = `For the next Short, try another one like “${top.title}”, your best recent video with ${count(top.views)} views.`;
  }
  return { rising, next };
}

/** createChannelCoach({ mcp, ask, load, save, who, series(), mine(), read, now, log, changed, account() }) */
export function createChannelCoach({ mcp, ask, load, save, who = () => 'the user', series = () => [], mine = () => [], read = composioRead, now = Date.now, log = () => {}, changed = () => {}, account = () => null }) {
  const get = () => { const d = load(); d.snaps ??= {}; d.drafts ??= []; return d; };
  let confirm = null, sending = false;

  async function numbers(me) {
    const ids = items(await read(mcp, 'YOUTUBE_LIST_CHANNEL_VIDEOS', { channelId: me, maxResults: 20 })).map(vid).filter(Boolean); if (!ids.length) return [];
    return items(await read(mcp, 'YOUTUBE_GET_VIDEO_DETAILS_BATCH', { id: ids, parts: ['snippet', 'statistics', 'contentDetails'] }))
      .map((x) => ({ id: String(x.id), title: clip(x.snippet?.title ?? '', 80), views: Number(x.statistics?.viewCount) || 0, at: Date.parse(x.snippet?.publishedAt ?? '') || 0, secs: seconds(x.contentDetails?.duration) }))
      .filter((v) => v.at && (v.secs == null || v.secs <= 180));
  }
  async function comments(me, videos) {
    const d = get(), since = Math.max(d.lastLook ?? 0, now() - DAY), titles = new Map(videos.map((v) => [v.id, v.title]));
    const rows = items(await read(mcp, 'YOUTUBE_LIST_COMMENT_THREADS2', { part: 'snippet', order: 'time', maxResults: 40, textFormat: 'plainText', allThreadsRelatedToChannelId: me }))
      .map((x) => { const c = x.snippet?.topLevelComment, s = c?.snippet ?? {}; return { id: c?.id ?? x.id, who: clip(s.authorDisplayName ?? 'a viewer', 30), mine: s.authorChannelId?.value === me, text: clip(s.textDisplay ?? s.textOriginal ?? '', 300), video: clip(titles.get(x.snippet?.videoId) ?? 'a video', 50), at: Date.parse(s.publishedAt ?? '') || 0, answered: Number(x.snippet?.totalReplyCount) || 0 }; })
      .filter((c) => c.id && c.text && !c.mine && !c.answered && c.at > since);
    if (rows.length) {
      const j = jsonIn(await ask(commentsPrompt(who()), rows.slice(0, 20).map((c, i) => `${i + 1} | ${c.video} | ${c.who} | ${c.text}`).join('\n')).catch(() => ''));
      const made = (Array.isArray(j?.replies) ? j.replies : []).map((r) => ({ to: rows[Number(r?.n) - 1], text: clip(r?.text ?? '', 300) })).filter((r) => r.to && r.text).slice(0, 3);
      if (made.length) d.drafts = [...made.map((r) => ({ id: r.to.id, who: r.to.who, comment: r.to.text, video: r.to.video, reply: r.text })), ...d.drafts.filter((x) => !made.some((r) => r.to.id === x.id))].slice(0, 6);
    }
    return rows.length;
  }

  /** For the briefing: a sentence or two, the "not available" line, or null when YouTube is not connected. */
  async function brief() {
    const t = now();
    try {
      const me = items(await read(mcp, 'YOUTUBE_GET_CHANNEL_STATISTICS', { mine: true, part: 'snippet,statistics' }))[0]?.id; if (!me) return null;
      const videos = await numbers(me), d = get();
      for (const v of videos) { const h = (now() - v.at) / HOUR; if (h >= 36 && h <= 60) d.snaps[v.id] = v.views; }
      d.snaps = Object.fromEntries(Object.entries(d.snaps).slice(-30));
      const i = insight(videos, d.snaps, { now: now(), series: series(), mine: mine() });
      const n = await comments(me, videos).catch((e) => { if (quotaIn(e?.message)) throw e; return 0; }); // comments may be switched off
      d.lastLook = now(); await save(d); changed(); log({ step: 'coach', ms: now() - t, ok: true });
      const drafts = n && d.drafts.length;
      return [i.rising, i.next, n ? `${n} new comment${n === 1 ? '' : 's'} since yesterday${drafts ? '; reply drafts wait on the Content screen' : ''}.` : ''].filter(Boolean).join(' ') || null;
    } catch (e) {
      log({ step: 'coach', ms: now() - t, ok: false });
      return quotaIn(e?.message) ? NO_NUMBERS : /connect|auth|account/i.test(String(e?.message)) ? null : NO_NUMBERS;
    }
  }

  function cards() {
    const d = get(); if (!d.drafts.length) return [];
    const out = [{ title: 'New comments', zone: 'main', aside: `${d.drafts.length} draft${d.drafts.length === 1 ? '' : 's'}`, lines: d.drafts.map((x) => ({ text: `${x.who}: ${x.comment}`, sub: `My draft: ${x.reply}`, acts: [{ label: 'Send…', do: `reply:${x.id}` }], off: `replyskip:${x.id}` })), note: 'Nothing is sent until you press Send and then Yes.' }];
    const c = confirm && now() - confirm.at <= YES_FOR ? d.drafts.find((x) => x.id === confirm.id) : null;
    if (c) out.unshift({ title: 'Send this reply?', zone: 'main', tone: 'lit', note: `To ${c.who} on “${c.video}”, from your channel, for everyone to see: “${c.reply}”`, buttons: [{ label: 'Yes, send it', do: 'replyyes' }, { label: 'No', do: 'replyno' }] });
    return out;
  }
  async function act(what) {
    const [k, id] = String(what).split(/:(.*)/s), d = get();
    if (k === 'reply') { if (!d.drafts.some((x) => x.id === id)) return null; confirm = { id, at: now() }; changed(); return null; }
    if (k === 'replyno') { confirm = null; changed(); return 'Not sent.'; }
    if (k === 'replyskip') { d.drafts = d.drafts.filter((x) => x.id !== id); await save(d); changed(); return null; }
    if (k !== 'replyyes') return null;
    const c = confirm; confirm = null; const x = c && now() - c.at <= YES_FOR ? d.drafts.find((y) => y.id === c.id) : null;
    if (!x || sending) { changed(); return 'Press Send on a reply first.'; }
    sending = true;
    try {
      const t = await mcp.tool('composio', 'COMPOSIO_MULTI_EXECUTE_TOOL');
      let out; try { out = await t.execute({ tools: [{ tool_slug: 'YOUTUBE_CREATE_COMMENT_REPLY', arguments: { parentId: x.id, textOriginal: x.reply }, ...(account() ? { account: account() } : {}) }], sync_response_to_workbench: false }, {}); } catch (e) { out = String(e?.message); }
      const s = (typeof out === 'string' ? out : JSON.stringify(out)).replace(/\\+"/g, '"');
      if (!/"successful":\s*true/.test(s) || /"successful":\s*false/.test(s)) return quotaIn(s) ? 'YouTube’s daily limit is used up, so it was not sent. The draft stays.' : 'YouTube did not confirm the reply. Check the video before sending again.';
      d.drafts = d.drafts.filter((y) => y !== x); await save(d); return 'Reply sent.';
    } finally { sending = false; changed(); }
  }
  return { brief, cards, act };
}
