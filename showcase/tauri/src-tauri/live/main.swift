// roamies-live: this Mac's main screen as live H.264 video on stdout, for the phone app's Watch (sidecar/livescreen.mjs starts and stops it).
//   roamies-live <width> <frames per second> <bits per second>
// Each message: 4 bytes length of the rest, 1 byte kind, 8 bytes time in microseconds, then the data (numbers big-endian).
//   kind 1: JSON { codec, width, height, avcC (base64) }   2: a frame that stands on its own   3: a frame that builds on the last
// Password managers are left out of the picture altogether. It ends when stdin closes, so it never outlives Jarvis.
import AppKit
import CoreMedia
import Foundation
import ScreenCaptureKit
import VideoToolbox

let PRIVATE_APPS = ["1password", "bitwarden", "lastpass", "dashlane", "keepass", "enpass", "keychain access", "passwords", "proton pass", "nordpass", "roboform", "keeper"]
func isPrivateApp(_ name: String) -> Bool {
    let n = name.lowercased()
    return PRIVATE_APPS.contains { $0 == "passwords" || $0 == "keeper" ? n == $0 : n.contains($0) }
}
func die(_ why: String) -> Never {
    FileHandle.standardError.write(Data((why + "\n").utf8))
    exit(2)
}
func bigEndian<T: FixedWidthInteger>(_ value: T) -> Data {
    var v = value.bigEndian
    return withUnsafeBytes(of: &v) { Data($0) }
}

final class LiveScreen: NSObject, SCStreamOutput, SCStreamDelegate {
    private let queue = DispatchQueue(label: "roamies.live")
    private var stream: SCStream?
    private var encoder: VTCompressionSession?
    private var sentSetup = false
    private var hidden = Set<pid_t>()
    private var width = 0
    private var height = 0
    private var last: CVImageBuffer? // the newest picture, sent again on a still screen (used on `queue` only)
    private var lastSent = 0.0

