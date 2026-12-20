import Foundation

enum Mode: String, CaseIterable, Codable, Identifiable {
    case video, audio, gif, subtitle
    var id: Self { self }
    @MainActor var title: String {
        switch self {
        case .video: L("视频", "Video")
        case .audio: L("音频", "Audio")
        case .gif: "GIF"
        case .subtitle: L("字幕", "Subtitles")
        }
    }
    var icon: String {
        switch self {
        case .video: "play.rectangle"
        case .audio: "music.note"
        case .gif: "photo"
        case .subtitle: "captions.bubble"
        }
    }
}

struct Media: Decodable, Identifiable {
    struct Video: Decodable {
        let width: Int
        let height: Int
        let fps: Double
        let codec: String
        let sourceBitrate: Double
        let duration: Double
        let hdr: Bool
        let fastScales: [Double]

        func isUpscaling(to resolution: String) -> Bool {
            (Int(resolution) ?? 0) > min(width, height)
        }

        @MainActor var resolutionChoices: [(String, String)] {
            var choices = [("source", L("原始", "Original") + " · \(width) × \(height)")]
            guard !hdr, width > 0, height > 0 else { return choices }
            let short = min(width, height)
            let long = max(width, height)
            // Match the encoder's even rounding, including 854 × 480 → 1920 × 1080.
            let atLimit = Double(short) * 1920 / Double(long)
            let maxShort = Int((atLimit / 2).rounded()) * 2
            for edge in [480, 720, 1080, 1440, 2160] {
                if edge == short { continue }
                if edge > short {
                    guard edge <= 1080, long < 1920 else { break }
                    if edge >= maxShort {
                        choices.append((String(edge), edge == maxShort ? "\(edge)p" : L("长边 1920", "Long edge 1920")))
                        break
                    }
                }
                choices.append((String(edge), edge == 2160 ? "2160p / 4K" : "\(edge)p"))
            }
            return choices
        }
    }
    struct Audio: Decodable {
        let codec: String
        let channels: Int?
        let sampleRate: Int
        let sourceBitrate: Double
    }
    struct Subtitle: Decodable, Identifiable {
        var id: Int { index }
        let index: Int
        let codec: String
        let language: String
        let title: String
        let supported: Bool
    }
    var id: String { path }
    var url: URL { URL(fileURLWithPath: path) }
    let path: String
    let name: String
    let size: Int64
    let duration: Double
    let video: Video?
    let audio: Audio?
    let audioCount: Int
    let subtitles: [Subtitle]
}

struct Options: Encodable, Equatable {
    var mode = Mode.video
    var format = "mp4"
    var resolution = "source"
    var upscale = "lanczos"
    var codec = "source"
    var bitrate = "source"
    var audioBitrate = "source"
    var sampleRate = "source"
    var audioFormat = "mp3"
    var gifSize = "480"
    var gifStart = 0.0
    var gifDuration = 10.0
    var subtitleIndex = -1
    var coverPath: String?
    var engine = "auto"

    mutating func prepareResolution(from previous: Media.Video?, to next: Media.Video?) {
        // Preserve valid downscales. Enlargement is always an explicit per-file choice.
        upscale = "lanczos"
        guard let next, let edge = Int(resolution) else { resolution = "source"; return }
        if next.hdr || edge >= min(next.width, next.height) || previous?.isUpscaling(to: resolution) == true {
            resolution = "source"
        }
    }
}

struct Plan: Decodable {
    struct Dimensions: Decodable, Equatable { let width, height: Int }
    struct Presets: Decodable {
        let source, low, recommended, high: Double
        let limitedBySource: Bool
    }
    struct Video: Decodable {
        let copy: Bool
        let codec: String
        let bitrate: Double
        let presets: Presets
    }
    struct Audio: Decodable {
        let copy: Bool
        let codec: String
        let bitrate: Double
        let sampleRate: Int
    }
    let route: String
    let `extension`: String
    let duration: Double
    let dimensions: Dimensions?
    let video: Video?
    let audio: Audio?
    let estimatedSize: Int64?
}

struct Hardware: Decodable { let h264, hevc: Bool }
struct Thumbnail: Decodable { let seconds: Double; let url: String? }
struct ExportResult: Decodable { let path: String; let size: Int64; let route: String }
struct ExportProgress: Decodable {
    let seconds: Double?
    let speed: String?
    let route: String
    let duration: Double
    let notice: String?
}

