// Protocols: one name for a chain of things Jarvis can already do. The fifteen he named are built in; his own are the macros he makes.
// A step is his own words (sent as if he said them) or `#name`, something workshop.mjs does by itself.
import { tidy } from './phrases.mjs';
export const PROTOCOLS = [
  { id: 'genesis', does: 'Checks a new idea and builds a first prototype', needs: 'topic', steps: ['#genesis'] },
  { id: 'forge', does: 'Opens your newest project and tells you where it stands', steps: ['#forge'] },
  { id: 'nightfall', does: 'Starts what waits in the queue for tonight', steps: ['#queue:night', '#status'] },
  { id: 'morningstar', does: 'Your briefing, and what came in overnight', steps: ['#missed', 'Give me my briefing'] },
  { id: 'resurrection', does: 'Finds your forgotten projects and ideas', steps: ['#abandoned', '#oldideas'] },
  { id: 'venture', does: 'Looks for market gaps and opportunities', steps: ['#play:gaps', '#play:match'], topic: 'software that one person can build' },
  { id: 'discovery', does: 'New technology and new things I could learn', steps: ['#play:tech', '#play:caps'] },
  { id: 'focus', does: 'Starts a focus block and says what to work on', steps: ['#next', 'start focus for 45 minutes'] },
  { id: 'sentinel', does: 'Checks this Mac and its protection', steps: ['#health'] },
  { id: 'evolution', does: 'Finds what slows you down and what I could get better at', steps: ['#friction', '#play:caps'] },
  { id: 'ghost', does: 'Private: pauses screen memory and what I copy', steps: ['#ghost'] },
  { id: 'leisure', does: 'Something to watch and something to do', steps: ['#play:bored', '#play:watch'] },
  { id: 'nomad', does: 'Plans a trip', needs: 'topic', steps: ['#play:travel'] },
  { id: 'nexus', does: 'Sends what you are doing to your iPhone', steps: ['#handoff'] },
  { id: 'phoenix', does: 'Tries again what failed', steps: ['#retry'] },
];
const NAMES = PROTOCOLS.map((p) => p.id).join('|');
const RUN = new RegExp(`^(?:(?:run|start|activate|initiate|begin|launch|execute)(?: the)?(?: protocol)? )(${NAMES})(?: protocol| mode)?(?:[ ,:]+(?:for |about |on |to )?(.+))?$|^(?:the )?(${NAMES}) protocol(?:[ ,:]+(?:for |about |on |to )?(.+))?$|^protocol (${NAMES})(?:[ ,:]+(?:for |about |on |to )?(.+))?$`, 'i');
// "for my new app", "for it": no idea in it, so a helper would work on nothing. Ask for the idea instead.
export const vagueTopic = (t) => !t || /^(?:(?:my|the|a|an|this|that|our|your)\s+)?(?:(?:new|own|next|latest|big|little)\s+)?(?:app|idea|project|thing|product|one|startup|business|game|site|website|concept|plan)?$|^(?:it|this|that|something|anything)$/i.test(String(t).trim().replace(/[.!?]+$/, ''));
export function parseProtocol(said) {
  const t = tidy(said); if (/^(?:what|which|list|show)(?: me)?(?: are)?(?: the| my| all)?(?: your)? protocols(?: do (?:you|i) have)?$/i.test(t)) return { do: 'list' };
  const m = RUN.exec(t); if (!m) return null; const id = (m[1] ?? m[3] ?? m[5]).toLowerCase(), topic = (m[2] ?? m[4] ?? m[6] ?? '').trim();
  if (id === 'focus' && !/protocol/i.test(t)) return null; // "start focus" is the focus block
  if (id === 'evolution' || id === 'discovery' || id === 'venture' || id === 'leisure') if (!/protocol|^(?:activate|initiate|execute)/i.test(t)) return null;
  return { do: 'run', id, topic };
}
