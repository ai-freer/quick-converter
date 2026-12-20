import Foundation

@main
struct ResolutionTests {
    static func main() throws {
        func video(_ width: Int, _ height: Int, hdr: Bool = false) -> Media.Video {
            Media.Video(width: width, height: height, fps: 30, codec: "h264", sourceBitrate: 2e6,
                        duration: 3, hdr: hdr, fastScales: [])
        }
        let hd = video(1280, 720)
        let uhd = video(3840, 2160)
        assert(hd.resolutionChoices.map(\.0) == ["source", "480", "1080"])
        assert(video(720, 1280).resolutionChoices.map(\.0) == hd.resolutionChoices.map(\.0))
        assert(video(854, 480).resolutionChoices.last?.1 == "1080p")
        assert(video(1600, 600).resolutionChoices.map(\.0) == ["source", "480", "720"])
        assert(video(1600, 540).resolutionChoices.last?.1 == "长边 1920")
        assert(video(1920, 800).resolutionChoices.map(\.0) == ["source", "480", "720"])
        assert(video(1080, 1080).resolutionChoices.map(\.0) == ["source", "480", "720"])
        assert(uhd.resolutionChoices.map(\.0) == ["source", "480", "720", "1080", "1440"])
        assert(video(1280, 720, hdr: true).resolutionChoices.map(\.0) == ["source"])

        var options = Options()
        assert(options.upscale == "lanczos")
        options.resolution = "1080"
        options.upscale = "ai"
        let data = try JSONEncoder().encode(PlanRequest(options: options))
        let request = try JSONSerialization.jsonObject(with: data) as? [String: [String: Any]]
        assert(request?["options"]?["upscale"] as? String == "ai")
        options.prepareResolution(from: hd, to: uhd)
        assert(options.resolution == "source" && options.upscale == "lanczos")
        options.resolution = "1080"
        options.prepareResolution(from: uhd, to: video(2560, 1440))
        assert(options.resolution == "1080")
        options.prepareResolution(from: uhd, to: hd)
        assert(options.resolution == "source")
    }
}
