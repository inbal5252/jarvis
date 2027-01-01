// roamies-recall: the small helper behind screen memory and "watch me" (sidecar/recallwire.mjs).
//   roamies-recall state                 {"idle": seconds, "locked": bool, "asleep": bool, "sharing": bool}
//   roamies-recall ocr <picture>         {"text": "..."} (text read with macOS Vision; the picture is not kept)
//   roamies-recall click <x> <y> <count> [right]   one click at a screen point
//   roamies-recall watch <jarvisPid>     one JSON line for each click, typed text and shortcut, until stdin closes (15 minutes at most),
//                                        with a red "Jarvis is watching" sign on screen. Nothing typed in a password field is ever read.
import AppKit
import ApplicationServices
import Carbon.HIToolbox
import Foundation
import Vision

setvbuf(stdout, nil, _IOLBF, 0)

func emit(_ o: [String: Any]) {
    guard let d = try? JSONSerialization.data(withJSONObject: o), let s = String(data: d, encoding: .utf8) else { return }
    print(s)
    fflush(stdout)
}

func screenState() -> [String: Any] {
    let idle = CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: CGEventType(rawValue: ~0)!)
    let session = CGSessionCopyCurrentDictionary() as? [String: Any]
    let locked = (session?["CGSSessionScreenIsLocked"] as? Bool) ?? false
    let asleep = CGDisplayIsAsleep(CGMainDisplayID()) != 0
    let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]] ?? []
    var sharing = false
    for w in list {
        let owner = ((w[kCGWindowOwnerName as String] as? String) ?? "").lowercased()
        let name = ((w[kCGWindowName as String] as? String) ?? "").lowercased()
        if owner == "cpthost" || name.contains("is sharing your screen") || name.contains("is sharing a window")
            || name.hasPrefix("zoom share") || name.contains("sharing control") { sharing = true }
    }
    return ["idle": idle, "locked": locked, "asleep": asleep, "sharing": sharing]
}

func readPicture(_ path: String) -> String {
    guard let img = NSImage(contentsOfFile: path), let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else { return "" }
    let req = VNRecognizeTextRequest()
    req.recognitionLevel = .accurate
    req.usesLanguageCorrection = true
    try? VNImageRequestHandler(cgImage: cg, options: [:]).perform([req])
    var lines: [String] = []
    for obs in req.results ?? [] {
        if let c = obs.topCandidates(1).first { lines.append(c.string) }
    }
    return lines.joined(separator: "\n")
}

func clickAt(_ x: Double, _ y: Double, _ count: Int, _ right: Bool) {
    let p = CGPoint(x: x, y: y)
    let src = CGEventSource(stateID: .hidSystemState)
    for i in 1...max(1, min(count, 3)) {
        let kinds: [CGEventType] = right ? [.rightMouseDown, .rightMouseUp] : [.leftMouseDown, .leftMouseUp]
        for kind in kinds {
            let e = CGEvent(mouseEventSource: src, mouseType: kind, mouseCursorPosition: p, mouseButton: right ? .right : .left)
            e?.setIntegerValueField(.mouseEventClickState, value: Int64(i))
            e?.post(tap: .cghidEventTap)
            Thread.sleep(forTimeInterval: 0.03)
        }
    }
}

// ---------- accessibility ----------

