// The things he builds (ESP32, Raspberry Pi…) as parts of Jarvis: each says once what it can do, and from then on reports its readings, shows what it is told
// and passes on its buttons. Off until he switches it on; home network only. A new device needs the code from the screen, gets a key of its own, and signs
// every message with it (HMAC, with a counter, so that a copied message is worth nothing). What moves, heats, locks or switches mains power is a "careful"
// part: it needs his yes each time, whoever asks. Nothing a device sends is ever done as an instruction: a button runs only the words HE put on it.
import http from 'node:http';
import os from 'node:os';
import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { clip, tidy } from './phrases.mjs';

export const PORT = 47811, MAX_DEVICES = 30, CODE_MS = 10 * 60_000, QUIET_MS = 90_000, WAIT_MS = 20_000;
export const KINDS = { sensor: 'reads something', display: 'shows text', light: 'a light', switch: 'a small switch', button: 'a button', sound: 'makes a sound', motor: 'moves', heater: 'heats', lock: 'locks', relay: 'switches power', pump: 'pumps' };
export const CAREFUL = new Set(['motor', 'heater', 'lock', 'relay', 'pump']);
const sign = (key, text) => createHmac('sha256', key).update(text).digest('hex');
/** The parts a device says it has, made safe. A part of an unknown kind counts as careful. */
export const readParts = (l) => (Array.isArray(l) ? l : []).slice(0, 16).map((p) => ({ id: String(p?.id ?? '').toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 20), kind: Object.hasOwn(KINDS, p?.kind) ? p.kind : 'motor', name: clip(p?.name ?? p?.id, 40), unit: clip(p?.unit ?? '', 8), careful: !Object.hasOwn(KINDS, p?.kind) || CAREFUL.has(p.kind) || p?.careful === true })).filter((p, i, a) => p.id && a.findIndex((x) => x.id === p.id) === i);
export const homeAddress = (n = os.networkInterfaces()) => Object.entries(n).flatMap(([k, l]) => (/^(?:utun|awdl|llw|bridge|lo)/.test(k) ? [] : l ?? [])).find((a) => a.family === 'IPv4' && !a.internal && /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(a.address))?.address ?? null;
const local = (ip) => /^(?:::ffff:)?(?:127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(String(ip)) || ip === '::1';

/** d: { store: { load, save }, yes(q), act(words) = as if he said them, tell({title, body}), advertise(port) → stop(), now, log, changed } */
export function createDevices(d) {
  const now = d.now ?? Date.now, st = d.store.load(), devs = st.devices ?? []; let server = null, stopAd = null, code = null, port = 0; const waiting = new Map(), queue = new Map(), tries = [];
  const save = () => { d.changed?.(); return d.store.save({ on: !!st.on, devices: devs }); }, live = (v) => now() - (v.seen ?? 0) < QUIET_MS;
  const send = (res, c, j) => { const t = JSON.stringify(j); res.writeHead(c, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(t), 'cache-control': 'no-store' }); res.end(t); };
  async function handle(req, res) {
    if (!local(req.socket.remoteAddress) || req.headers.origin) return send(res, 403, { error: 'Home network only.' }); // origin: a web page, never a device
    let n = 0; const parts = []; for await (const c of req) { n += c.length; if (n > 16_000) return send(res, 413, { error: 'Too big.' }); parts.push(c); } const raw = Buffer.concat(parts).toString('utf8'); let j; try { j = JSON.parse(raw || '{}'); } catch { return send(res, 400, { error: 'Not JSON.' }); }
    if (req.method === 'POST' && req.url === '/hello') {
      while (tries.length && now() - tries[0] > 60_000) tries.shift(); if (tries.length >= 8) return send(res, 429, { error: 'Wait a minute.' });
      if (!code || now() - code.at > CODE_MS || String(j.code) !== code.v) { tries.push(now()); return send(res, 403, { error: 'Wrong or old code. Press Add a device in Jarvis.' }); } if (devs.length >= MAX_DEVICES) return send(res, 409, { error: 'Too many devices.' });
      const caps = readParts(j.parts); if (!caps.length) return send(res, 400, { error: 'Say which parts you have.' }); code = null; const v = { id: randomBytes(4).toString('hex'), key: randomBytes(24).toString('hex'), name: clip(j.name || 'New device', 40), board: clip(j.board ?? '', 40), parts: caps, on: {}, values: {}, n: 0, seen: now(), made: now() }; devs.push(v); await save(); d.tell({ title: `${v.name} is connected`, body: `It ${caps.map((p) => `${KINDS[p.kind]} (${p.name})`).join(', ')}.` }); d.log?.('device', { event: 'paired' }); return send(res, 200, { id: v.id, key: v.key });
    }
    const v = devs.find((x) => x.id === req.headers['x-device']), num = Number(req.headers['x-count']), sig = String(req.headers['x-sign'] ?? ''), good = v ? sign(v.key, `${num}.${req.url}.${raw}`) : '';
    if (!v || sig.length !== good.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return send(res, 401, { error: 'Not known here.' }); if (!Number.isSafeInteger(num) || num <= v.n) return send(res, 409, { error: 'Old message.', count: v.n });
    v.n = num; const was = live(v); v.seen = now(); if (!was) d.changed?.();
    if (req.url === '/state') { for (const [k, x] of Object.entries(j.values ?? {}).slice(0, 16)) if (v.parts.some((p) => p.id === k)) { v.values[k] = typeof x === 'number' ? +x.toFixed(2) : typeof x === 'boolean' ? x : clip(x, 80); await rules(v, k); } d.changed?.(); if (now() - (v.kept ?? 0) > 60_000) { v.kept = now(); await save(); } return send(res, 200, { ok: true }); }
    if (req.url === '/event') { const p = v.parts.find((x) => x.id === j.part && x.kind === 'button'); if (!p) return send(res, 400, { error: 'No such button.' }); const w = v.on[p.id]; d.log?.('device', { event: 'button', bound: !!w }); if (w) d.act(w); else d.tell({ title: v.name, body: `You pressed ${p.name}. Say what it should do: “when I press ${p.name}, …”.` }); return send(res, 200, { ok: true }); }
    if (req.url === '/next') { const q = queue.get(v.id) ?? []; if (!q.length && !j.quick) await new Promise((r) => { const t = setTimeout(r, d.waitMs ?? WAIT_MS); t.unref?.(); waiting.set(v.id, () => { clearTimeout(t); r(); }); res.on('close', r); }); waiting.delete(v.id); const out = (queue.get(v.id) ?? []).splice(0, 5).map((x) => ({ part: x.part, set: x.set })), body = JSON.stringify(out); return send(res, 200, { do: out, sign: sign(v.key, `${num}.${body}`) }); } // signed too: a device takes orders from this Mac only
    return send(res, 404, { error: 'No.' });
  }
  async function rules(v, k) { const r = (v.rules ?? []).find((x) => x.part === k); if (!r) return; const x = v.values[k], hit = r.over ? x > r.at : x < r.at; if (hit && !r.was) d.tell({ title: v.name, body: `${v.parts.find((p) => p.id === k).name} is ${x}${v.parts.find((p) => p.id === k).unit}.` }); r.was = hit; }
  async function start() { if (server) return port; server = http.createServer((q, r) => { handle(q, r).catch(() => { if (!r.headersSent) send(r, 500, { error: 'It broke.' }); }); }); await new Promise((ok, no) => { server.once('error', (e) => { server = null; no(e); }); server.listen(d.port ?? PORT, ok); }); server.unref?.(); port = server.address().port; stopAd = d.advertise?.(port) ?? null; return port; }
  const stop = () => { stopAd?.(); stopAd = null; server?.closeAllConnections?.(); server?.close(); server = null; };
  const find = (q, kinds = null) => { const w = tidy(q).toLowerCase().replace(/^(?:my|the) /, ''), all = devs.flatMap((v) => v.parts.map((p) => ({ v, p }))).filter(({ p }) => !kinds || kinds(p.kind)), hit = (f) => all.filter(f); return hit(({ p }) => p.name.toLowerCase() === w)[0] ?? hit(({ v, p }) => `${v.name} ${p.name}`.toLowerCase() === w)[0] ?? hit(({ v, p }) => w.includes(v.name.toLowerCase()) && w.includes(p.name.toLowerCase()))[0] ?? hit(({ v, p }) => p.name.toLowerCase().includes(w) || (v.name.toLowerCase() === w && v.parts.length === 1))[0] ?? null; };
  /** Tells a part to do something. A careful one: only after his yes, for this one time. */
  async function set(x, value) {
    const { v, p } = x; if (['sensor', 'button'].includes(p.kind)) return `${p.name} only tells me things. I can’t set it.`; if (!live(v)) return `${v.name} is not answering. Check its power and Wi-Fi.`;
    if (p.careful && !await d.yes(`${p.name} on ${v.name} ${KINDS[p.kind]}. Set it to “${value}” now?`)) return 'I left it alone.'; const q = queue.get(v.id) ?? []; if (q.length > 20) return `${v.name} is still busy.`; q.push({ part: p.id, set: value }); queue.set(v.id, q); waiting.get(v.id)?.(); d.log?.('device', { event: 'set', careful: p.careful }); return p.kind === 'display' ? 'It is on the display.' : `${p.name}: ${value}.`;
  }
  return { start, stop, find, set, live, list: () => devs, on: () => !!st.on, address: () => (server ? `http://${homeAddress() ?? '?'}:${port}` : null),
    async turn(on) { st.on = on; if (on) { try { await start(); } catch { st.on = false; return 'I could not open the door for devices. Another program uses it.'; } } else stop(); await save(); return on ? 'Devices on your home network can connect now. Press Add a device for a code.' : 'Devices are off.'; },
    boot: () => (st.on ? start().catch(() => {}) : null),
    async code() { if (!st.on) await this.turn(true); code = { v: String(randomInt(100_000, 1_000_000)), at: now() }; d.changed?.(); return code.v; }, pairing: () => (code && now() - code.at < CODE_MS ? code.v : null),
    value(x) { const { v, p } = x, y = v.values[p.id]; return y === undefined ? `${p.name} has told me nothing yet.` : `${p.name}: ${y}${p.unit}${live(v) ? '' : ', but it has not answered for a while'}.`; },
    async bind(x, w) { x.v.on[x.p.id] = clip(w, 200); await save(); return `When you press ${x.p.name}: ${w}.`; }, async rule(x, over, at) { x.v.rules = [...(x.v.rules ?? []).filter((r) => r.part !== x.p.id), { part: x.p.id, over, at }]; await save(); return `I tell you when ${x.p.name} is ${over ? 'over' : 'under'} ${at}.`; },
    async drop(id) { const i = devs.findIndex((v) => v.id === id); if (i < 0) return null; const [v] = devs.splice(i, 1); queue.delete(id); await save(); return `${v.name} is removed. Its key no longer works.`; } };
}
export function parseDevice(said) {
  const t = tidy(said).replace(/[’]/g, "'"); let m; if (/^(?:show|list|what are)(?: me)? my devices$|^my devices$/i.test(t)) return { do: 'list' }; if (/^(?:add|connect|pair) (?:a |my )?(?:new )?(?:device|esp32|raspberry pi|board)$/i.test(t)) return { do: 'add' }; if ((m = /^turn (on|off) (?:the )?device hub$/i.exec(t))) return { do: 'hub', on: /on/i.test(m[1]) };
  if ((m = /^(?:make|write|give me)(?: me)? (?:the )?(?:code|firmware|sketch|program) for (?:an? |my )?(esp32|arduino|raspberry pi|pi)\b(?: (?:with|that has) (.{3,200}))?$/i.exec(t))) return { do: 'code', pi: /pi/i.test(m[1]), parts: m[2] ?? '' };
  if ((m = /^when i press (?:the |my )?(.{2,40}?)(?: button)?, (.{3,200})$/i.exec(t))) return { do: 'bind', part: m[1], words: m[2] }; if ((m = /^(?:tell me|warn me|alert me) when (?:the |my )?(.{2,40}?) is (over|above|under|below) (-?\d+(?:\.\d+)?)/i.exec(t))) return { do: 'rule', part: m[1], over: /over|above/i.test(m[2]), at: +m[3] };
  if ((m = /^(?:show|write|put) ["“]?(.{1,120}?)["”]? on (?:the |my )(.{2,40})$/i.exec(t))) return { do: 'set', part: m[2], value: m[1] }; if ((m = /^turn (on|off) (?:the |my )?(.{2,40})$|^turn (?:the |my )?(.{2,40}) (on|off)$/i.exec(t))) return { do: 'set', part: m[2] ?? m[3], value: (m[1] ?? m[4]).toLowerCase() }; if ((m = /^set (?:the |my )?(.{2,40}) to (.{1,60})$/i.exec(t))) return { do: 'set', part: m[1], value: m[2] };
  if ((m = /^(?:what(?:'s| is) (?:the |my )?|how (?:warm|cold|bright|humid) is (?:the |my )?|read (?:the |my )?)(.{2,40})$/i.exec(t))) return { do: 'value', part: m[1] }; return null;
}
/** The program for a Raspberry Pi (or any computer with Python 3, nothing to install): readings, a screen as text, a button as the Return key. */
export const piCode = ({ url, code, name = 'My Pi' }) => `#!/usr/bin/env python3
# ${name}: a part of Jarvis. Start it with:  python3 jarvis_pi.py
# The key is kept beside this file (jarvis_key.json). Delete that file to pair again.
import hashlib, hmac, json, os, threading, time, urllib.request, urllib.error
URL, CODE, NAME = ${JSON.stringify(url)}, ${JSON.stringify(code)}, ${JSON.stringify(name)}
KEYFILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "jarvis_key.json")
PARTS = [{"id": "temp", "kind": "sensor", "name": "Pi temperature", "unit": "°C"}, {"id": "screen", "kind": "display", "name": "Pi screen"}, {"id": "key", "kind": "button", "name": "Pi button"}]
lock = threading.Lock()
def post(path, data, me=None, wait=40):
    raw = json.dumps(data); head = {"Content-Type": "application/json"}; n = 0
    if me:
        with lock:
            me["n"] = n = max(me["n"] + 1, int(time.time() * 1000)); json.dump(me, open(KEYFILE, "w"))
        head.update({"X-Device": me["id"], "X-Count": str(n), "X-Sign": hmac.new(me["key"].encode(), f"{n}.{path}.{raw}".encode(), hashlib.sha256).hexdigest()})
    with urllib.request.urlopen(urllib.request.Request(URL + path, raw.encode(), head), timeout=wait) as r: return n, json.load(r)
def temperature():
    try: return int(open("/sys/class/thermal/thermal_zone0/temp").read()) / 1000
    except OSError: return 0
def show(text): print("JARVIS:", text, flush=True)          # change this to your own display
def orders(me):
    while True:
        try:
            n, r = post("/next", {}, me)
            good = hmac.new(me["key"].encode(), f"{n}.{json.dumps(r['do'], separators=(',', ':'), ensure_ascii=False)}".encode(), hashlib.sha256).hexdigest()
            if hmac.compare_digest(good, r["sign"]):
                for o in r["do"]:
                    if o["part"] == "screen": show(o["set"])
        except (urllib.error.URLError, OSError, ValueError): time.sleep(5)
def buttons(me):
    while True:
        try: input()
        except EOFError: return
        try: post("/event", {"part": "key"}, me)
        except (urllib.error.URLError, OSError): show("Jarvis is not there")
if os.path.exists(KEYFILE): me = json.load(open(KEYFILE))
else:
    _, r = post("/hello", {"code": CODE, "name": NAME, "board": "Raspberry Pi", "parts": PARTS}); me = {"id": r["id"], "key": r["key"], "n": 0}
    with os.fdopen(os.open(KEYFILE, os.O_WRONLY | os.O_CREAT, 0o600), "w") as f: json.dump(me, f)
show("connected")
threading.Thread(target=orders, args=(me,), daemon=True).start(); threading.Thread(target=buttons, args=(me,), daemon=True).start()
while True:
    try: post("/state", {"values": {"temp": round(temperature(), 1)}}, me)
    except (urllib.error.URLError, OSError): pass
    time.sleep(30)
`;
/** The sketch for an ESP32: the light on the board, its BOOT button, and a small OLED screen when there is one. UNTESTED on a real board. */
export const espCode = ({ url, code, name = 'My ESP32' }) => `// ${name}: a part of Jarvis (Arduino IDE, board "ESP32 Dev Module").
// Libraries to add (Tools, Manage Libraries): ArduinoJson, and for the screen: Adafruit SSD1306.
// Fill in your Wi-Fi here. This file stays on your computer: do not share it with the password in it.
#include <WiFi.h>
#include <HTTPClient.h>
#include <Preferences.h>
#include <ArduinoJson.h>
#include <mbedtls/md.h>
const char* WIFI = "YOUR WIFI NAME"; const char* PASS = "YOUR WIFI PASSWORD";
const String URL = ${JSON.stringify(url)}, CODE = ${JSON.stringify(code)};
#define LIGHT 2      // the blue light on most boards
#define BUTTON 0     // the button marked BOOT
#define SCREEN 1     // 0 when you have no OLED (128x64, SDA on 21, SCL on 22)
#if SCREEN
#include <Wire.h>
#include <Adafruit_SSD1306.h>
Adafruit_SSD1306 oled(128, 64, &Wire, -1);
#endif
Preferences keep; String id, key; uint64_t count = 0;
String sign(const String& t) { byte h[32]; mbedtls_md_hmac(mbedtls_md_info_from_type(MBEDTLS_MD_SHA256), (const byte*)key.c_str(), key.length(), (const byte*)t.c_str(), t.length(), h); String s; char b[3]; for (byte x : h) { sprintf(b, "%02x", x); s += b; } return s; }
void show(const String& t) { Serial.println(t);
#if SCREEN
  oled.clearDisplay(); oled.setCursor(0, 0); oled.setTextSize(t.length() < 40 ? 2 : 1); oled.print(t); oled.display();
#endif
}
String post(const String& path, const String& raw, bool known, uint32_t wait = 5000) {
  HTTPClient h; h.setTimeout(wait); h.begin(URL + path); h.addHeader("Content-Type", "application/json");
  if (known) { count++; if (count % 50 == 0) keep.putULong64("n", count + 100); String n = String(count); h.addHeader("X-Device", id); h.addHeader("X-Count", n); h.addHeader("X-Sign", sign(n + "." + path + "." + raw)); }
  int c = h.POST(raw); String r = c > 0 ? h.getString() : ""; h.end(); return c == 200 ? r : "";
}
void setup() {
  Serial.begin(115200); pinMode(LIGHT, OUTPUT); pinMode(BUTTON, INPUT_PULLUP);
#if SCREEN
  oled.begin(SSD1306_SWITCHCAPVCC, 0x3C); oled.setTextColor(SSD1306_WHITE);
#endif
  show("Wi-Fi..."); WiFi.begin(WIFI, PASS); while (WiFi.status() != WL_CONNECTED) delay(300);
  keep.begin("jarvis"); id = keep.getString("id"); key = keep.getString("key"); count = keep.getULong64("n", 0) + 100; keep.putULong64("n", count + 100);
  while (id == "") {
    String r = post("/hello", "{\\"code\\":\\"" + CODE + "\\",\\"name\\":${JSON.stringify(JSON.stringify(name)).slice(1, -1)},\\"board\\":\\"ESP32\\",\\"parts\\":[{\\"id\\":\\"light\\",\\"kind\\":\\"light\\",\\"name\\":\\"Desk light\\"},{\\"id\\":\\"screen\\",\\"kind\\":\\"display\\",\\"name\\":\\"Desk screen\\"},{\\"id\\":\\"boot\\",\\"kind\\":\\"button\\",\\"name\\":\\"Desk button\\"},{\\"id\\":\\"wifi\\",\\"kind\\":\\"sensor\\",\\"name\\":\\"Desk Wi-Fi\\",\\"unit\\":\\" dBm\\"}]}", false);
    JsonDocument j; if (r != "" && !deserializeJson(j, r)) { id = j["id"].as<String>(); key = j["key"].as<String>(); keep.putString("id", id); keep.putString("key", key); keep.putULong64("n", 0); count = 0; } else { show("Wrong code? Press Add a device in Jarvis."); delay(15000); }
  }
  show("Jarvis");
}
// The order list is asked for in short turns, so the button stays quick.
void loop() {
  static uint32_t said = 0; static bool down = false;
  bool b = digitalRead(BUTTON) == LOW; if (b && !down) post("/event", "{\\"part\\":\\"boot\\"}", true); down = b;
  if (said == 0 || millis() - said > 30000) { said = millis(); post("/state", "{\\"values\\":{\\"wifi\\":" + String(WiFi.RSSI()) + "}}", true); }
  static uint32_t asked = 0; if (millis() - asked > 1500) { asked = millis(); String r = post("/next", "{\\"quick\\":true}", true);
    int a = r.indexOf("\\"do\\":") + 5, z = r.indexOf(",\\"sign\\":"); JsonDocument j; // the list exactly as it was sent is what is signed
    if (r != "" && z > a && !deserializeJson(j, r) && j["sign"].as<String>() == sign(String(count) + "." + r.substring(a, z))) for (JsonObject o : j["do"].as<JsonArray>()) { String p = o["part"], v = o["set"]; if (p == "light") digitalWrite(LIGHT, v == "on"); if (p == "screen") show(v); } }
  delay(20);
}
`;
