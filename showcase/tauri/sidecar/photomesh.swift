// Input is a disposable directory containing only images the user picked.
import Foundation
import RealityKit

func fail(_ message: String) -> Never {
    FileHandle.standardError.write(Data(message.utf8))
    exit(2)
}
if #available(macOS 12, *) {
    guard PhotogrammetrySession.isSupported else { fail("unsupported") }
    if CommandLine.arguments.last == "--check" { print("ready"); exit(0) }
    let root = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
    let output = root.appendingPathComponent("model.usdz")
    do {
        var config = PhotogrammetrySession.Configuration()
        config.sampleOrdering = .unordered
        let session = try PhotogrammetrySession(input: root.appendingPathComponent("images"), configuration: config)
        try session.process(requests: [.modelFile(url: output, detail: .reduced)])
        for try await event in session.outputs {
            switch event {
            case .requestError: fail("photos")
            case .processingComplete:
                if FileManager.default.fileExists(atPath: output.path) { print("ok"); exit(0) }
                fail("no mesh")
            case .processingCancelled: fail("cancelled")
            default: break
            }
        }
    } catch { fail("photos") }
}
fail("unsupported")