    private func filter() async throws -> (SCContentFilter, SCDisplay, Set<pid_t>) {
        let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: false)
        guard let display = content.displays.first(where: { $0.displayID == CGMainDisplayID() }) ?? content.displays.first else { die("no display") }
        let apps = content.applications.filter { isPrivateApp($0.applicationName) }
        return (SCContentFilter(display: display, excludingApplications: apps, exceptingWindows: []), display, Set(apps.map { $0.processID }))
    }

    func start(maxWidth: Int, fps: Int, bitrate: Int) async throws {
        let (what, display, apps) = try await filter()
        hidden = apps
        width = min(maxWidth, max(2, display.width)) & ~1
        height = Int((Double(width) * Double(display.height) / Double(max(1, display.width))).rounded()) & ~1

        var session: VTCompressionSession?
        let made = VTCompressionSessionCreate(allocator: nil, width: Int32(width), height: Int32(height), codecType: kCMVideoCodecType_H264, encoderSpecification: nil, imageBufferAttributes: nil, compressedDataAllocator: nil, outputCallback: nil, refcon: nil, compressionSessionOut: &session)
        guard made == noErr, let enc = session else { die("no video encoder (\(made))") }
        _ = VTSessionSetProperty(enc, key: kVTCompressionPropertyKey_RealTime, value: kCFBooleanTrue)
        _ = VTSessionSetProperty(enc, key: kVTCompressionPropertyKey_AllowFrameReordering, value: kCFBooleanFalse)
        _ = VTSessionSetProperty(enc, key: kVTCompressionPropertyKey_ProfileLevel, value: kVTProfileLevel_H264_Main_AutoLevel)
        _ = VTSessionSetProperty(enc, key: kVTCompressionPropertyKey_AverageBitRate, value: NSNumber(value: bitrate))
        _ = VTSessionSetProperty(enc, key: kVTCompressionPropertyKey_ExpectedFrameRate, value: NSNumber(value: fps))
        _ = VTSessionSetProperty(enc, key: kVTCompressionPropertyKey_MaxKeyFrameIntervalDuration, value: NSNumber(value: 3))
        _ = VTCompressionSessionPrepareToEncodeFrames(enc)
        encoder = enc

        let c = SCStreamConfiguration()
        c.width = width
        c.height = height
        c.minimumFrameInterval = CMTime(value: 1, timescale: CMTimeScale(fps))
        c.pixelFormat = kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange
        c.showsCursor = true
        c.queueDepth = 5
        let s = SCStream(filter: what, configuration: c, delegate: self)
        try s.addStreamOutput(self, type: .screen, sampleHandlerQueue: queue)
        try await s.startCapture()
        stream = s
        // A password manager opened while he watches is taken out too.
        while true {
            try await Task.sleep(nanoseconds: 1_000_000_000)
            queue.async { [weak self] in self?.again() }
            if let (next, _, now) = try? await filter(), now != hidden {
                hidden = now
                try? await s.updateContentFilter(next)
            }
        }
    }

    func stream(_ stream: SCStream, didStopWithError error: Error) { die("stopped: \(error.localizedDescription)") }

    func stream(_ stream: SCStream, didOutputSampleBuffer sample: CMSampleBuffer, of type: SCStreamOutputType) {
        // Only frames where something changed carry a picture; a still screen costs nothing.
        guard type == .screen, let enc = encoder, let image = CMSampleBufferGetImageBuffer(sample) else { return }
        last = image
        encode(enc, image, at: CMSampleBufferGetPresentationTimeStamp(sample), whole: false)
    }

    /// A still screen sends nothing new, so whoever joins late or missed a frame would wait for ever: a whole picture every 3 seconds.
    private func again() {
        let now = CMClockGetTime(CMClockGetHostTimeClock())
        guard let enc = encoder, let image = last, CMTimeGetSeconds(now) - lastSent >= 3 else { return }
        encode(enc, image, at: now, whole: true)
    }

    private func encode(_ enc: VTCompressionSession, _ image: CVImageBuffer, at time: CMTime, whole: Bool) {
        lastSent = CMTimeGetSeconds(CMClockGetTime(CMClockGetHostTimeClock()))
        let options: CFDictionary? = whole ? [kVTEncodeFrameOptionKey_ForceKeyFrame: true] as CFDictionary : nil
        _ = VTCompressionSessionEncodeFrame(enc, imageBuffer: image, presentationTimeStamp: time, duration: .invalid, frameProperties: options, infoFlagsOut: nil) { [weak self] status, _, coded in
            guard status == noErr, let coded, let self else { return }
            self.queue.async { self.write(coded) }
        }
    }

    private func write(_ coded: CMSampleBuffer) {
        guard CMSampleBufferDataIsReady(coded), let block = CMSampleBufferGetDataBuffer(coded) else { return }
        let info = (CMSampleBufferGetSampleAttachmentsArray(coded, createIfNecessary: false) as? [[CFString: Any]])?.first
        let key = !((info?[kCMSampleAttachmentKey_NotSync] as? Bool) ?? false)
        if key, !sentSetup {
            guard let format = CMSampleBufferGetFormatDescription(coded),
                  let atoms = CMFormatDescriptionGetExtension(format, extensionKey: kCMFormatDescriptionExtension_SampleDescriptionExtensionAtoms) as? [String: Any],
                  let avcC = atoms["avcC"] as? Data, avcC.count > 6 else { return }
            let b = [UInt8](avcC.prefix(4))
            let setup: [String: Any] = ["codec": String(format: "avc1.%02x%02x%02x", b[1], b[2], b[3]), "width": width, "height": height, "avcC": avcC.base64EncodedString()]
            guard let json = try? JSONSerialization.data(withJSONObject: setup) else { return }
            put(1, 0, json)
            sentSetup = true
        }
        guard sentSetup else { return }
        let size = CMBlockBufferGetDataLength(block)
        guard size > 0 else { return }
        var data = Data(count: size)
        let copied = data.withUnsafeMutableBytes { CMBlockBufferCopyDataBytes(block, atOffset: 0, dataLength: size, destination: $0.baseAddress!) }
        guard copied == noErr else { return }
        put(key ? 2 : 3, UInt64(max(0, CMTimeGetSeconds(CMSampleBufferGetPresentationTimeStamp(coded))) * 1_000_000), data)
    }

    private func put(_ kind: UInt8, _ time: UInt64, _ data: Data) {
        var m = bigEndian(UInt32(9 + data.count))
        m.append(kind)
        m.append(bigEndian(time))
        m.append(data)
        FileHandle.standardOutput.write(m)
    }
}

signal(SIGPIPE, SIG_DFL)
_ = NSApplication.shared // a window server connection, which screen capture needs in a plain helper
let numbers = CommandLine.arguments.dropFirst().compactMap { Int($0) }
let wide = min(1920, max(320, numbers.first ?? 1280)), rate = min(30, max(1, numbers.dropFirst().first ?? 12)), bits = min(8_000_000, max(200_000, numbers.dropFirst(2).first ?? 1_500_000))
Thread.detachNewThread {
    while !FileHandle.standardInput.availableData.isEmpty {}
    exit(0)
}
let live = LiveScreen()
Task {
    do { try await live.start(maxWidth: wide, fps: rate, bitrate: bits) } catch { die("could not start: \(error.localizedDescription)") }
}
RunLoop.main.run()
