import Foundation

// Translate the worker's original text at display time, so changing the language
// also updates a plan or an export already in progress. Never rewrite file paths.
@MainActor func localizedEngineText(_ text: String) -> String {
    guard AppLanguage.current == .en else { return text }
    if let translation = engineMessages[text] { return translation }

    let unsupported = "不受支持"
    if text.hasSuffix(unsupported), let field = optionNames[String(text.dropLast(unsupported.count))] {
        return "Unsupported \(field)."
    }
    if text.hasSuffix(" 之间"), let separator = text.range(of: "应在 "),
       let field = rangeNames[String(text[..<separator.lowerBound])] {
        let limits = text[separator.upperBound...].dropLast(" 之间".count).split(separator: "–")
        if limits.count == 2, limits.allSatisfy({ Double($0)?.isFinite == true }) {
            return "\(field) must be between \(limits[0]) and \(limits[1])."
        }
    }

    let failure = "AI 快速超分失败，请改用普通放大。\n"
    if text.hasPrefix(failure) {
        // VideoToolbox may write its own diagnostics before the helper's final line.
        let details = String(text.dropFirst(failure.count))
        let split = details.lastIndex(of: "\n").map { details.index(after: $0) } ?? details.startIndex
        return "Fast AI failed. Try Standard (Lanczos).\n" + details[..<split] + translateFailure(String(details[split...]))
    }
    return translateFailure(text)
}

private func translateFailure(_ text: String) -> String {
    let helper = "AI 快速超分失败，"
    let detail = text.hasPrefix(helper) ? String(text.dropFirst(helper.count)) : text
    let buffer = "无法创建超分缓冲区（"
    if detail.hasPrefix(buffer), detail.hasSuffix("）"), let status = Int(detail.dropFirst(buffer.count).dropLast()) {
        return "Could not create the upscaling buffer (\(status))."
    }
    let process = "转换进程退出（"
    if detail.hasPrefix(process), detail.hasSuffix("）") {
        let code = detail.dropFirst(process.count).dropLast()
        if code == "null" { return "The conversion process stopped unexpectedly." }
        if let value = Int(code) { return "The conversion process exited with code \(value)." }
    }
    if let translation = helperMessages[detail] { return translation }
    return text.hasPrefix(helper) ? "Fast AI failed. \(detail)" : text
}

private let optionNames = [
    "采样率": "sample rate", "移动方向": "frame direction", "导出类型": "export type",
    "音频格式": "audio format", "GIF 尺寸": "GIF size", "视频格式": "video format",
    "编码": "codec", "分辨率": "resolution", "转换引擎": "conversion engine", "放大方式": "upscaling method",
]
private let rangeNames = [
    "视频码率": "Video bitrate", "音频码率": "Audio bitrate", "封面时间": "Cover time",
    "开始时间": "Start time", "片段长度": "Clip length",
]
private let helperMessages = [
    "无法访问超分缓冲区": "Could not access the upscaling buffer.",
    "无效的 NV12 画面": "Invalid NV12 frame.",
    "超分输入帧不完整": "The input frame is incomplete.",
    "无法填充超分画面边缘": "Could not extend the frame edges.",
    "无法写入超分画面": "Could not write the upscaled frame.",
    "无法创建超分画面": "Could not create the upscaled frame.",
    "没有收到可超分的画面": "No frames were received for upscaling.",
    "缺少视频尺寸": "Missing video dimensions.",
    "当前设备或视频尺寸不支持所选倍率": "This device or video size does not support the selected scale factor.",
]

