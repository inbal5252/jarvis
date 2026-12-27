// roamies-pointer: the real mouse for hand mode (panel/hand.js, sidecar/handmac.mjs). One JSON order per line on stdin, until stdin closes.
//   {"m":"move","x":10,"y":20}   {"m":"down",...} {"m":"up",...}   {"m":"click",...,"n":2}   {"m":"right",...}   points from the main screen's top left
//   {"m":"scroll","dy":12}   {"m":"key","k":"c","mods":["cmd"]}   {"m":"media","k":"play"}   {"m":"volume","v":40}   {"m":"front"}   {"m":"type","t":"hello"}
// Says {"ready":true,"trusted":bool,"volume":n} once, and {"his":true} when he takes the trackpad himself: the hand then waits a moment.
// Only his own hand in hand mode, or his finger on his paired iPhone (sidecar/macpad.mjs), sends orders here; no model tool does.
import AppKit
import ApplicationServices
import Foundation

setvbuf(stdout, nil, _IOLBF, 0)
func say(_ o: [String: Any]) {
    guard let d = try? JSONSerialization.data(withJSONObject: o), let s = String(data: d, encoding: .utf8) else { return }
    print(s)
}

let source = CGEventSource(stateID: .hidSystemState)
var target: CGPoint? = nil
var at = CGEvent(source: nil)?.location ?? .zero
var posted = at
var holding = false
var waitUntil = Date.distantPast

func post(_ type: CGEventType, _ p: CGPoint, _ button: CGMouseButton = .left, _ count: Int = 1) {
    let e = CGEvent(mouseEventSource: source, mouseType: type, mouseCursorPosition: p, mouseButton: button)
    if type != .mouseMoved { e?.setIntegerValueField(.mouseEventClickState, value: Int64(count)) }
    e?.post(tap: .cghidEventTap)
    at = p
    posted = p
}
/// He moved the trackpad or mouse himself: he goes first.
func hisTurn() -> Bool {
    if let now = CGEvent(source: nil)?.location, !holding, hypot(now.x - posted.x, now.y - posted.y) > 6 {
        at = now
        posted = now
        target = nil
        waitUntil = Date().addingTimeInterval(1.2)
        say(["his": true, "x": Double(now.x), "y": Double(now.y)])
    }
    return Date() < waitUntil
}
func glide() {
    if hisTurn() { return }
    guard let t = target else { return }
    let dx = t.x - at.x, dy = t.y - at.y
    if hypot(dx, dy) < 0.4 { return }
    post(holding ? .leftMouseDragged : .mouseMoved, CGPoint(x: at.x + dx * 0.34, y: at.y + dy * 0.34))
}

let KEYS: [String: CGKeyCode] = [
    "a": 0, "c": 8, "v": 9, "z": 6, "t": 17, "3": 20, "+": 24, "-": 27, "return": 36, "tab": 48, "escape": 53,
    "delete": 51, "space": 49, "left": 123, "right": 124, "down": 125, "up": 126,
]
func key(_ name: String, _ mods: [String]) {
    guard let code = KEYS[name] else { return }
    var flags: CGEventFlags = []
    if mods.contains("cmd") { flags.insert(.maskCommand) }
    if mods.contains("ctrl") { flags.insert(.maskControl) }
    if mods.contains("shift") { flags.insert(.maskShift) }
    if (123...126).contains(Int(code)) { flags.insert(.maskSecondaryFn) }
    for down in [true, false] {
        let e = CGEvent(keyboardEventSource: source, virtualKey: code, keyDown: down)
        e?.flags = flags
        e?.post(tap: .cghidEventTap)
        Thread.sleep(forTimeInterval: 0.02)
    }
}
/// What he types on his iPhone, letter by letter, in any language, into whatever has the keyboard here.
func typeText(_ text: String) {
    for ch in text {
        if ch == "\n" { key("return", []); continue }
        let units = Array(String(ch).utf16)
        for down in [true, false] {
            let e = CGEvent(keyboardEventSource: source, virtualKey: 0, keyDown: down)
            e?.flags = []
            e?.keyboardSetUnicodeString(stringLength: units.count, unicodeString: units)
            e?.post(tap: .cghidEventTap)
        }
        Thread.sleep(forTimeInterval: 0.004)
    }
}
/// The keys on the top row: play, next song, brightness. The numbers are Apple's (IOKit, ev_keymap.h).
let MEDIA: [String: Int] = ["brighter": 2, "darker": 3, "mute": 7, "play": 16, "next": 17, "previous": 18]
func media(_ name: String) {
    guard let code = MEDIA[name] else { return }
    for down in [true, false] {
        let state = down ? 0xa : 0xb
        let e = NSEvent.otherEvent(
            with: .systemDefined, location: .zero, modifierFlags: NSEvent.ModifierFlags(rawValue: UInt(state << 8)), timestamp: 0,
            windowNumber: 0, context: nil, subtype: 8, data1: (code << 16) | (state << 8), data2: -1)
        e?.cgEvent?.post(tap: .cghidEventTap)
    }
}
func script(_ text: String) -> NSAppleEventDescriptor? {
    var err: NSDictionary?
    return NSAppleScript(source: text)?.executeAndReturnError(&err)
}
/// Jarvis was in front a moment ago: gives the keyboard back to the app whose window is on top.
func frontApp() {
    let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
    let mine = Set([ProcessInfo.processInfo.processIdentifier, getppid()])
    for w in list where (w[kCGWindowLayer as String] as? Int) == 0 {
        guard let pid = w[kCGWindowOwnerPID as String] as? Int32, !mine.contains(pid), let app = NSRunningApplication(processIdentifier: pid) else { continue }
        if app.activationPolicy != .regular || (app.localizedName ?? "").lowercased().hasPrefix("roamies") { continue }
        app.activate(options: [])
        return
    }
}