struct EngineError: LocalizedError {
    let message: String
    var errorDescription: String? { message }
    init(_ message: String) { self.message = message }
}

@MainActor
final class Engine {
    private struct Request<Payload: Encodable>: Encodable {
        let id: UUID
        let action: String
        let payload: Payload
    }
    private struct Response<Value: Decodable>: Decodable {
        let value: Value?
        let error: String?
    }
    private struct Pending {
        let finish: (Result<Data, Error>) -> Void
        let progress: ((ExportProgress) -> Void)?
    }
    private let process = Process()
    private let input = Pipe()
    private let output = Pipe()
    private var pending: [UUID: Pending] = [:]

    init(resources: URL) throws {
        process.executableURL = resources.appendingPathComponent("engine/node")
        process.arguments = [resources.appendingPathComponent("core/native-worker.cjs").path]
        var environment = ProcessInfo.processInfo.environment
        environment.removeValue(forKey: "NODE_OPTIONS")
        environment.removeValue(forKey: "NODE_PATH")
        environment["QUICK_CONVERTER_ENGINE"] = resources.appendingPathComponent("engine").path
        process.environment = environment
        process.standardInput = input
        process.standardOutput = output
        let reader = output.fileHandleForReading
        try process.run()
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            var buffer = Data()
            while true {
                let chunk = reader.availableData
                if chunk.isEmpty { break }
                buffer.append(chunk)
                while let end = buffer.firstIndex(of: 10) {
                    let line = Data(buffer[..<end])
                    buffer.removeSubrange(...end)
                    DispatchQueue.main.async { [weak self] in self?.receive(line) }
                }
            }
            DispatchQueue.main.async { [weak self] in self?.stopped() }
        }
    }

    func close() {
        try? input.fileHandleForWriting.close()
    }

    func call<Value: Decodable, Payload: Encodable>(
        _ action: String, _ payload: Payload, progress: ((ExportProgress) -> Void)? = nil
    ) async throws -> Value {
        let id = UUID()
        return try await withTaskCancellationHandler {
            try Task.checkCancellation()
            let data = try await withCheckedThrowingContinuation { continuation in
                pending[id] = Pending(finish: { continuation.resume(with: $0) }, progress: progress)
                do { try write(Request(id: id, action: action, payload: payload)) }
                catch { pending.removeValue(forKey: id)?.finish(.failure(error)) }
            }
            if Task.isCancelled { throw CancellationError() }
            let response = try JSONDecoder().decode(Response<Value>.self, from: data)
            if let error = response.error { throw EngineError(error) }
            if let value = response.value { return value }
            return try JSONDecoder().decode(Value.self, from: Data("null".utf8))
        } onCancel: {
            Task { @MainActor in self.cancel(id) }
        }
    }

    private func write<Payload: Encodable>(_ request: Request<Payload>) throws {
        guard process.isRunning else { throw EngineError("本地转换引擎已停止，请重新打开应用") }
        var data = try JSONEncoder().encode(request)
        data.append(10)
        try input.fileHandleForWriting.write(contentsOf: data)
    }

    private func cancel(_ id: UUID) {
        guard pending[id] != nil else { return }
        try? write(Request(id: id, action: "cancel", payload: false))
    }

    private func receive(_ data: Data) {
        struct Header: Decodable { let id: UUID; let progress: ExportProgress? }
        guard let header = try? JSONDecoder().decode(Header.self, from: data) else { return }
        if let progress = header.progress { pending[header.id]?.progress?(progress) }
        else { pending.removeValue(forKey: header.id)?.finish(.success(data)) }
    }

    private func stopped() {
        let requests = pending.values
        pending.removeAll()
        requests.forEach { $0.finish(.failure(EngineError("本地转换引擎已停止，请重新打开应用"))) }
    }
}

struct PlanRequest: Encodable { let options: Options }
struct FrameRequest: Encodable { let seconds: Double; var direction: Int?; var output: String? }
struct ExportRequest: Encodable {
    let options: Options
    let output: String
    let expectedTarget: String?

    func encode(to encoder: Encoder) throws {
        enum Keys: CodingKey { case options, output, expectedTarget }
        var values = encoder.container(keyedBy: Keys.self)
        try values.encode(options, forKey: .options)
        try values.encode(output, forKey: .output)
        try values.encode(expectedTarget, forKey: .expectedTarget)
    }
}
