// roamies-ear: listens for a double clap while Jarvis is in standby (sidecar/standby.mjs starts and stops it).
// Only how loud and how sharp each 5 milliseconds are goes out, never sound: {"t":1234.5,"f":[[loudness,sharpness],...],"k":2.1}. What counts as
// a clap is decided in standby.mjs. Nothing is sent while the room is quiet. {"ready":true} once, {"error":"permission"|"no_input"} when it
// can't listen. Ends when stdin closes, and when the microphones change (standby.mjs starts it again).
import AVFoundation
import CoreAudio
import CoreGraphics
import Foundation

setvbuf(stdout, nil, _IOLBF, 0)
func say(_ o: [String: Any]) {
    guard let d = try? JSONSerialization.data(withJSONObject: o), let s = String(data: d, encoding: .utf8) else { return }
    print(s)
}

// The Mac's own mic, also while the default is a headset: a clap is heard in the room, and an open headset mic would spoil its sound.
enum Mics {
    private static func addr(_ sel: AudioObjectPropertySelector, _ scope: AudioObjectPropertyScope = kAudioObjectPropertyScopeGlobal) -> AudioObjectPropertyAddress {
        AudioObjectPropertyAddress(mSelector: sel, mScope: scope, mElement: kAudioObjectPropertyElementMain)
    }
    private static func defaultInput() -> AudioDeviceID? {
        var id = AudioDeviceID(0), size = UInt32(MemoryLayout<AudioDeviceID>.size)
        var a = addr(kAudioHardwarePropertyDefaultInputDevice)
        return AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &a, 0, nil, &size, &id) == noErr && id != 0 ? id : nil
    }
    private static func transport(_ dev: AudioDeviceID) -> UInt32? {
        var v = UInt32(0), size = UInt32(MemoryLayout<UInt32>.size)
        var a = addr(kAudioDevicePropertyTransportType)
        return AudioObjectGetPropertyData(dev, &a, 0, nil, &size, &v) == noErr ? v : nil
    }
    private static func hasInput(_ dev: AudioDeviceID) -> Bool {
        var size = UInt32(0)
        var a = addr(kAudioDevicePropertyStreams, kAudioDevicePropertyScopeInput)
        return AudioObjectGetPropertyDataSize(dev, &a, 0, nil, &size) == noErr && size > 0
    }
    private static func all() -> [AudioDeviceID] {
        var size = UInt32(0)
        var a = addr(kAudioHardwarePropertyDevices)
        guard AudioObjectGetPropertyDataSize(AudioObjectID(kAudioObjectSystemObject), &a, 0, nil, &size) == noErr else { return [] }
        var ids = [AudioDeviceID](repeating: 0, count: Int(size) / MemoryLayout<AudioDeviceID>.size)
        return AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &a, 0, nil, &size, &ids) == noErr ? ids : []
    }
    static func builtIn() -> AudioDeviceID? { all().first { transport($0) == kAudioDeviceTransportTypeBuiltIn && hasInput($0) } }
    static func use(_ dev: AudioDeviceID, on input: AVAudioInputNode) -> Bool {
        guard let unit = input.audioUnit else { return false }
        var id = dev
        return AudioUnitSetProperty(unit, kAudioOutputUnitProperty_CurrentDevice, kAudioUnitScope_Global, 0, &id, UInt32(MemoryLayout<AudioDeviceID>.size)) == noErr
    }
}

/// Cuts the sound into 5 ms pieces. Used from the audio thread only.
final class Meter {
    let size: Int, lag: Int
    var last: [Float], n = 0, sum: Float = 0, diff: Float = 0
    var frames: [[Double]] = [], done = 0.0, quiet = 1.0
    init(rate: Double) {
        size = max(1, Int(rate / 200))
        lag = max(1, Int((rate / 16000).rounded()))
        last = [Float](repeating: 0, count: lag)
    }
    func add(_ x: UnsafeMutablePointer<Float>, _ count: Int) {
        for i in 0 ..< count {
            let v = x[i], old = last[0]
            if lag > 1 { for k in 1 ..< lag { last[k - 1] = last[k] } }
            last[lag - 1] = v
            sum += v * v
            diff += (v - old) * (v - old)
            n += 1
            if n < size { continue }
            let loud = sqrt(sum / Float(n)), sharp = sum > 0 ? diff / sum : 0
            frames.append([(Double(loud) * 10000).rounded() / 10000, (Double(sharp) * 100).rounded() / 100])
            quiet = loud > 0.015 ? 0 : quiet + 0.005
            n = 0; sum = 0; diff = 0
            if frames.count >= 10 { flush() }
        }
    }
    func flush() {
        let start = done
        done += Double(frames.count) * 5
        if quiet < 1 {
            // A key or a mouse button sounds like a small clap: how long ago the last one was, in seconds.
            let key = CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: .keyDown)
            let press = CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: .leftMouseDown)
            say(["t": start, "f": frames, "k": min(60, max(0, min(key, press)))])
        }
        frames = []
    }
}

let engine = AVAudioEngine()
func listen() {
    let input = engine.inputNode
    if let mic = Mics.builtIn() { _ = Mics.use(mic, on: input) }
    let format = input.outputFormat(forBus: 0)
    guard format.sampleRate > 0, format.channelCount > 0 else { say(["error": "no_input"]); exit(2) }
    let meter = Meter(rate: format.sampleRate)
    input.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in
        guard let x = buffer.floatChannelData?[0] else { return }
        meter.add(x, Int(buffer.frameLength))
    }
    engine.prepare()
    do { try engine.start() } catch { say(["error": "no_input"]); exit(2) }
    say(["ready": true])
    // Its own start can report one change; a real one later means another microphone, so a fresh start.
    let from = Date()
    NotificationCenter.default.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: .main) { _ in
        if Date().timeIntervalSince(from) > 2 || !engine.isRunning { exit(3) }
    }
}

DispatchQueue.global().async {
    while readLine() != nil {}
    exit(0)
}
switch AVCaptureDevice.authorizationStatus(for: .audio) {
case .authorized:
    listen()
case .notDetermined:
    AVCaptureDevice.requestAccess(for: .audio) { ok in
        DispatchQueue.main.async { if ok { listen() } else { say(["error": "permission"]); exit(2) } }
    }
default:
    say(["error": "permission"])
    exit(2)
}
RunLoop.main.run()
