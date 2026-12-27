// What a night job leaves behind: a real report in ~/Developer/Reports, a short version, and one or two past-tense sentences for the morning.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { shortTopic } from './didlines.mjs';

export const reportsDir = (home = os.homedir()) => path.join(home, 'Developer', 'Reports');
const RESEARCH = /^(?:research|find|look|compare|check|collect|study|analy[sz]e|learn|get|gather|review|figure)\b/i;
const BUILD = /^(?:build|make|create|design|code|fix|improve|test|generate)\b/i;
const IDEAS = /\b(?:business|startup|side.?income|money.?making)\b/i;

/** What the helper is told on top of the job itself. */
export function reportRules(text) {
  return [
    'Write two files. files/report.md: the full result, easy to read, with headings. files/short.md: one or two sentences, past tense, first person, starting with "I researched" or "I built", with the most important finding.',
    RESEARCH.test(text) ? 'This is research: compare the options side by side in a table, and put a link to the source after every fact and number. Never invent a source or a number; say what you could not confirm.' : '',
    IDEAS.test(text) ? 'These are ideas for a small business of 3 friends with little money who want income within about 3 months. Rank them in one table by: cost to start, time to first income, and fit for 3 friends with little money. Say why the top one is first and its first three steps.' : '',
    BUILD.test(text) ? 'Put what you build in files/ as well, self-contained, and say in report.md how to open it.' : '',
    'Save report.md early and keep improving it, so that something is there if you are stopped.',
  ].filter(Boolean).join(' ');
}

const firstSentences = (t, n = 2) => (String(t).replace(/^#+.*$/gm, '').replace(/\s+/g, ' ').trim().match(/.+?[.!?](?=\s|$)/g) ?? [String(t).trim()]).slice(0, n).map((s) => s.trim()).join(' ').slice(0, 320);
const read = (f) => fs.readFile(f, 'utf8').catch(() => '');

/** job: { text }, dir: the helper's folder, state: 'done'|'late'|'failed'|'needs' → { file, shortFile, short } (file null when there is nothing). */
export async function collectReport({ job, dir, outcome = '', state = 'done', home = os.homedir(), now = Date.now() }) {
  const topic = shortTopic(job.text) || 'your job', safe = topic.replace(/[\\/:*?"<>|\n]+/g, ' ').replace(/^\.+/, '').trim().slice(0, 60) || 'job';
  const from = dir ? path.join(dir, 'files') : null, names = from ? await fs.readdir(from).catch(() => []) : [];
  const main = names.includes('report.md') ? 'report.md' : names.find((n) => /\.(?:md|txt)$/i.test(n) && n !== 'short.md');
  const body = main ? await read(path.join(from, main)) : '';
  const extra = names.filter((n) => n !== main && n !== 'short.md');
  const verb = BUILD.test(job.text) ? 'built' : RESEARCH.test(job.text) ? 'researched' : 'worked on';
  let short = firstSentences(names.includes('short.md') ? await read(path.join(from, 'short.md')) : '');
  if (state !== 'done') short = body || extra.length ? `I got only part of the way with ${topic}; what I have is in the report.` : `I could not get anywhere with ${topic}${outcome ? `: ${outcome.replace(/[.\s]+$/, '')}` : ''}.`;
  else if (!/^I\b/.test(short)) short = `I ${verb} ${topic}. ${short || firstSentences(outcome, 1)}`.trim();
  if (!body && !extra.length) return { file: null, shortFile: null, short };
  const unsourced = verb === 'researched' && !/https?:\/\//.test(body);
  if (unsourced) short = `${short} It names no sources, so check it before you rely on it.`;
  const base = reportsDir(home); await fs.mkdir(base, { recursive: true });
  const day = new Date(now).toLocaleDateString('en-CA'); let name = `${day} ${safe}`;
  for (let i = 2; await fs.stat(path.join(base, `${name}.md`)).catch(() => null); i++) name = `${day} ${safe} ${i}`;
  const file = path.join(base, `${name}.md`), shortFile = path.join(base, `${name} (short).md`);
  let more = '';
  if (extra.length) { const to = path.join(base, `${name} files`); await fs.cp(from, to, { recursive: true, filter: async (s) => !(await fs.lstat(s)).isSymbolicLink() }); more = `\n\nWhat I made: ${to}\n`; }
  await fs.writeFile(file, `${state === 'done' ? '' : '> Not finished: this is what I got to.\n\n'}${unsourced ? '> No sources are given. Check before relying on it.\n\n' : ''}${body || `# ${topic}\n\n${outcome}`}${more}`);
  await fs.writeFile(shortFile, `${short}\n\nFull report: ${file}\n`);
  return { file, shortFile, short };
}

/** The morning report's "Open report" link on the phone: /report/<n>, as plain text, for a paired phone only. → true when it was ours. */
export async function serveReport(req, res, p, ok, jobs) {
  const m = /^\/report\/(\d)$/.exec(p); if (!m) return false;
  const f = ok ? jobs?.[Number(m[1])]?.report : null, text = f ? await read(f) : '';
  res.writeHead(text ? 200 : 404, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(text || (ok ? 'There is no report here.' : 'Open this from the Jarvis app on a paired phone.')); return true;
}