func handle(_ o: [String: Any]) {
    let p: CGPoint? = (o["x"] as? Double).flatMap { x in (o["y"] as? Double).map { CGPoint(x: x, y: $0) } }
    switch o["m"] as? String ?? "" {
    case "move":
        target = p
    case "down":
        if hisTurn() { return }
        guard let q = p else { return }
        post(.mouseMoved, q); post(.leftMouseDown, q); holding = true; target = q
    case "up":
        if !holding { return }
        holding = false
        post(.leftMouseUp, p ?? at)
    case "click":
        if hisTurn() { return }
        guard let q = p else { return }
        let n = min(3, max(1, o["n"] as? Int ?? 1))
        post(.mouseMoved, q); post(.leftMouseDown, q, .left, n); Thread.sleep(forTimeInterval: 0.03); post(.leftMouseUp, q, .left, n); target = q
    case "right":
        if hisTurn() { return }
        guard let q = p else { return }
        post(.mouseMoved, q); post(.rightMouseDown, q, .right); Thread.sleep(forTimeInterval: 0.03); post(.rightMouseUp, q, .right); target = q
    case "scroll":
        let dy = Int32(max(-200, min(200, o["dy"] as? Double ?? 0)))
        CGEvent(scrollWheelEvent2Source: source, units: .pixel, wheelCount: 1, wheel1: dy, wheel2: 0, wheel3: 0)?.post(tap: .cghidEventTap)
    case "key":
        key(o["k"] as? String ?? "", o["mods"] as? [String] ?? [])
    case "type":
        typeText(String((o["t"] as? String ?? "").prefix(1000)))
    case "media":
        media(o["k"] as? String ?? "")
    case "volume":
        _ = script("set volume output volume \(max(0, min(100, Int(o["v"] as? Double ?? 50))))")
    case "front":
        frontApp()
    default:
        break
    }
}

let timer = DispatchSource.makeTimerSource(queue: .main)
timer.schedule(deadline: .now(), repeating: .milliseconds(8))
timer.setEventHandler { glide() }
timer.resume()

DispatchQueue.global(qos: .userInteractive).async {
    while let line = readLine() {
        guard let d = line.data(using: .utf8), let o = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any] else { continue }
        DispatchQueue.main.async { handle(o) }
    }
    // Hand mode ended (or Jarvis did): never leave the mouse button down.
    DispatchQueue.main.async {
        if holding { post(.leftMouseUp, at) }
        exit(0)
    }
}
let screen = CGDisplayBounds(CGMainDisplayID())
say(["ready": true, "trusted": AXIsProcessTrusted(), "x": Double(at.x), "y": Double(at.y), "w": Double(screen.width), "h": Double(screen.height), "volume": Int(script("output volume of (get volume settings)")?.int32Value ?? 50)])
RunLoop.main.run()
