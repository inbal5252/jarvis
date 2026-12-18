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

// A refused on-screen request must not come back as a file job a moment later: the model dropped "in Google Docs" from its brief and the
// writer agent saved a .md instead (log 2026-12-17 15:50). For a few minutes after a refusal, a plain write-the-text job with no file asked for
// is refused too. `texts` are the brief/objective and the user's own words; nothing is stored but the time.
export const SCREEN_TELL = 'Not started: this goes into an app or site on the screen, and a background agent or mission can only save a file instead. Write the text yourself and use write_in_docs (Google Docs), or act_in_app for another app. If it truly cannot be done there, say so plainly now; do not save a file as a stand-in.';
const FILE_ASKED = /\b(?:files?|folders?|markdown|pdf|\.(?:md|txt|docx?|pdf)|save (?:it )?(?:as|to|in|into)|download)\b/i;
const PROSE = /\b(?:write|writing|draft|compose|essay|letter|article|report|story|summary|poem|text)\b/i;
let lastScreenAsk = 0;
export function screenBlock(texts, now = Date.now()) {
  const all = (Array.isArray(texts) ? texts : [texts]).map((t) => String(t ?? ''));
  if (all.some(onScreenDestination)) { lastScreenAsk = now; return SCREEN_TELL; }
  if (lastScreenAsk && now - lastScreenAsk < 5 * 60_000 && all.some((t) => PROSE.test(t)) && !all.some((t) => FILE_ASKED.test(t))) return SCREEN_TELL;
  return null;
}
export const resetScreenBlock = () => { lastScreenAsk = 0; };

const nap = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * { verdict: 'verified' | 'unverified' | 'not_signed_in' | 'not_loaded' | 'refused' | 'failed', text } - `text` is the honest line for the model to relay.
 * open(url); look() -> { title }; clickBody() clicks into the page body; paste(text) -> { verdict, clip } (actions.pasteInto) or a string when it
 * was refused (private window, said no, too long...).
 */
export async function writeInDocs({ text, url = DOCS_CREATE, open, look, clickBody, paste, sleep = nap, loadMs = 20_000, every = 500, afterClickMs = 400, userName = 'the user' }) {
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
  const r = await paste(text);
  if (typeof r === 'string') return { verdict: 'refused', text: `${r} Nothing was written to the document and no file was made.` };
  const where = 'the Google Doc';
  const body = {
    landed: ['verified', `Typed and verified in ${where}: I read the page back and the text is there.`],
    unknown: ['unverified', `Typed, not verified, in ${where}: I could not read the document back (Docs draws its text, so there is nothing to read). Ask ${userName} to look, or take_screenshot to check.`],
    missing: ['unverified', `Pasted into ${where}, but reading the page back does not show it, so it is typed, not verified. Ask ${userName} to look before saying it worked.`],
    duplicated: ['failed', `The text now shows in ${where} more than once: it landed twice. Do not paste it again; tell ${userName}, who can undo with cmd+z.`],
    title: ['failed', `The text went into the title of ${where}, not the body. Tell ${userName}; do not paste it again.`],
    failed: ['failed', String(r.clip || 'I could not use the clipboard, so nothing was pasted.')],
  }[r.verdict] ?? ['unverified', `Pasted into ${where}; the result could not be checked: typed, not verified.`];
  return { verdict: body[0], text: `${body[1]}${r.verdict === 'failed' ? '' : r.clip ?? ''}` };
}
