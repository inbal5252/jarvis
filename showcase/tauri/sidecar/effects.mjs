// Checking that an action really had its effect before anyone says it did (M7). Small, pure helpers with an injectable fs.
import fsDefault from 'node:fs/promises';

/** What a tool says when it ran but returned nothing to check: never "Done.". */
export const NO_RESULT = 'The tool ran but returned nothing, so I have not verified that anything changed. Do not say it worked; check, or say the effect is not verified.';

// Formats that are zip packages or binary: write_file writes plain text, so text written to one of these is a corrupt file that only looks saved.
const PACKAGED = /\.(docx|dotx|xlsx|xlsm|pptx|potx|pages|numbers|key|odt|ods|odp|pdf|epub)$/i;
/** A sentence when write_file must not be used for this path, else null. */
export function packagedFileProblem(p) {
  const m = PACKAGED.exec(String(p ?? ''));
  if (!m) return null;
  const ext = m[1].toLowerCase();
  return `write_file only writes plain text, and a .${ext} file is not plain text (writing text there would leave a broken file that looks saved). I changed nothing. Make a text, HTML or Markdown version instead, or tell the user it needs to be edited in its own app.`;
}

/** After writing: the file must exist, be a file, and have the size of what was written. Throws a plain error when not; returns { bytes, created }. */
export async function verifyWritten(file, content, { fs = fsDefault, existed = false } = {}) {
  const want = Buffer.byteLength(String(content));
  let st;
  try { st = await fs.stat(file); } catch { throw new Error(`I tried to write ${file}, but it is not there afterwards, so nothing was saved. Do not tell the user it was written.`); }
  if (!st.isFile()) throw new Error(`I tried to write ${file}, but what is there is not a file, so nothing was saved.`);
  if (st.size !== want) throw new Error(`I wrote ${want} bytes to ${file}, but it holds ${st.size} bytes now, so the save is not right. Do not tell the user it worked.`);
  return { bytes: want, created: !existed };
}
