// What is worth a phone call by itself: his channel passes a round number, one of his videos takes off, or YouTube writes about a strike, a claim or
// monetization. All decided by code from real numbers and from the sender's address, never by a model. Each thing is told once.
import { composioRead, quotaIn } from './composio.mjs';
import { channelVideos } from './channels.mjs';
import { mailsOf } from './inbox.mjs';
import { clip } from './phrases.mjs';

export const EVERY = 3 * 36e5, HIT = 3, MIN_VIEWS = 500;
const STEPS = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 1e4, 25e3, 5e4, 1e5, 25e4, 5e5, 1e6], VIEWS = [1000, 1e4, 5e4, 1e5, 5e5, 1e6, 5e6, 1e7, 5e7, 1e8];
const items = (d) => { for (const x of [d, d?.response_data, d?.data]) if (Array.isArray(x?.items)) return x.items; return []; };
const n = (v) => Math.round(v).toLocaleString('en-US');
/** The highest step passed between two numbers, or null. */
export const passed = (was, is, steps = STEPS) => (Number.isFinite(was) && Number.isFinite(is) ? steps.filter((s) => was < s && is >= s).at(-1) ?? null : null);
export const WARN_QUERY = 'from:youtube.com newer_than:2d';
const WARN = /\b(?:strike|copyright|community guidelines|monet[iz]+[sz]?ation|partner program|removed|taken down|age.restricted|suspend|terminat|violat)\w*/i;

/** load() → { subs, views, told: [] } or null, save(o), mcp, gmail() → bool, tell({ id, title, body, line, url }) */
export function createBigNews({ load, save, mcp, gmail = () => false, tell, log = () => {}, now = Date.now, read = composioRead }) {
  let running = false;
  async function check() {
    if (running) return []; running = true; const out = [];
    try {
      const d = load() ?? {}, first = d.seen !== true, told = new Set(d.told ?? []), next = { ...d, at: now(), again: false }, add = (x) => { if (told.has(x.id)) return; told.add(x.id); out.push(x); };
      try {
        const me = items(await read(mcp, 'YOUTUBE_GET_CHANNEL_STATISTICS', { mine: true, part: 'snippet,statistics' }))[0];
        if (me?.id) {
          const st = me.statistics ?? {}, subs = st.hiddenSubscriberCount ? NaN : Number(st.subscriberCount), views = Number(st.viewCount), name = clip(me.snippet?.title ?? 'your channel', 40);
          const s = passed(d.subs, subs), v = passed(d.views, views, VIEWS);
          if (s) add({ id: `subs:${s}`, title: `${n(s)} subscribers`, body: `${name} just passed ${n(s)} subscribers.`, line: `Good news: his channel ${name} just passed ${n(s)} subscribers. It has ${n(subs)} now.` });
          if (v) add({ id: `views:${v}`, title: `${n(v)} views`, body: `${name} just passed ${n(v)} views in total.`, line: `Good news: his channel ${name} just passed ${n(v)} views in total.` });
          if (Number.isFinite(subs)) next.subs = Math.max(subs, d.subs ?? 0); if (Number.isFinite(views)) next.views = Math.max(views, d.views ?? 0);
          for (const x of (await channelVideos(mcp, { id: me.id, name }, { read, now: now() })).filter((y) => y.times >= HIT && y.views >= MIN_VIEWS && y.days <= 14)) {
            if (first) { told.add(`hit:${x.id}`); continue; } // the first look only learns what is already known to him
            add({ id: `hit:${x.id}`, title: 'Your video took off', body: `“${x.title}” has ${n(x.views)} views, ${x.times.toFixed(1)} times your usual.`, line: `His video "${x.title}" took off: ${n(x.views)} views, ${x.times.toFixed(1)} times his usual.`, url: `https://www.youtube.com/watch?v=${x.id}` });
          }
          next.seen = true;
        }
      } catch (e) { const q = quotaIn(e?.message); next.again = !q; log('big_news', { error: q ? 'quota' : 'channel', why: clip(String(e?.message ?? e), 100) }); }
      if (gmail()) try {
        for (const m of mailsOf(await read(mcp, 'GMAIL_FETCH_EMAILS', { query: WARN_QUERY, max_results: 10, include_payload: false, verbose: true }))) {
          if (!/@(?:[\w-]+\.)*youtube\.com$/.test(m.address) || !WARN.test(m.subject)) continue;
          add({ id: `mail:${m.id}`, title: 'YouTube wrote to you', body: clip(m.subject, 140), line: `YouTube sent him an email he should read. The subject is: ${JSON.stringify(clip(m.subject, 140))}. Say it may be important, and that he should open it himself in Gmail or YouTube Studio.` });
        }
      } catch (e) { next.again = true; log('big_news', { error: 'mail', why: clip(String(e?.message ?? e), 100) }); }
      await save({ ...next, told: [...told].slice(-200) }); log('big_news', { found: out.length }); for (const x of out) tell(x); return out;
    } finally { running = false; }
  }
  return { check, async tick() { const h = new Date(now()).getHours(); if (h < 8 || h >= 22 || now() - (load()?.at ?? 0) < (load()?.again ? 30 * 60_000 : EVERY)) return; await check(); } };
}
