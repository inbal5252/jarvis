// Jarvis works on his iPhone. Apple gives nobody a way to press buttons on an iPhone from outside, with one exception: iPhone Mirroring, Apple's own Mac app.
//  - At the Mac, with the iPhone locked and near it: the job is done for real in the iPhone Mirroring window, with the same screen tools as on the Mac.
//  - Away, or with the phone in his hand: the finished action goes to his phone as one button (open an app, a route, a call, a message already written,
//    a search, one of his own shortcuts). He presses it once, because an iPhone lets no page do that by itself. Nothing is sent or called without that press.
import { clip, tidy } from './phrases.mjs';

const enc = encodeURIComponent;
export const APPS = {
  waze: ['Waze', 'waze://'], 'google maps': ['Google Maps', 'comgooglemaps://'], maps: ['Maps', 'maps://'], 'apple maps': ['Maps', 'maps://'], whatsapp: ['WhatsApp', 'whatsapp://'], instagram: ['Instagram', 'instagram://app'], tiktok: ['TikTok', 'snssdk1233://'], youtube: ['YouTube', 'youtube://'], 'youtube studio': ['YouTube Studio', 'youtubestudio://'],
  spotify: ['Spotify', 'spotify://'], telegram: ['Telegram', 'tg://'], messages: ['Messages', 'sms:'], phone: ['Phone', 'mobilephone://'], facetime: ['FaceTime', 'facetime://'], mail: ['Mail', 'message://'], gmail: ['Gmail', 'googlegmail://'], calendar: ['Calendar', 'calshow://'], 'google calendar': ['Google Calendar', 'googlecalendar://'],
  notes: ['Notes', 'mobilenotes://'], reminders: ['Reminders', 'x-apple-reminderkit://'], photos: ['Photos', 'photos-redirect://'], music: ['Music', 'music://'], 'apple music': ['Music', 'music://'], podcasts: ['Podcasts', 'podcasts://'], shortcuts: ['Shortcuts', 'shortcuts://'], health: ['Health', 'x-apple-health://'], fitness: ['Fitness', 'fitnessapp://'], strava: ['Strava', 'strava://'],
  'app store': ['App Store', 'itms-apps://'], files: ['Files', 'shareddocuments://'], uber: ['Uber', 'uber://'], gett: ['Gett', 'gett://'], moovit: ['Moovit', 'moovit://'], x: ['X', 'twitter://'], twitter: ['X', 'twitter://'], facebook: ['Facebook', 'fb://'], messenger: ['Messenger', 'fb-messenger://'], discord: ['Discord', 'discord://'], slack: ['Slack', 'slack://'], netflix: ['Netflix', 'nflx://'], paypal: ['PayPal', 'paypal://'], chatgpt: ['ChatGPT', 'chatgpt://'], claude: ['Claude', 'claude://'],
};
const ONLY_PHONE = new Set(['waze', 'google maps', 'maps', 'apple maps', 'instagram', 'tiktok', 'uber', 'gett', 'moovit', 'phone', 'health', 'fitness', 'strava', 'youtube studio']);
const ON_IT = /\b(?:on|in|using|with|from) (?:my|the) (?:i ?phone|phone|mobile|cell)\b(?!\s+(?:number|bill|case|charger|plan))/i, POLITE = /^(?:(?:hey |ok(?:ay)? )?jarvis[,:]? |(?:can|could|would|will) you |please |and )+/i, NOT_THIS = /\b(?:notif|notify|call me|ring me|pair|find my|screenshot of my|how do i|how to|what is on|battery|remind)/i;
const VERBS = /^(?:open|launch|start|go|play|post|send|text|message|write|call|dial|facetime|navigate|drive|take|search|look|find|check|read|show|turn|switch|set|run|like|scroll|press|tap|type|reply|answer|delete|add|make|download|install|update|order|book|whatsapp|watch|put|use|work|do)\b/i;
const phoneApp = (s) => { const k = String(s ?? '').toLowerCase().replace(/^the /, '').replace(/ app$/, '').trim(); return Object.hasOwn(APPS, k) ? k : null; };