private let engineMessages = [
    "一次只能处理一个文件，请只打开一个视频或音频": "Open one video or audio file at a time.",
    "这一位置无法预览": "No preview is available at this position.",
    "无法读取这张图片": "Could not read this image.",
    "无法读取选中的视频帧": "Could not read the selected frame.",
    "添加扩展名后的目标文件已存在，请选择新文件名": "A file with this extension already exists. Choose another name.",
    "已取消导出，临时文件已清理": "Export canceled. Temporary files were removed.",
    "本地转换引擎已停止，请重新打开应用": "The conversion engine stopped. Reopen Quick Converter.",
    "一次只能处理一个文件，请只拖入一个视频或音频": "Drop one video or audio file at a time.",
    "AI 快速超分 · Mac 硬件加速": "Fast AI · Mac hardware",
    "AI 快速超分 · 软件编码": "Fast AI · Software encoding",
    "普通放大 · Mac 硬件加速": "Standard (Lanczos) · Mac hardware",
    "普通放大 · 软件编码": "Standard (Lanczos) · Software encoding",
    "Mac 硬件加速": "Mac hardware",
    "软件编码": "Software encoding",
    "直接封装 · 无损极速": "Lossless remux",
    "视频无损复制 · 音频转换": "Copy video · Convert audio",
    "直接提取音频 · 无损": "Lossless audio extraction",
    "音频转换": "Audio conversion",
    "GIF 转换 · 保留帧序列": "GIF · Keep all frames",
    "提取字幕轨": "Extract subtitles",
    "速度优先 · 导出时比较可用引擎": "Auto · Test engines on export",
    "正在比较转换速度…": "Comparing encoding speeds…",
    "短片段测速完成，使用硬件加速。实际速度会随视频内容变化。": "Using hardware acceleration based on a short test. Speed may vary.",
    "短片段测速完成，使用软件编码。实际速度会随视频内容变化。": "Using software encoding based on a short test. Speed may vary.",
    "测速未完成，将尝试默认转换路径。": "Speed test incomplete. Trying the default engine.",
    "硬件未能处理这个文件，已切换软件编码": "Hardware encoding failed. Switched to software encoding.",
    "已取消": "Canceled",
    "请选择本机文件": "Choose a local file.",
    "请选择一个文件，而不是文件夹": "Choose a file instead of a folder.",
    "这个文件不包含可处理的视频或音频": "This file has no supported video or audio.",
    "不能将静态图片作为源文件，请选择视频或音频": "Still images are not supported as input. Choose a video or audio file.",
    "请先导入视频": "Import a video first.",
    "这一位置没有视频画面，请往前移动一点": "No frame here. Try an earlier position.",
    "无法读取相邻视频帧": "Could not read the adjacent frame.",
    "请选择已有的文字字幕轨；图片字幕暂不支持": "Choose a text subtitle track. Image subtitles are not supported.",
    "这个文件没有音轨": "This file has no audio track.",
    "这个文件没有视频画面": "This file has no video track.",
    "第一版暂不支持 HDR 转 GIF，请先使用 SDR 视频": "HDR to GIF conversion is not supported. Choose an SDR video.",
    "第一版暂不支持 HDR 重编码。保持原格式参数可无损导出，或改用 SDR 视频": "HDR re-encoding is not supported. Keep the original settings for a lossless export or choose an SDR video.",
    "无法确定源视频帧率，不能插入 3 帧封面": "Cannot insert a three-frame cover because the source frame rate is unknown.",
    "检测到可变帧率，请改用普通放大以保留音画同步": "Variable frame rate detected. Use Standard (Lanczos) to keep audio and video in sync.",
    "当前视频或设备不支持 AI 快速超分，请选择普通放大": "Fast AI is unavailable for this video or device. Choose Standard (Lanczos).",
    "未读取到可放大的视频帧": "No video frames could be read for upscaling.",
    "不能覆盖原文件，请换一个文件名": "Choose a different name to protect the source file.",
    "不能覆盖封面原图": "Choose a different name to protect the cover image.",
    "导出文件为空，请检查源文件": "The export is empty. Check the source file.",
    "目标文件在导出期间发生变化，为避免覆盖，已停止保存；请选择新文件名重试": "The destination changed during export. Saving stopped to avoid overwriting it. Try a different name.",
]
