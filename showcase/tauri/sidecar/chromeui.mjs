// Chrome's own toolbar: the avatar button is labelled with the profile name, right before the "Chrome" (three dots) dropdown.
const isMenu = (c) => /^chrome$/i.test(String(c?.label ?? '')) && /dropdown|pop ?up|menu/i.test(String(c?.role ?? ''));
const isExt = (c) => /^extensions$/i.test(String(c?.label ?? '')) && /dropdown|pop ?up|menu|button/i.test(String(c?.role ?? ''));
/** The profile avatar button in a Chrome-like toolbar, or null. */
export function profileButton(controls) {
  const list = (controls ?? []).filter((c) => !c.offscreen);
  const i = list.findIndex(isMenu);
  if (i > 0 && /button/i.test(String(list[i - 1].role ?? '')) && list[i - 1].label) return list[i - 1];
  return list.find((c) => /button/i.test(String(c.role ?? '')) && /^(guest|person \d*|your chrome|profile)\b/i.test(String(c.label ?? ''))) ?? null;
}
/** Map of control id → annotation for the toolbar controls a voice request can confuse. */
export function toolbarNotes(controls) {
  const notes = new Map();
  if (!(controls ?? []).some(isMenu)) return notes; // not a Chrome toolbar
  const p = profileButton(controls);
  if (p) notes.set(p.id, '(profile icon)');
  for (const c of controls) { if (isMenu(c)) notes.set(c.id, '(Chrome menu, three dots)'); else if (isExt(c)) notes.set(c.id, '(extensions puzzle)'); }
  return notes;
}
/** True when a click_text names the profile icon rather than a visible word. */
export const asksProfileIcon = (text) => /^(my |the )?(chrome )?(profile|account|avatar)( icon| button| picture| image| photo)?$/i.test(String(text ?? '').trim());
/** If a control is the Chrome menu or Extensions while the words ask for the profile icon: the correction line. */
export function profileMixup(hit, controls, words) {
  if (!hit || !/\bprofile\b/i.test(String(words ?? ''))) return null;
  const p = profileButton(controls);
  if (!p || hit.id === p.id) return null;
  const what = isMenu(hit) ? 'the Chrome menu (three dots)' : isExt(hit) ? 'the Extensions puzzle' : null;
  return what ? `That is ${what}, not the profile icon (id ${p.id}, "${p.label}"); use that id.` : null;
}

const isTabRadio = (c) => /radio|^tab$|tab button/i.test(String(c?.role ?? '')) && !/group/i.test(String(c?.role ?? ''));
/** Tabs of a Chrome window read through Accessibility: [{ tab, close }] for every tab (radio) with its sibling "Close" button. */
export function axTabs(controls) {
  const list = (controls ?? []).filter((c) => !c.offscreen);
  const out = [];
  list.forEach((c, i) => {
    if (!isTabRadio(c)) return;
    let close = null;
    for (let j = i + 1; j < list.length && !isTabRadio(list[j]); j++) if (/^close$/i.test(String(list[j].label ?? '')) && /button/i.test(String(list[j].role ?? ''))) { close = list[j]; break; }
    if (!close && Array.isArray(c.bounds)) close = list.find((b) => /^close$/i.test(String(b.label ?? '')) && Array.isArray(b.bounds) && b.bounds[0] >= c.bounds[0] && b.bounds[0] <= c.bounds[0] + c.bounds[2] && Math.abs(b.bounds[1] - c.bounds[1]) < c.bounds[3]) ?? null;
    out.push({ tab: c, close, active: !(String(c.value ?? '') === '0' || c.value === 0) });
  });
  return out;
}
/** The inactive tabs (value "0") that have a Close button to press. */
export const axOtherTabs = (controls) => axTabs(controls).filter((t) => !t.active && t.close);
export const AUTOMATION_HELP = 'System Settings > Privacy & Security > Automation > Jarvis > turn on Google Chrome';