/** What he asks to be done on the iPhone, or null. onPhone: he is writing or talking in the phone app, so "navigate home" means there. */
export function parsePhoneJob(said, { onPhone = false } = {}) {
  const t = tidy(said); if (!t || t.length > 300 || NOT_THIS.test(t)) return null;
  const named = ON_IT.test(t), job = t.replace(ON_IT, ' ').replace(/\s+/g, ' ').replace(/^[,\s]+|[,\s]+$/g, '').replace(POLITE, '').replace(/(?:,? please)?[?]?$/i, '').trim(); if (!VERBS.test(job)) return null;
  let m;
  if ((m = /^(?:run|start|use) (?:my |the )?(?:(.+?) shortcut|shortcut (.+))$/i.exec(job)) && (named || onPhone)) return { job, named, link: { label: `Run ${clip(m[1] ?? m[2], 40)}`, href: `shortcuts://run-shortcut?name=${enc(m[1] ?? m[2])}` } };
  if ((m = /^(?:navigate|drive|take me|get me|go|directions?|give me directions)(?: me)? (?:to )(.+?)(?: (?:with|using|on|in) (waze|google maps|apple maps|maps))?$/i.exec(job)) && (named || onPhone)) { const g = String(m[2] ?? 'waze').toLowerCase(), q = enc(m[1]); return { job, named, link: { label: `Go to ${clip(m[1], 40)}`, href: g === 'waze' ? `https://waze.com/ul?q=${q}&navigate=yes` : g === 'google maps' ? `https://www.google.com/maps/dir/?api=1&destination=${q}` : `https://maps.apple.com/?daddr=${q}` } }; }
  if ((m = /^(?:open|launch|start|go to) (?:the |my )?(.+?)$/i.exec(job))) { const k = phoneApp(m[1]); if (k && (named || (onPhone && ONLY_PHONE.has(k)))) return { job, named, link: { label: `Open ${APPS[k][0]}`, href: APPS[k][1] } }; }
  if ((m = /^(?:call|dial|phone|facetime) (.+)$/i.exec(job)) && !/^me\b/i.test(m[1]) && (named || onPhone)) return { job, named, person: m[1], how: /^facetime/i.test(job) ? 'facetime' : 'tel' };
  if ((m = /^(?:send |write )?(?:an? )?(text|message|imessage|sms|whatsapp)(?: message)?(?: to)? (.+?)(?:,| that| saying| and say|:) (.+)$/i.exec(job)) && named) return { job, named, person: m[2], text: m[3], how: /whatsapp/i.test(m[1]) || /\bon whatsapp$/i.test(m[2]) ? 'whatsapp' : 'sms' };
  if ((m = /^play (.+?)(?: on (spotify|apple music|youtube))?$/i.exec(job)) && named) { const a = String(m[2] ?? 'spotify').toLowerCase(), q = enc(m[1]); return { job, named, link: { label: `Play ${clip(m[1], 40)}`, href: a === 'youtube' ? `https://www.youtube.com/results?search_query=${q}` : a === 'apple music' ? `https://music.apple.com/search?term=${q}` : `spotify:search:${q}` } }; }
  if ((m = /^(?:search|look up|google|find) (?:for )?(.+?)(?: on (youtube|google|tiktok|instagram|the app store))?$/i.exec(job)) && named) { const a = String(m[2] ?? 'google').toLowerCase(), q = enc(m[1]); return { job, named, link: { label: `Search ${clip(m[1], 40)}`, href: a === 'youtube' ? `https://www.youtube.com/results?search_query=${q}` : a === 'tiktok' ? `https://www.tiktok.com/search?q=${q}` : `https://www.google.com/search?q=${q}` } }; }
  return named ? { job, named } : null;
}
/** "open Messages", said from the phone and nothing more: the app's name, to open on the Mac. */
export function parseOpen(said) {
  const m = /^(?:open|launch|תפתח|פתח)(?: up)?(?: the| my| לי)? (?:את )?(.+?)(?: app)?(?: (?:on|in) (?:my|the) (?:mac|macbook|computer|laptop))?$/iu.exec(tidy(said)), n = m?.[1]?.trim() ?? '';
  return n && n.split(' ').length <= 3 && n.length <= 40 && !/\b(?:and|then|it|that|this|them|new|tab|window|file|folder|link|website|page|first|last|in|on|for|with|to|from)\b|[/\\,:?]/i.test(n) ? n : null;
}
const NUMBER = /\+?\d[\d\s().-]{6,18}\d/;
export const digits = (n) => { const s = String(n ?? ''), d = s.replace(/\D/g, ''); return `${s.trim().startsWith('+') ? '+' : ''}${d}`; };
/** WhatsApp wants the number with its country: an Israeli 05x number becomes 9725x. */
export const world = (n) => { const d = digits(n).replace(/^\+/, ''); return d.startsWith('0') && !d.startsWith('00') ? `972${d.slice(1)}` : d.replace(/^00/, ''); };
export const LINK_OK = /^(?:https:\/\/|(?:tel|sms|facetime|facetime-audio|mailto|shortcuts|waze|comgooglemaps|maps|whatsapp|instagram|snssdk1233|youtube|youtubestudio|spotify|tg|mobilephone|message|googlegmail|calshow|googlecalendar|mobilenotes|x-apple-reminderkit|photos-redirect|music|podcasts|x-apple-health|fitnessapp|strava|itms-apps|shareddocuments|uber|gett|moovit|twitter|fb|fb-messenger|discord|slack|nflx|paypal|chatgpt|claude):)/i;

