// Writing into Google Docs for real: open the doc, wait for it, notice the sign-in page, click into the body, paste once, read back, and say
// exactly what was verified. Never a file as a stand-in. Pure flow: everything it touches is passed in, so tests use fakes.

export const DOCS_CREATE = 'https://docs.google.com/document/create';
const DOCS_URL = /^https:\/\/docs\.google\.com\/document\/[A-Za-z0-9/_\-.?=&#%]*$/;
const SIGN_IN = /sign in|sign-in|choose an account|google accounts|accounts\.google\.com/i;
const LOADED = /google docs|untitled document/i;

/** The Docs address to open: a new document (no argument), or the given link when it really is a Google Docs document; else null. */
export const docsTarget = (link) => (link == null || String(link).trim() === '' ? DOCS_CREATE : DOCS_URL.test(String(link).trim()) ? String(link).trim() : null);

// A request whose destination is an app or site on the screen: a background agent can only save a file, which is not what was asked.
const ON_SCREEN = [
  /docs\.google\.com\/document/i, /\bgoogle\s+docs?\b/i, /\bgoogle\s+documents?\b/i, /\bmicrosoft\s+word\b/i, /\bms\s+word\b/i, /\bTextEdit\b/i, /\bnotes app\b/i,
  /\b(?:in|into|on|to)\s+Word\b/, /\b(?:in|into|on|to)\s+(?:apple\s+)?Pages\b/, /\b(?:in|into|on|to)\s+(?:the\s+|my\s+)?Notes\b/,
];
export const onScreenDestination = (text) => { const t = String(text ?? ''); return !!t && ON_SCREEN.some((re) => re.test(t)); };

const nap = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * { verdict: 'verified' | 'unverified' | 'not_signed_in' | 'not_loaded' | 'refused' | 'failed', text } - `text` is the honest line for the model to relay.
 * open(url); look() -> { title }; clickBody() clicks into the page body; paste(text) -> { verdict, clip } (actions.pasteInto) or a string when it
 * was refused (private window, said no, too long...).
 */
export async function writeInDocs({ text, url = DOCS_CREATE, open, look, clickBody, paste, sleep = nap, loadMs = 20_000, every = 500, afterClickMs = 400, userName = 'the user' }) {
  await open(url);
  let title = '', loaded = false, signIn = false;
  for (const t0 = Date.now(); ;) {
    title = String((await look().catch(() => null))?.title ?? '');
    if (SIGN_IN.test(title)) { signIn = true; break; }
    if (LOADED.test(title)) { loaded = true; break; }
    if (Date.now() - t0 >= loadMs) break;
    await sleep(every);
  }
  if (signIn) return { verdict: 'not_signed_in', text: `Google Docs is not signed in (the window shows "${title.slice(0, 60)}"), so I wrote nothing and made no file. Tell ${userName} to sign in to Google in that browser window, then ask again.` };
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
