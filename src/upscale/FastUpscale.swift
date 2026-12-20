import Darwin
import Foundation
import VideoToolbox

private struct Failure: LocalizedError {
    let message: String
    var errorDescription: String? { message }
    init(_ message: String) { self.message = message }
}

private func factors(width: Int, height: Int) -> [Float] {
    guard #available(macOS 26, *), VTLowLatencySuperResolutionScalerConfiguration.isSupported,
          (2...16384).contains(width), (2...16384).contains(height),
          width.isMultiple(of: 2), height.isMultiple(of: 2) else { return [] }
    // Both ends of the pipe carry tightly packed, even-sized NV12 frames.
    return VTLowLatencySuperResolutionScalerConfiguration.supportedScaleFactors(frameWidth: width, frameHeight: height)
        .filter { factor in
            (Float(width) * factor).truncatingRemainder(dividingBy: 2) == 0 &&
            (Float(height) * factor).truncatingRemainder(dividingBy: 2) == 0
        }
}

// Reuse one buffer per side. Core Video may add padding to either plane.
private struct Frame {
    let buffer: CVPixelBuffer
    let width: Int
    let byteCount: Int

    init(_ width: Int, _ height: Int, attributes: [String: Any]) throws {
        var pixelBuffer: CVPixelBuffer?
        let status = CVPixelBufferCreate(nil, width, height, kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange,
                                         attributes as CFDictionary, &pixelBuffer)
        guard status == kCVReturnSuccess, let pixelBuffer else { throw Failure("无法创建超分缓冲区（\(status)）") }
        self.buffer = pixelBuffer
        self.width = width
        self.byteCount = width * height * 3 / 2
    }

    func copyPixels(_ packed: UnsafeMutableRawPointer, intoBuffer: Bool) throws {
        let flags: CVPixelBufferLockFlags = intoBuffer ? [] : .readOnly
        guard CVPixelBufferLockBaseAddress(buffer, flags) == kCVReturnSuccess else { throw Failure("无法访问超分缓冲区") }
        defer { CVPixelBufferUnlockBaseAddress(buffer, flags) }
        var cursor = packed
        for plane in 0...1 {
            guard var row = CVPixelBufferGetBaseAddressOfPlane(buffer, plane) else { throw Failure("无效的 NV12 画面") }
            let stride = CVPixelBufferGetBytesPerRowOfPlane(buffer, plane)
            for _ in 0..<CVPixelBufferGetHeightOfPlane(buffer, plane) {
                if intoBuffer { memcpy(row, cursor, width) }
                else { memcpy(cursor, row, width) }
                row += stride
                cursor += width
            }
        }
    }

    func readFrame(_ bytes: UnsafeMutableRawPointer) throws -> Bool {
        var offset = 0
        while offset < byteCount {
            let size = Darwin.read(STDIN_FILENO, bytes + offset, byteCount - offset)
            if size == 0 && offset == 0 { return false }
            if size < 0 && errno == EINTR { continue }
            guard size > 0 else { throw Failure("超分输入帧不完整") }
            offset += size
        }
        try copyPixels(bytes, intoBuffer: true)
        guard CVPixelBufferFillExtendedPixels(buffer) == kCVReturnSuccess else { throw Failure("无法填充超分画面边缘") }
        return true
    }

    func writeFrame(_ bytes: UnsafeMutableRawPointer) throws {
        try copyPixels(bytes, intoBuffer: false)
        var offset = 0
        while offset < byteCount {
            let size = Darwin.write(STDOUT_FILENO, bytes + offset, byteCount - offset)
            if size < 0 && errno == EINTR { continue }
            guard size > 0 else { throw Failure("无法写入超分画面") }
            offset += size
        }
    }
}

@available(macOS 26, *)
private func upscale(width: Int, height: Int, factor: Float) async throws {
    let configuration = VTLowLatencySuperResolutionScalerConfiguration(frameWidth: width, frameHeight: height,
                                                                      scaleFactor: factor)
    let processor = VTFrameProcessor()
    try processor.startSession(configuration: configuration)
    defer { processor.endSession() }
    let source = try Frame(width, height, attributes: configuration.sourcePixelBufferAttributes)
    let destination = try Frame(Int(Float(width) * factor), Int(Float(height) * factor),
                                attributes: configuration.destinationPixelBufferAttributes)
    let bytes = UnsafeMutableRawPointer.allocate(byteCount: destination.byteCount, alignment: 64)
    defer { bytes.deallocate() }
    var index: Int64 = 0
    while try source.readFrame(bytes) {
        // This scaler is spatial only. The caller handles actual presentation times.
        let time = CMTime(value: index, timescale: 30)
        guard let input = VTFrameProcessorFrame(buffer: source.buffer, presentationTimeStamp: time),
              let output = VTFrameProcessorFrame(buffer: destination.buffer, presentationTimeStamp: time)
        else { throw Failure("无法创建超分画面") }
        let params = VTLowLatencySuperResolutionScalerParameters(sourceFrame: input, destinationFrame: output)
        let _: any VTFrameProcessorParameters = try await processor.process(parameters: params)
        try destination.writeFrame(bytes)
        index += 1
    }
    guard index > 0 else { throw Failure("没有收到可超分的画面") }
}

do {
    let args = CommandLine.arguments
    guard args.count >= 4, let width = Int(args[2]), let height = Int(args[3]) else { throw Failure("缺少视频尺寸") }
    let available = factors(width: width, height: height)
    if args[1] == "probe", args.count == 4 {
        try FileHandle.standardOutput.write(contentsOf: JSONEncoder().encode(available))
    } else if #available(macOS 26, *), args[1] == "run", args.count == 5,
              let factor = Float(args[4]), available.contains(factor) {
        try await upscale(width: width, height: height, factor: factor)
    } else {
        throw Failure("当前设备或视频尺寸不支持所选倍率")
    }
} catch {
    fputs("AI 快速超分失败，\(error.localizedDescription)\n", stderr)
    exit(1)
}