func axStr(_ e: AXUIElement, _ name: String) -> String {
    var v: CFTypeRef?
    guard AXUIElementCopyAttributeValue(e, name as CFString, &v) == .success, let s = v as? String else { return "" }
    return s
}
func axEl(_ e: AXUIElement, _ name: String) -> AXUIElement? {
    var v: CFTypeRef?
    guard AXUIElementCopyAttributeValue(e, name as CFString, &v) == .success, let x = v, CFGetTypeID(x) == AXUIElementGetTypeID() else { return nil }
    return (x as! AXUIElement)
}
func axKids(_ e: AXUIElement) -> [AXUIElement] {
    var v: CFTypeRef?
    guard AXUIElementCopyAttributeValue(e, kAXChildrenAttribute as CFString, &v) == .success, let k = v as? [AXUIElement] else { return [] }
    return k
}
func axFrame(_ e: AXUIElement) -> CGRect? {
    var p: CFTypeRef?
    var s: CFTypeRef?
    guard AXUIElementCopyAttributeValue(e, kAXPositionAttribute as CFString, &p) == .success,
          AXUIElementCopyAttributeValue(e, kAXSizeAttribute as CFString, &s) == .success,
          let pv = p, let sv = s, CFGetTypeID(pv) == AXValueGetTypeID(), CFGetTypeID(sv) == AXValueGetTypeID() else { return nil }
    var pt = CGPoint.zero
    var sz = CGSize.zero
    guard AXValueGetValue(pv as! AXValue, .cgPoint, &pt), AXValueGetValue(sv as! AXValue, .cgSize, &sz) else { return nil }
    return CGRect(origin: pt, size: sz)
}
func isSecure(_ e: AXUIElement) -> Bool {
    return axStr(e, kAXRoleAttribute) == "AXSecureTextField" || axStr(e, kAXSubroleAttribute) == "AXSecureTextField"
}
/// The element's name. Never the value of a field: that is what someone wrote in it.
func nameOf(_ e: AXUIElement) -> String {
    for a in [kAXTitleAttribute, kAXDescriptionAttribute, "AXPlaceholderValue", kAXHelpAttribute] {
        let s = axStr(e, a)
        if !s.isEmpty { return s }
    }
    if let t = axEl(e, kAXTitleUIElementAttribute) {
        let s = axStr(t, kAXValueAttribute)
        if !s.isEmpty { return s }
    }
    return ""
}
/// What was clicked: its own name, else the text on it, else that of the thing around it.
func describe(_ e: AXUIElement) -> (String, String) {
    let first = axStr(e, kAXRoleAttribute)
    var cur: AXUIElement? = e
    var steps = 0
    while let el = cur, steps < 4 {
        let role = axStr(el, kAXRoleAttribute)
        if role == "AXWindow" || role == "AXApplication" || role == "AXWebArea" { break }
        var label = nameOf(el)
        if label.isEmpty && role == "AXStaticText" { label = axStr(el, kAXValueAttribute) }
        if label.isEmpty && ["AXButton", "AXRow", "AXCell", "AXLink", "AXMenuItem"].contains(role) {
            for k in axKids(el).prefix(8) where axStr(k, kAXRoleAttribute) == "AXStaticText" {
                label = axStr(k, kAXValueAttribute)
                if !label.isEmpty { break }
            }
        }
        if !label.isEmpty { return (first, String(label.prefix(100))) }
        cur = axEl(el, kAXParentAttribute)
        steps += 1
    }
    return (first, "")
}

// ---------- watching ----------

final class Watcher {
    let jarvisPid: pid_t
    var typed = ""
    var typedField = ""
    var typedApp = ""
    var toldSecret = false
    var lastFile = ""
    var monitor: Any?
    var sign: NSPanel?

    init(_ pid: pid_t) { jarvisPid = pid }

    func isJarvis(_ pid: pid_t) -> Bool {
        if pid == jarvisPid || pid == ProcessInfo.processInfo.processIdentifier { return true }
        let a = NSRunningApplication(processIdentifier: pid)
        let n = (a?.localizedName ?? "").lowercased()
        return a?.bundleIdentifier == "com.kenkai.roamies" || n.contains("roamies") || n == "jarvis"
    }

    func flush() {
        if !typed.isEmpty { emit(["ev": "type", "app": typedApp, "field": typedField, "text": typed]) }
        typed = ""
    }

    func secret(_ app: String) {
        typed = ""
        if !toldSecret { emit(["ev": "secret", "app": app]) }
        toldSecret = true
    }

    func focused() -> AXUIElement? { return axEl(AXUIElementCreateSystemWide(), kAXFocusedUIElementAttribute) }

