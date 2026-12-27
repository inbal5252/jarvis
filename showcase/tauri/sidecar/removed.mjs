// Parts that were taken out of Jarvis (Business, Work, Web and Content, with the Shorts studio and the app builder). Asking for one gets a plain answer.
const PARTS = [
  [/^(?:make|create|do)(?: me| us)? (?:a|an|another|a new|the next) (?:new )?(?:youtube )?short(?: video)?(?: (?:about|on|for|where|of) .+)?$|^(?:make|create) (?:the )?next (?:episode|part) of .+|^(?:post|upload|publish|show|open|play)(?: me)? (?:the |my |that )?(?:last |latest )?short(?: (?:to|on) youtube)?(?: (?:as )?public(?:ly)?)?$|^(?:change|rewrite|redo|fix) (?:the |my )?short(?:'s)? script\b.*$|^go (?:ahead )?(?:with|on) (?:the|my) short$/i, 'The Shorts studio was removed from Jarvis.'],
  [/^(?:add |save |new |i have )?(?:a |an |another )?(?:new )?business (?:idea|task|decision)\b.*$|^(?:how(?:'s| is) (?:the |my |our )?business(?: doing| going)?|(?:(?:do|run|start|give me) )?(?:the |our |my )?(?:weekly )?business (?:routine|check.?in|review|meeting)|(?:show|open|read|give)(?: me)? (?:the |our |my )?business (?:board|update|report|tasks|ideas|list))$|^(?:the |our )business (?:spent|earned|made|got paid|paid|received)\b.+$/i, 'The Business part was removed from Jarvis.'],
  [/^(?:design|build|make|create|prototype)(?: me)? (?:an?|the) (?:new )?(?:(?:mobile |phone )?app|app prototype|landing ?page)(?: (?:for|that|to|which|about|called|where)\b(?!.*\b(?:overnight|tonight)\b).*)?$/i, 'The app and landing page builder was removed from Jarvis.'],
  [/^(?:show|open|go to|bring up|pull up)(?: me)? (?:the |my )?(business|work|web|content) (?:screen|page|tab|dashboard)$/i, 'screen'],
];
/** → the line for him, or null. */
export function removedLine(said) {
  const t = String(said ?? '').trim().replace(/[.!?\s]+$/, '').replace(/’/g, "'").replace(/^(?:hey |ok )?jarvis[,:]?\s+/i, '').replace(/^(?:(?:can|could) you |please )+/i, '').replace(/ please$/i, '');
  if (!t || t.length > 400) return null;
  for (const [re, say] of PARTS) { const m = re.exec(t); if (m) return say === 'screen' ? `The ${m[1][0].toUpperCase()}${m[1].slice(1).toLowerCase()} screen was removed from Jarvis.` : say; }
  return null;
}
