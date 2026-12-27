// Ways to connect an app that connect_app has no toolkit for (F3). Nothing here connects anything: it is the answer Jarvis
// gives (as the tool result, so the prompt does not grow) so he can tell Inbal the best route and exact steps, and offer the
// screen route only with a one-time approval. The table is what is generally true; the live check (Composio's tool search,
// a web search) comes first, because apps change what they offer.

const ROUTES = [
  { re: /^(strava)$/, how: 'api', text: "Strava has an official API (OAuth 2, free for personal use, read scopes only for this). Composio has no Strava toolkit (checked 22 December 2026). Easiest route: on strava.com, Settings > My Account > Download or Delete Your Account > Request Your Archive, then put activities.csv from it in the Import folder (~/Roamies/Import) and the Life screen reads it." },
  { re: /^(paypal)$/, how: 'api', text: "PayPal: read-only only (balance, recent payments). Easiest route for a personal account: on paypal.com, Activity > Download, choose CSV, and put the file in the Import folder (~/Roamies/Import); the Money screen reads it. Composio has a PayPal toolkit, but its transaction tools are for business (merchant) accounts. I never send or move money." },
  { re: /^(apple health|health|healthkit)$/, how: 'file', text: "Already connected: his iPhone's Jarvis Health shortcut sends his days here. Load the health_data tool and answer from it; never tell him to export. If a number is old, say which day is newest." },
  { re: /^(whatsapp|whats app)$/, how: 'screen', text: "WhatsApp has no personal-account API. The route is the WhatsApp Mac app controlled on screen, one message at a time, with a one-time approval from Inbal and a check of the chat before sending." },
  { re: /^(imessage|messages|sms|text messages)$/, how: 'local', text: "iMessage runs locally: the Messages app through AppleScript to send, and reading history needs Full Disk Access for the app (System Settings > Privacy & Security). Sending always asks first." },
  { re: /^(apple notes|notes|apple reminders|reminders|apple contacts|contacts|apple calendar)$/, how: 'local', text: "Apple's own apps are reached on this Mac through AppleScript; macOS asks once for Automation (and Contacts) permission. No account or key is needed." },
  { re: /^(todoist)$/, how: 'api', text: "Todoist: Composio may have it (COMPOSIO_SEARCH_TOOLS \"Todoist\"). Otherwise a personal API token from Todoist Settings > Integrations > Developer, kept in the app's key store." },
  { re: /^(github)$/, how: 'api', text: "GitHub: Composio, or a fine-grained personal access token limited to the repos needed. Pushes stay with Inbal." },
  { re: /^(telegram)$/, how: 'api', text: "Telegram: a bot made with @BotFather (a token) can message Inbal; reading his own chats needs the Telegram Mac app on screen." },
  { re: /^(discord)$/, how: 'screen', text: "Discord has no personal-account API (using a user token breaks its rules). A bot token works for a server he owns; otherwise the Discord app on screen with a one-time approval." },
  { re: /^(instagram|facebook|tiktok|twitter|x|linkedin|snapchat|reddit)$/, how: 'mixed', text: "Social accounts: check Composio first (COMPOSIO_SEARCH_TOOLS with the app's name), because some have a toolkit for posting or reading. Personal-account APIs are limited or closed, so the fallback is the app or site on screen, read-only unless Inbal approves a post." },
];
const BANKS = /\b(bank|banking|credit card|visa|mastercard|isracard|leumi|hapoalim|mizrahi|revolut)\b|^(?:discount|wise|bit)$/i;

const clean = (t) => String(t ?? '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

/** What to tell Inbal about connecting `name` when connect_app has no toolkit for it. */
export function routeFor(name) {
  const k = clean(name), hit = ROUTES.find((r) => r.re.test(k));
  if (hit) return `Best known route (${hit.how}): ${hit.text} Tell him this in plain words, step by step; do not ask for a password in chat; the key or sign-in goes through the app's private box.`;
  if (BANKS.test(k)) return "A bank or card account: I do not log in to it or move money. The safe route is to export a statement (CSV or PDF) from the bank's own site and let me read the file.";
  return 'No stored route. Find one: (1) COMPOSIO_SEARCH_TOOLS with the app name (instant, no sign-in needed to look); (2) web_search for "<app> API OAuth" or "<app> MCP server"; (3) last resort, the app or site on screen with a one-time approval. Then tell him which route you found and the exact steps. Never ask for a password in chat.';
}
