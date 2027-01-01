// Writing into Google Docs for real: open the doc, wait for it, notice the sign-in page, click into the body, paste once, read back, and say
// exactly what was verified. Never a file as a stand-in. Pure flow: everything it touches is passed in, so tests use fakes.

export const DOCS_CREATE = 'https://docs.google.com/document/create';
const DOCS_URL = /^https:\/\/docs\.google\.com\/document\/[A-Za-z0-9/_\-.?=&#%]*$/;
// A document that merely has "sign in" in its name ("Sign in sheet - Google Docs") is not the sign-in page.
const SIGN_IN_RE = /sign in|sign-in|choose an account|google accounts|accounts\.google\.com/i;
const SIGN_IN = { test: (t) => SIGN_IN_RE.test(t) && !/google docs/i.test(t) };
const LOADED = /google docs|untitled document/i;

/** The Docs address to open: a new document (no argument), or the given link when it really is a Google Docs document; else null. */
export const docsTarget = (link) => (link == null || String(link).trim() === '' ? DOCS_CREATE : DOCS_URL.test(String(link).trim()) ? String(link).trim() : null);

// A request whose destination is an app or site on the screen: a background agent can only save a file, which is not what was asked.
// Only clear "write/put/type/draft ... in/into Google Docs, Word, Pages, Notes" phrasings count (and a link to a doc), never the product as a topic
// ("research Docs add-ons") or a file format ("a cover letter as a Word document", "save it to the Notes folder").
const VERB = '(?:[Ww]rite|[Ww]riting|[Pp]ut|[Tt]ype|[Tt]yping|[Dd]raft|[Dd]rafting|[Pp]aste|[Cc]ompose|[Ee]nter)';
const GAP = '[^.!?\\n]{0,80}?';
const NOT_LATER = '(?![^.!?\\n]{0,12}\\blater\\b)';
const ON_SCREEN = [
  /docs\.google\.com\/document/i,
  new RegExp(`\\b${VERB}\\b${GAP}\\b(?:in|into|on|to|inside)\\s+(?:a\\s+|an\\s+|my\\s+|the\\s+|new\\s+)*(?:google\\s+docs?|google\\s+documents?|(?:microsoft|ms)\\s+word(?!\\s+(?:docs?|documents?|files?))|textedit|notes\\s+app)\\b${NOT_LATER}`, 'i'),
  new RegExp(`\\b${VERB}\\b${GAP}\\b(?:in|into|on|to)\\s+(?:the\\s+|my\\s+|apple\\s+)?(?:Word|Pages|Notes)\\b(?!\\s+(?:docs?|documents?|files?|folders?|app\\b))${NOT_LATER}`),
  // "open Google Docs and write me an essay"
  /\bopen\s+(?:up\s+)?(?:a\s+|new\s+|google\s+)*google\s+docs?\b[^.!?\n]{0,60}\b(?:write|type|draft|put|compose)\b/i,
];
export const onScreenDestination = (text) => { const t = String(text ?? ''); return !!t && ON_SCREEN.some((re) => re.test(t)); };

// A refused on-screen request must not come straight back as a file job for the same app (the model dropped "in Google Docs" and the writer
// saved a .md, log 2026-12-17 15:50). For five minutes after a refusal, ONE follow-up brief that still names that same app is refused too; then it
// is cleared. It never touches unrelated jobs, and any user words about a file, note, folder or saving clear it. Only a time and an app are kept.
export const SCREEN_TELL = 'Not started: this goes into an app or site on the screen, and a background agent or mission can only save a file instead. Write the text yourself and use write_in_docs (Google Docs), or act_in_app for another app. If it truly cannot be done there, say so plainly now; do not save a file as a stand-in.';
const FILE_ASKED = /\b(?:files?|folders?|notes?|markdown|pdf|\.(?:md|txt|docx?|pdf)|save|saved|saving|download)\b/i;
const APPS = { docs: /\bgoogle\s+docs?\b|\bgoogle\s+documents?\b|docs\.google\.com/i, word: /\b(?:microsoft\s+|ms\s+)?word\b/i, pages: /\bpages\b/i, notes: /\bnotes(?:\s+app)?\b/i, textedit: /\btextedit\b/i };
const appOf = (t) => Object.keys(APPS).find((k) => APPS[k].test(t)) ?? null;
let last = { at: 0, app: null };
export function screenBlock(texts, now = Date.now()) {
  const all = (Array.isArray(texts) ? texts : [texts]).map((t) => String(t ?? ''));
  const hit = all.find(onScreenDestination);
  if (hit !== undefined) { last = { at: now, app: appOf(hit) }; return SCREEN_TELL; }
  if (!last.at) return null;
  const [brief = '', ...said] = all;
  if (now - last.at >= 5 * 60_000 || said.some((t) => FILE_ASKED.test(t))) { last = { at: 0, app: null }; return null; }
  if (last.app && APPS[last.app].test(brief)) { last = { at: 0, app: null }; return SCREEN_TELL; }
  return null;
}
export const resetScreenBlock = () => { last = { at: 0, app: null }; };

const nap = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * { verdict: 'verified' | 'unverified' | 'not_signed_in' | 'not_loaded' | 'refused' | 'failed', text } - `text` is the honest line for the model to relay.
 * open(url); look() -> { title }; clickBody() clicks into the page body; paste(text) -> { verdict, clip } (actions.pasteInto) or a string when it
 * was refused (private window, said no, too long...).
 */
/** How often the text is in what was read back (its first 80 letters and digits, so quotes and line breaks don't matter). */
export function timesIn(read, text) {
  const flat = (s) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''), p = flat(text).slice(0, 80);
  return p ? flat(read).split(p).length - 1 : 0;
}
// readBack() -> everything in the document (select all, copy, the clipboard put back), '' when nothing could be copied, null when it can't be tried.
export async function writeInDocs({ text, url = DOCS_CREATE, open, look, clickBody, paste, readBack = null, sleep = nap, loadMs = 20_000, every = 500, afterClickMs = 400, userName = 'the user' }) {
  // The front window may already be a Google Doc (his thesis): the new page counts only once the title CHANGES, and for a new document
  // shows "Untitled document". Otherwise nothing is pasted.
  const before = String((await look().catch(() => null))?.title ?? '');
  const fresh = url === DOCS_CREATE;
  await open(url);
  let title = '', loaded = false, signIn = false;
  for (const t0 = Date.now(); ;) {
    title = String((await look().catch(() => null))?.title ?? '');
    if (SIGN_IN.test(title)) { signIn = true; break; }
    if (LOADED.test(title) && title !== before && (!fresh || /untitled document/i.test(title))) { loaded = true; break; }
    if (Date.now() - t0 >= loadMs) break;
    await sleep(every);
  }
  if (signIn) return { verdict: 'not_signed_in', text: `Google Docs is not signed in (the window shows "${title.slice(0, 60)}"), so I wrote nothing and made no file. Tell ${userName} to sign in to Google in that browser window, then ask again.` };
  if (!loaded && LOADED.test(title)) return { verdict: 'not_loaded', text: `I could not confirm a new document: the window still shows "${title.slice(0, 60)}", which may be a different document, so I wrote nothing and made no file. Say so; offer to try again.` };
  if (!loaded) return { verdict: 'not_loaded', text: `The Google Docs page did not finish loading in ${Math.round(loadMs / 1000)} seconds (the window shows "${title.slice(0, 60)}"), so I wrote nothing and made no file. Say so; offer to try again.` };
  await clickBody();
  if (afterClickMs) await sleep(afterClickMs);
  let r = await paste(text);
  if (typeof r === 'string') return { verdict: 'refused', text: `${r} Nothing was written to the document and no file was made.` };
  const where = 'the Google Doc';
  // Docs draws its text, so nothing on the screen says whether it is there: he was told "I have typed it" over an empty page (22 Dec).
  // So everything in the document is copied and read. Not there: once more, after the page had time to settle. It is only pasted again when it is known to be missing.
  if (readBack && (r.verdict === 'unknown' || r.verdict === 'missing')) {
    let got = await readBack().catch(() => null);
    if (got != null && !timesIn(got, text)) {
      await sleep(1500); await clickBody(); if (afterClickMs) await sleep(afterClickMs);
      got = await readBack().catch(() => null);
      if (got != null && !timesIn(got, text)) { const again = await paste(text); if (typeof again !== 'string') { r = again; got = await readBack().catch(() => null); } }
    }
    if (got != null) { const n = timesIn(got, text); r = { ...r, verdict: n === 1 ? 'landed' : n > 1 ? 'duplicated' : 'absent' }; }
  }
  const body = {
    landed: ['verified', `Typed and verified in ${where}: I read the page back and the text is there.`],
    unknown: ['unverified', `Typed, not verified, in ${where}: I could not read the document back (Docs draws its text, so there is nothing to read). Ask ${userName} to look, or take_screenshot to check.`],
    missing: ['unverified', `Pasted into ${where}, but reading the page back does not show it, so it is typed, not verified. Ask ${userName} to look before saying it worked.`],
    absent: ['failed', `The text is NOT in ${where}: I pasted it twice and read the whole document back, and it is not there. The document is open. Say plainly that it did not work; never say it was typed.`],
    duplicated: ['failed', `The text now shows in ${where} more than once: it landed twice. Do not paste it again; tell ${userName}, who can undo with cmd+z.`],
    title: ['failed', `The text went into the title of ${where}, not the body. Tell ${userName}; do not paste it again.`],
    failed: ['failed', String(r.clip || 'I could not use the clipboard, so nothing was pasted.')],
  }[r.verdict] ?? ['unverified', `Pasted into ${where}; the result could not be checked: typed, not verified.`];
  return { verdict: body[0], text: `${body[1]}${r.verdict === 'failed' ? '' : r.clip ?? ''}` };
}