/** createPhoneHand({ contacts: { find(name) }, give({ text, link }) -> puts the button on his phone, mirror(job) -> the spoken result | null, atMac() -> bool, ask(system, text), log }) */
export function createPhoneHand({ contacts, give, mirror, atMac = async () => true, log = () => {} }) {
  async function toLink(j) {
    if (j.link) return j;
    if (!j.person) return null;
    const app = /\bon whatsapp$/i.test(j.person), name = j.person.replace(/\bon whatsapp$/i, '').replace(/^(?:my|the)\s+/i, '').trim(); let number = NUMBER.exec(name)?.[0] ?? null, called = name;
    if (!number) { const r = await contacts.find(name).catch(() => null), all = (r?.matches ?? []).filter((m) => m.phones?.length); if (!all.length) return { say: `I did not find a number for ${clip(name, 40)} in your contacts.` }; if (all.length > 1 && all[0].name.toLowerCase() !== name.toLowerCase()) return { say: `I found ${all.slice(0, 3).map((m) => m.name).join(', ')}. Which one?` }; called = all[0].name; const p = all[0].phones[0]; number = typeof p === 'string' ? p : p.value ?? p.number; }
    const n = digits(number), how = app ? 'whatsapp' : j.how;
    if (how === 'tel') return { link: { label: `Call ${clip(called, 40)}`, href: `tel:${n}` } }; if (how === 'facetime') return { link: { label: `FaceTime ${clip(called, 40)}`, href: `facetime:${n}` } };
    return { link: { label: `Open the message to ${clip(called, 30)}`, href: how === 'whatsapp' ? `https://wa.me/${world(number)}?text=${enc(j.text)}` : `sms:${n}&body=${enc(j.text)}` }, note: `Your message to ${called} is written. Press the button, then Send.` };
  }
  /** j: parsePhoneJob's answer; onPhone: he asked from the phone app. → the line he hears. */
  async function run(j, { onPhone = false } = {}) {
    const near = !onPhone && await atMac().catch(() => false); let cant = null;
    if (near && mirror) {
      const r = await mirror(j.job).catch((e) => { log('phone_hand', { error: String(e?.message ?? e).slice(0, 120) }); return null; }); log('phone_hand', { road: 'mirror', ok: typeof r === 'string' });
      if (typeof r === 'string' && r) return r; cant = r?.cant ?? null; // why it can't: said, and the button follows
    }
    const l = await toLink(j); if (l?.say) return cant ? `${cant} ${l.say}` : l.say;
    if (l?.link && LINK_OK.test(l.link.href)) { const text = l.note ?? 'Ready. Press the button.', sent = await give({ text, link: l.link }); log('phone_hand', { road: 'button', sent }); if (onPhone) return null; const line = sent ? `It is on your iPhone: press “${l.link.label}”.` : 'I could not reach your iPhone. Open Jarvis on it: the button is in the chat.'; return cant ? `${cant} ${line}` : line; }
    if (cant) return cant;
    return onPhone ? 'I can’t press buttons on your iPhone while you hold it: Apple allows that only through iPhone Mirroring, with the phone locked next to your Mac. I can open an app, a route, a call or a written message for you here.'
      : 'I could not do that on your iPhone. It has to be locked and near this Mac, with iPhone Mirroring set up once.';
  }
  return { run, toLink };
}
