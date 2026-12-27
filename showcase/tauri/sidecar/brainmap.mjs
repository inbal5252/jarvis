// The map on the Brain screen (panel/brainmap.js draws it): his projects, ideas, goals, people and memories as points around him, with a line between two that name
// each other. Made here from what Jarvis already keeps; nothing is read for it and nothing leaves the Mac.
import { clip } from './phrases.mjs';

export const parseMap = (said) => /^(?:(?:hey |ok |okay )?jarvis,? )?(?:please )?(?:(?:show|open|draw)(?: me)? )?(?:my |the |your )?(?:brain ?map|(?:3d )?map of my (?:brain|mind|notes|ideas|life)|mind ?map of (?:me|my life)|second brain map)[.!?]*$/i.test(String(said ?? '').trim());
const GROUPS = { projects: 'Projects', ideas: 'Ideas', goals: 'Goals', people: 'People', memory: 'Memory' }, MOST = { projects: 14, ideas: 16, goals: 10, people: 14, memory: 24 };
const words = (t) => ` ${String(t).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
/** { projects, ideas, goals, people, memory }: each a list of strings → { groups, nodes: [{ g, t }], links: [[i, j]] } */
export function brainMap(d) {
  const nodes = [], links = []; for (const g of Object.keys(GROUPS)) for (const t of [...new Set((d[g] ?? []).map((x) => clip(String(x ?? '').replace(/\s+/g, ' ').trim(), 90)).filter(Boolean))].slice(0, MOST[g])) nodes.push({ g, t });
  const w = nodes.map((n) => words(n.t));
  nodes.forEach((n, i) => { const name = w[i].trim(); if ((n.g !== 'projects' && n.g !== 'people') || name.length < 3) return; const first = n.g === 'people' ? name.split(' ')[0] : null; nodes.forEach((o, j) => { if (i !== j && !(o.g === n.g) && links.length < 60 && (w[j].includes(` ${name} `) || (first?.length > 2 && w[j].includes(` ${first} `)))) links.push([i, j]); }); });
  return { groups: Object.entries(GROUPS).map(([id, name]) => ({ id, name, n: nodes.filter((x) => x.g === id).length })).filter((g) => g.n), nodes, links };
}
export function mapCard(d) { const m = brainMap(d); return m.nodes.length < 3 ? null : { title: 'Your map', zone: 'main', columns: true, skip: true, map: m }; }
