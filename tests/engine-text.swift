import Foundation

@main
struct EngineTextTests {
    @MainActor static func main() {
        let route = "AI 快速超分 · Mac 硬件加速"
        let failure = "AI 快速超分失败，请改用普通放大。\n"
        let diagnostic = "[ffmpeg] /tmp/音频转换/已取消.mp4: 读取失败"
        let cases: [(String, String)] = [
            (route, "Fast AI · Mac hardware"),
            ("AI 快速超分 · 软件编码", "Fast AI · Software encoding"),
            ("普通放大 · 软件编码", "Standard (Lanczos) · Software encoding"),
            ("普通放大 · Mac 硬件加速", "Standard (Lanczos) · Mac hardware"),
            ("正在比较转换速度…", "Comparing encoding speeds…"),
            ("短片段测速完成，使用软件编码。实际速度会随视频内容变化。", "Using software encoding based on a short test. Speed may vary."),
            ("放大方式不受支持", "Unsupported upscaling method."),
            ("视频码率应在 0.25–200 之间", "Video bitrate must be between 0.25 and 200."),
            ("片段长度应在 0.1–2.75 之间", "Clip length must be between 0.1 and 2.75."),
            ("转换进程退出（1）", "The conversion process exited with code 1."),
            ("转换进程退出（null）", "The conversion process stopped unexpectedly."),
            (failure + diagnostic + "\nAI 快速超分失败，无法创建超分缓冲区（-666）",
             "Fast AI failed. Try Standard (Lanczos).\n" + diagnostic + "\nCould not create the upscaling buffer (-666)."),
            (failure + "AI 快速超分失败，超分输入帧不完整",
             "Fast AI failed. Try Standard (Lanczos).\nThe input frame is incomplete."),
            (failure + diagnostic, "Fast AI failed. Try Standard (Lanczos).\n" + diagnostic),
            (diagnostic, diagnostic),
            ("视频码率应在 /tmp/已取消–文件 之间", "视频码率应在 /tmp/已取消–文件 之间"),
            ("文件不受支持", "文件不受支持"),
            ("", ""),
        ]
        for language in [AppLanguage.zh, .en, .zh] {
            AppLanguage.current = language
            for (original, translated) in cases {
                let expected = language == .en ? translated : original
                precondition(localizedEngineText(original) == expected, original)
            }
        }
    }
}
