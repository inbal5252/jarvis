// Jarvis does not change his own code (Inbal's decision, 27 December 2026: it never worked well). New versions come from Claude, through the Update
// button. This file only recognises that he asked, so he gets a plain answer instead of a model that tries it anyway or claims it did.
const NOT_HIM = /\b(web ?site|web ?page|html|document|google doc|spreadsheet|sheet|slides?|presentation|unity|blender|trello|notion|wallet|my (?:app|site|page|project|game|code|car|phone case))\b/i;
export const NO_SELF_CHANGE = 'I don’t change myself. Tell Claude what should be different, then press Update Jarvis.';
/** Was this a wish to change Jarvis himself? */
export function asksSelfChange(said) {
  const t = String(said ?? '').trim().replace(/[.!?\s]+$/, '').replace(/’/g, "'").replace(/^(?:(?:hey|ok|okay) )?jarvis[,:]?\s+/i, '').replace(/^(?:(?:can|could|will) you |i want you to |i need you to |please )+/i, '').replace(/ please$/i, '');
  if (!t || t.length > 1500) return false;
  return /^(?:change|upgrade|improve|rewrite|reprogram) (?:yourself|jarvis|your (?:own )?code)\b/i.test(t) || /^(?:undo|go back to|revert) the last upgrade$/i.test(t)
    || /^change (?:how|the way) you\b.+/i.test(t) || /^(?:give yourself|make yourself able to)\b.+/i.test(t)
    || /^(?:make|change) (?:the|your) (?:home(?: screen)?|panel|menu) (?:greeting|title|button|screen|card|text)\b.+/i.test(t)
    || (!NOT_HIM.test(t) && (/^add (?:a |an )?(?:new )?(?:[\w-]+ )?(?:button|card|screen|switch|toggle) (?:that|which|to|for|on|in)\b.+/i.test(t) || /^add (?:a )?(?:new )?tab (?:that|which)\b.+/i.test(t)
      || /^fix (?:the|that) (?:thing|bug|problem|part) (?:where|when|with your|in your)\b.+/i.test(t)));
}