    /// A little after a click or Tab: is the cursor now in a password field?
    func lookForSecret() {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) {
            let app = NSWorkspace.shared.frontmostApplication?.localizedName ?? "?"
            if let f = self.focused(), isSecure(f) { self.secret(app) }
        }
    }

    /// The document open in the front window, when it says which.
    func lookForFile() {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) {
            guard let a = NSWorkspace.shared.frontmostApplication, !self.isJarvis(a.processIdentifier) else { return }
            let ax = AXUIElementCreateApplication(a.processIdentifier)
            guard let w = axEl(ax, kAXFocusedWindowAttribute) else { return }
            let doc = axStr(w, "AXDocument")
            if doc.hasPrefix("file://"), doc != self.lastFile, let u = URL(string: doc) {
                self.lastFile = doc
                emit(["ev": "file", "app": a.localizedName ?? "?", "path": u.path])
            }
        }
    }

    func click(_ ev: NSEvent) {
        let loc = NSEvent.mouseLocation
        let height = NSScreen.screens.first?.frame.maxY ?? 0
        let p = CGPoint(x: loc.x, y: height - loc.y)
        let front = NSWorkspace.shared.frontmostApplication
        var el: AXUIElement?
        _ = AXUIElementCopyElementAtPosition(AXUIElementCreateSystemWide(), Float(p.x), Float(p.y), &el)
        var pid = front?.processIdentifier ?? 0
        if let e = el { AXUIElementGetPid(e, &pid) }
        if isJarvis(pid) { return }
        flush()
        toldSecret = false
        let app = NSRunningApplication(processIdentifier: pid)
        let appName = app?.localizedName ?? front?.localizedName ?? "?"
        var o: [String: Any] = ["ev": "click", "app": appName, "bundle": app?.bundleIdentifier ?? "",
                                "x": Int(p.x), "y": Int(p.y), "count": ev.clickCount,
                                "button": ev.type == .rightMouseDown ? "right" : "left"]
        if let e = el {
            let (role, label) = describe(e)
            o["role"] = role
            o["label"] = label
            if isSecure(e) { o["secure"] = true }
        }
        let ax = AXUIElementCreateApplication(pid)
        if let w = axEl(ax, kAXFocusedWindowAttribute) {
            o["win"] = axStr(w, kAXTitleAttribute)
            if let f = axFrame(w) {
                o["rx"] = Int(p.x - f.minX)
                o["ry"] = Int(p.y - f.minY)
                o["ww"] = Int(f.width)
                o["wh"] = Int(f.height)
            }
        }
        emit(o)
        lookForSecret()
        lookForFile()
    }

    func key(_ ev: NSEvent) {
        let front = NSWorkspace.shared.frontmostApplication
        let appName = front?.localizedName ?? "?"
        let field = focused()
        var pid = front?.processIdentifier ?? 0
        if let f = field { AXUIElementGetPid(f, &pid) }
        if isJarvis(pid) { return }
        if IsSecureEventInputEnabled() || (field.map { isSecure($0) } ?? false) {
            secret(appName)
            return
        }
        let mods = ev.modifierFlags
        let command = mods.contains(.command)
        let control = mods.contains(.control)
        let shift = mods.contains(.shift)
        let names: [UInt16: String] = [36: "return", 76: "return", 48: "tab", 53: "escape", 51: "delete", 117: "forwarddelete",
                                       123: "left", 124: "right", 125: "down", 126: "up", 116: "pageup", 121: "pagedown", 115: "home", 119: "end"]
        let code = ev.keyCode
        var prefix = ""
        if command { prefix += "cmd+" }
        if control { prefix += "ctrl+" }
        if mods.contains(.option) && (command || control) { prefix += "opt+" }
        if shift { prefix += "shift+" }
        if command || control {
            var k = names[code] ?? (ev.charactersIgnoringModifiers ?? "").lowercased()
            if code == 49 { k = "space" }
            if k.isEmpty { return }
            flush()
            emit(["ev": "key", "app": appName, "combo": prefix + k])
            return
        }
        if code == 51 {
            if typed.isEmpty { emit(["ev": "key", "app": appName, "combo": "delete"]) } else { typed.removeLast() }
            return
        }
        if let k = names[code] {
            if k == "return" && shift { typed += "\n"; return }
            flush()
            emit(["ev": "key", "app": appName, "combo": prefix + k])
            if k == "tab" || k == "return" { toldSecret = false; lookForSecret() }
            return
        }
        let chars = (ev.characters ?? "").unicodeScalars.filter { $0.value >= 32 && !($0.value >= 0xF700 && $0.value <= 0xF8FF) }
        if chars.isEmpty { return }
        if typed.isEmpty {
            typedApp = appName
            typedField = field.map { String(nameOf($0).prefix(100)) } ?? ""
        }
        typed += String(String.UnicodeScalarView(chars))
        if typed.count > 4000 { flush() }
    }

    func showSign() {
        let w: CGFloat = 400
        let h: CGFloat = 34
        let screen = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let p = NSPanel(contentRect: NSRect(x: screen.midX - w / 2, y: screen.minY + 24, width: w, height: h) /* 1 Jan: at the bottom, so it no longer covers the pill at the top */,
                        styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        p.level = .statusBar
        p.isOpaque = false
        p.backgroundColor = .clear
        p.ignoresMouseEvents = true
        p.hidesOnDeactivate = false
        p.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        let box = NSView(frame: NSRect(x: 0, y: 0, width: w, height: h))
        box.wantsLayer = true
        box.layer?.backgroundColor = NSColor.systemRed.cgColor
        box.layer?.cornerRadius = 17
        let text = NSTextField(labelWithString: "● Jarvis is watching. Say “done” when you finish.")
        text.textColor = .white
        text.font = NSFont.boldSystemFont(ofSize: 13)
        text.alignment = .center
        text.frame = NSRect(x: 8, y: 8, width: w - 16, height: 18)
        box.addSubview(text)
        p.contentView = box
        p.orderFrontRegardless()
        sign = p
    }

    func start() {
        showSign()
        monitor = NSEvent.addGlobalMonitorForEvents(matching: [.leftMouseDown, .rightMouseDown, .keyDown]) { ev in
            if ev.type == .keyDown { self.key(ev) } else { self.click(ev) }
        }
        guard monitor != nil else {
            sign?.close()
            emit(["ev": "error", "error": "no-access"])
            exit(0)
        }
        NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main) { note in
            guard let a = note.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication, !self.isJarvis(a.processIdentifier) else { return }
            self.flush()
            self.toldSecret = false
            emit(["ev": "app", "app": a.localizedName ?? "?", "bundle": a.bundleIdentifier ?? ""])
            self.lookForFile()
        }
        DispatchQueue.global().async {
            while readLine() != nil {}
            DispatchQueue.main.async { self.flush(); exit(0) }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 900) {
            self.flush()
            emit(["ev": "timeout"])
            exit(0)
        }
        emit(["ev": "ready"])
    }
}

// ---------- commands ----------

let args = Array(CommandLine.arguments.dropFirst())
switch args.first ?? "" {
case "state":
    emit(screenState())
case "ocr":
    emit(["text": args.count > 1 ? readPicture(args[1]) : ""])
case "click":
    if args.count >= 3, let x = Double(args[1]), let y = Double(args[2]), AXIsProcessTrusted() {
        clickAt(x, y, args.count > 3 ? (Int(args[3]) ?? 1) : 1, args.count > 4 && args[4] == "right")
        emit(["ok": true])
    } else {
        emit(["ok": false])
    }
case "watch":
    if !AXIsProcessTrusted() {
        emit(["ev": "error", "error": "no-access"])
        exit(0)
    }
    let app = NSApplication.shared
    app.setActivationPolicy(.accessory)
    let watcher = Watcher(args.count > 1 ? (pid_t(args[1]) ?? 0) : 0)
    watcher.start()
    app.run()
default:
    emit(["ok": false, "error": "unknown command"])
}
