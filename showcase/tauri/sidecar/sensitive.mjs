// What the model must not be shown (or told to remember) from a screen or a tool result: keys, tokens, private-key blocks,
// card numbers (13 to 19 digits that pass the Luhn check, with spaces or dashes between groups) and SSN-shaped values.
// Everything else made of digits (phone numbers, prices, order numbers, dates, scores) is left alone so it can be read out.
import { REDACTION_MARKER, environmentSecrets, redactText } from '@kenkaiiii/gg-ai';

const RUN = /\d+(?:[ -]\d+)*/g;          // digit groups separated by one space or dash
const SSN = /(?<![\d-])\d{3}-\d{2}-\d{4}(?![\d-])/g;

/** True when the digit string passes the Luhn check. */
export function luhn(digits) {
  let sum = 0, dbl = false;
  for (let i = digits.length - 1; i >= 0; i--) { let d = digits.charCodeAt(i) - 48; if (dbl && (d *= 2) > 9) d -= 9; sum += d; dbl = !dbl; }
  return digits.length > 0 && sum % 10 === 0;
}

// The [start, end) spans of card numbers in the text: windows of whole digit groups, 13 to 19 digits, that pass Luhn.
function cardSpans(text) {
  const spans = [];
  for (const m of String(text).matchAll(RUN)) {
    if (m[0].replace(/\D/g, '').length < 13) continue;
    const groups = [...m[0].matchAll(/\d+/g)].map((g) => ({ s: m.index + g.index, e: m.index + g.index + g[0].length, d: g[0] }));
    for (let i = 0; i < groups.length; i++) {
      let sum = 0, best = -1;
      for (let j = i; j < groups.length && (sum += groups[j].d.length) <= 19; j++) {
        if (sum >= 13 && luhn(groups.slice(i, j + 1).map((g) => g.d).join(''))) best = j;
      }
      if (best >= 0) { spans.push([groups[i].s, groups[best].e]); i = best; }
    }
  }
  return spans;
}

/** A card number or an SSN-shaped value is in the text. */
export const hasSensitiveNumber = (text) => cardSpans(text).length > 0 || new RegExp(SSN.source).test(String(text));

/** The text with keys, tokens, private keys, card numbers and SSN-shaped values replaced by [REDACTED]; other numbers stay. */
export function redactSensitive(text, { secrets = environmentSecrets(process.env) } = {}) {
  let s = redactText(String(text ?? ''), { secrets });
  const spans = cardSpans(s);
  for (let i = spans.length - 1; i >= 0; i--) s = `${s.slice(0, spans[i][0])}${REDACTION_MARKER}${s.slice(spans[i][1])}`;
  return s.replace(SSN, REDACTION_MARKER);
}