/** Whether the user's own words name Google Docs or a document as the place to write. "type X into the text box" does not:
 *  that goes into the focused field of the front app, never a switch to Docs. */
export const namesDocs = (text) => /\b(?:google\s*docs?|docs|gdocs?|documents?|doc)\b|docs\.google\.com/i.test(String(text ?? ''));
/** What write_in_docs answers (and does nothing) when the user's words did not name Docs. */
export const DOCS_NOT_NAMED = 'Nothing was opened or written: the user did not name Google Docs or a document, so this is not a Docs job. For "type … into the text box/field" with no app named, type into the focused text field of the front app (act_in_app on the front window, a type step), without switching apps. If you cannot confirm which field has focus, say so and ask; do not open another app or page.';

// 1 Jan: a rename typed into the document body and asked twice. These words mean the title, never the body.
const RENAME = /\brename\b|\bchange (?:the |its |my )?(?:title|name) of\b|\b(?:name|call|title) (?:it|this|the (?:doc|document|sheet|spreadsheet|presentation|file))\b/i;
const NAMED_DOC = /\b(?:name (?:this|the|it|a new)|document.*(?:called|name))\b/i;
const WRITING = /\b(?:write|essay|letter|story|draft|compose|about)\b/i;
export const wantsRename = (words) => { const w = String(words ?? ''); return RENAME.test(w) || (NAMED_DOC.test(w) && !WRITING.test(w)); };
