import SwiftUI

struct Comparison: View {
    private enum Badge {
        case copy, encode, keep
        @MainActor var title: String {
            switch self {
            case .copy: L("直接复制", "Copy")
            case .encode: L("重新编码", "Re-encode")
            case .keep: L("保持", "Keep")
            }
        }
    }

    @ObservedObject var converter: Converter
    let media: Media
    @Environment(\.colorScheme) private var scheme
    private var options: Options { converter.options }
    private var plan: Plan? { converter.plan }
    private var fileFormat: String { media.url.pathExtension.isEmpty ? L("未知", "Unknown") : media.url.pathExtension.uppercased() }

    var body: some View {
        GeometryReader { geometry in
            let compact = geometry.size.width < 760
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    Text(L("这次会改变什么", "What will change")).font(.system(size: 17, weight: .semibold))
                    columns(" ", L("源文件", "Source"), compact: compact) { Text(L("导出后", "After export")) }
                        .font(.system(size: 12)).foregroundStyle(.tertiary)
                        .padding(.top, 11).accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 16) {
                        switch options.mode {
                        case .video:
                            if let video = media.video { videoRows(video, compact: compact) }
                        case .audio:
                            if let audio = media.audio { standaloneAudio(audio, compact: compact) }
                        case .gif:
                            if let video = media.video { gifRows(video, compact: compact).id(media.id) }
                        case .subtitle:
                            subtitleRows(compact: compact)
                        }
                    }
                    .disabled(converter.disabled)
                    .padding(.top, 10)
                }
                .padding(.horizontal, compact ? 16 : 22)
                .padding(.top, 18)
                .padding(.bottom, 22)
            }
        }
    }

    private func columns<Content: View>(_ label: String, _ before: String, compact: Bool, tag: Badge? = nil,
                                       arrow: Bool = false, @ViewBuilder content: () -> Content) -> some View {
        HStack(spacing: compact ? 8 : 12) {
            Text(label).foregroundStyle(.secondary).lineLimit(1).frame(width: compact ? 86 : 92, alignment: .leading)
            Text(before).lineLimit(1).truncationMode(.middle).frame(width: compact ? 86 : 138, alignment: .leading).help(before)
            Group {
                if arrow { Image(systemName: "arrow.right").font(.system(size: 10)).foregroundStyle(.tertiary) }
                else { Color.clear.frame(height: 1) }
            }.frame(width: 14).accessibilityHidden(true)
            content().frame(maxWidth: .infinity, alignment: .leading)
            Group {
                if let tag {
                    let color: Color = tag == .encode ? .blue : .secondary
                    Text(tag.title).font(.system(size: 11)).fixedSize()
                        .foregroundStyle(color)
                        .padding(.horizontal, 6).padding(.vertical, 2)
                        .background(color.opacity(0.11), in: Capsule())
                }
            }.frame(width: converter.language == .en ? 72 : 57, alignment: .trailing)
        }
    }

    private func row<Content: View>(_ label: String, _ before: String, _ compact: Bool, changed: Bool = false, tag: Badge? = nil,
                                    @ViewBuilder content: () -> Content) -> some View {
        VStack(spacing: 0) {
            Divider().opacity(0.6)
            columns(label, before, compact: compact, tag: tag, arrow: true) {
                content()
                    .padding(.horizontal, changed ? 3 : 0)
                    .padding(.vertical, changed ? 2 : 0)
                    .background {
                        if changed { RoundedRectangle(cornerRadius: 7).fill(Color.yellow.opacity(scheme == .dark ? 0.22 : 0.28)) }
                    }
            }.frame(minHeight: 43)
        }
    }

    private func group<Content: View>(_ title: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(title).font(.system(size: 12, weight: .semibold)).foregroundStyle(.secondary).padding(.bottom, 6)
            content()
            Divider().opacity(0.6)
        }
    }

    private func picker(_ title: String, _ key: WritableKeyPath<Options, String>, _ items: [(String, String)]) -> some View {
        popup(title, selection: Binding(get: { options[keyPath: key] }, set: { converter.change(key, $0) }), items: items)
    }

    private func popup(_ title: String, selection: Binding<String>, items: [(String, String)], fitContent: Bool = true) -> some View {
        Picker(title, selection: selection) {
            ForEach(items, id: \.0) { item in Text(item.1).tag(item.0) }
        }
        .labelsHidden()
        .pickerStyle(.menu)
        .tint(.primary)
        .fixedSize(horizontal: fitContent, vertical: false)
        .accessibilityLabel(title)
    }

    private func changed(_ source: Double, _ target: Double?) -> Bool {
        guard source > 0, let target, target > 0 else { return false }
        return abs(source - target) / source > 0.05
    }

    private func notes(@ViewBuilder _ content: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 4, content: content)
            .font(.system(size: 12)).foregroundStyle(.secondary).frame(maxWidth: .infinity, alignment: .leading)
    }

    private func videoRows(_ video: Media.Video, compact: Bool) -> some View {
        let dimensions = plan?.dimensions
        let size = "\(video.width) × \(video.height)"
        let enlarging = video.isUpscaling(to: options.resolution)
        let fps = "\(decimalLabel(video.fps, digits: 3)) fps"
        return Group {
            group(L("画面", "Video")) {
                row(L("格式", "Format"), fileFormat, compact, changed: fileFormat != options.format.uppercased()) {
                    picker(L("视频格式", "Video format"), \.format, [("mp4", "MP4"), ("mov", "MOV"), ("mkv", "MKV")])
                }
                row(L("视频编码", "Video codec"), codecLabel(video.codec), compact, changed: plan?.video.map { $0.codec != video.codec } ?? false,
                    tag: plan?.video.map { $0.copy ? .copy : .encode }) {
                    picker(L("视频编码", "Video codec"), \.codec, [
                        ("source", L("原始", "Source") + " · " + codecLabel(video.codec)),
                        ("h264", L("H.264 · 兼容优先", "H.264 · Compatible")), ("hevc", "H.265 / HEVC")])
                }
                row(L("分辨率", "Resolution"), size, compact, changed: dimensions.map { $0.width != video.width || $0.height != video.height } ?? false) {
                    HStack(spacing: 8) {
                        picker(L("分辨率", "Resolution"), \.resolution, video.resolutionChoices)
                            .disabled(video.hdr)
                        if let dimensions, dimensions.width != video.width || dimensions.height != video.height {
                            Text("\(dimensions.width) × \(dimensions.height)").foregroundStyle(.secondary).monospacedDigit()
                        }
                    }
                }
                if enlarging {
                    row(L("放大方式", "Upscaling"), "—", compact, changed: true) {
                        if video.fastScales.isEmpty {
                            HStack(spacing: 8) {
                                Text(L("普通放大", "Standard (Lanczos)"))
                                Text(L("AI 快速超分不可用", "Fast AI unavailable")).font(.system(size: 11)).foregroundStyle(.secondary)
                            }
                            .help(L("AI 快速超分需要 macOS 26 或更新版本及兼容设备。视频需为固定帧率、方形像素，宽高均为偶数，长边不超过 1280 像素。普通放大使用 Lanczos。", "Fast AI requires a compatible Mac running macOS 26 or later. Use constant frame rate video with square pixels, even dimensions and a long edge of up to 1280 pixels."))
                        } else {
                            picker(L("放大方式", "Upscaling"), \.upscale, [("lanczos", L("普通放大", "Standard (Lanczos)")), ("ai", L("AI 快速超分", "Fast AI"))])
                                .help(L("普通放大使用 Lanczos。AI 快速超分在本机处理，必要时再用 Lanczos 调整到目标尺寸。", "Standard uses Lanczos. Fast AI runs on this Mac and uses Lanczos to reach the exact output size when needed."))
                        }
                    }
                }
                row(L("视频码率", "Video bitrate"), video.sourceBitrate > 0 ? bitrateLabel(video.sourceBitrate) : L("未知", "Unknown"), compact,
                    changed: plan?.video?.copy == false && changed(video.sourceBitrate, plan?.video?.bitrate)) {
                    videoBitrate(video)
                }
                row(L("帧率", "Frame rate"), fps, compact, tag: .keep) { Text(fps).monospacedDigit() }
                row(L("片头封面", "Cover"), L("无", "None"), compact, changed: options.coverPath != nil) { coverControls(compact: compact) }
            }
            if let audio = media.audio { group(L("声音", "Audio")) { audioRows(audio, compact: compact, allowsBitrate: true) } }
            group(L("处理", "Processing")) {
                row(L("转换引擎", "Engine"), "—", compact) {
                    picker(L("转换引擎", "Engine"), \.engine, [("auto", L("自动 · 速度优先", "Auto · Fastest")), ("hardware", L("优先 Mac 硬件加速", "Prefer Mac hardware")), ("software", L("软件编码", "Software encoding"))])
                }
            }
            notes {
                if plan?.video?.presets.limitedBySource == true { Text(L("预设受源文件换算码率限制。", "The adjusted source bitrate limits the available presets.")) }
                Text(L("自动码率随输出分辨率、帧率和编码计算。自定义码率为固定值。", "Auto bitrate depends on resolution, frame rate and codec. Custom sets a fixed target."))
                Text(L("分辨率按短边设置，放大最高到 1080p，长边不超过 1920 像素。帧率保持源文件。", "Resolution sets the short edge. Upscaling is limited to 1080p with a long edge of up to 1920 pixels. The frame rate stays the same."))
                Text(L("片头封面插入 3 帧，声音同步后移。只导出第一条音轨。", "A cover adds three frames at the start and shifts the audio to match. Only the first audio track is exported."))
                if options.upscale != "ai" {
                    Text(L("自动引擎会对 15 秒以上的可加速视频先比较短片段速度。", "Auto tests encoding speed on a short sample for eligible videos of 15 seconds or longer."))
                }
            }
        }
    }

    private func videoBitrate(_ video: Media.Video) -> some View {
        let videoPlan = plan?.video
        let presets = videoPlan?.presets
        let sourceLabel: String
        if videoPlan?.copy == true {
            sourceLabel = video.sourceBitrate > 0 ? L("沿用源值", "Source") + " · " + bitrateLabel(video.sourceBitrate) : L("沿用源轨道", "Copy source")
        } else if let presets {
            sourceLabel = L("自动换算", "Auto") + " · " + bitrateLabel(presets.source)
        } else {
            sourceLabel = L("自动", "Auto")
        }
        func preset(_ label: String, _ bitrate: Double?) -> String {
            label + (bitrate.map { " · " + bitrateLabel($0) } ?? "")
        }
        var items = [("source", sourceLabel),
                     ("low", preset(L("更低", "Lower"), presets?.low)),
                     ("recommended", preset(L("推荐", "Recommended"), presets?.recommended))]
        if presets.map({ $0.high > $0.recommended }) ?? true || options.bitrate == "high" {
            items.append(("high", preset(L("更高", "Higher"), presets?.high)))
        }
        let isCustom = !["source", "low", "recommended", "high"].contains(options.bitrate)
        items.append(("custom", L("自定义…", "Custom…")))
        return HStack(spacing: 6) {
            popup(L("视频码率", "Video bitrate"), selection: Binding(get: { isCustom ? "custom" : options.bitrate }, set: { value in
                let megabits = max(0.25, (plan?.video?.bitrate ?? presets?.recommended ?? 5e6) / 1e6)
                converter.change(\.bitrate, value == "custom" ? String((megabits * 100).rounded() / 100) : value)
            }), items: items, fitContent: !isCustom)
            .help(L("直接复制时沿用源码率，重新编码时自动换算。选择自定义可固定码率。", "Copying keeps the source bitrate. Re-encoding adjusts it automatically. Choose Custom for a fixed target."))
            if isCustom {
                TextField(L("自定义视频码率", "Custom video bitrate"), text: Binding(get: { options.bitrate }, set: { converter.change(\.bitrate, $0) }))
                    .labelsHidden().frame(width: 56).help(L("固定目标码率，范围 0.25–200 Mbps", "Set a target between 0.25 and 200 Mbps."))
                Text("Mbps").foregroundStyle(.secondary).font(.system(size: 11))
            }
        }
    }

    private func coverControls(compact: Bool) -> some View {
        let layout = compact ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4)) : AnyLayout(HStackLayout(spacing: 12))
        return layout {
            HStack(spacing: 7) {
                Toggle(L("片头封面", "Cover"), isOn: Binding(get: { options.coverPath != nil }, set: converter.toggleCover))
                    .labelsHidden().toggleStyle(.switch).controlSize(.small)
                    .disabled(converter.cover == nil && !converter.canSetCover)
                if let cover = converter.cover {
                    Image(nsImage: cover.image).resizable().scaledToFill().frame(width: 48, height: 25)
                        .clipShape(RoundedRectangle(cornerRadius: 4)).opacity(options.coverPath != nil ? 1 : 0.55)
                        .accessibilityLabel(L("已选片头封面", "Selected cover"))
                    Text(cover.name).lineLimit(1).truncationMode(.middle).help(cover.name)
                    if let time = cover.time, !compact { Text(timeCode(time)).font(.system(size: 11, design: .monospaced)) }
                } else {
                    Text(converter.coverSaving ? L("正在保存…", "Saving…") : L("打开即用时间轴上的画面", "Use the current frame")).font(.system(size: 11)).foregroundStyle(.secondary)
                }
            }
            coverActions
        }
        .padding(.vertical, 3)
    }

    private var coverActions: some View {
        HStack(spacing: 10) {
            Button(L("选择本地图片", "Choose image"), action: converter.chooseCover).foregroundStyle(.blue)
            if converter.cover != nil { Button(L("移除封面", "Remove cover"), action: converter.clearCover).foregroundStyle(.secondary) }
        }
        .buttonStyle(.link)
        .font(.system(size: 11))
        .fixedSize()
    }

    private func standaloneAudio(_ audio: Media.Audio, compact: Bool) -> some View {
        Group {
            group(L("声音", "Audio")) {
                row(L("格式", "Format"), fileFormat, compact, changed: fileFormat != options.audioFormat.uppercased()) {
                    picker(L("音频格式", "Audio format"), \.audioFormat, [("mp3", "MP3"), ("m4a", "M4A / AAC"), ("wav", "WAV / PCM")])
                }
                audioRows(audio, compact: compact, allowsBitrate: options.audioFormat != "wav")
            }
            notes { Text(L("使用第一条音轨。兼容音频直接提取，WAV 的码率由采样率、声道和位深决定。", "Only the first audio track is used. Compatible audio is copied directly. WAV bitrate depends on sample rate, channels and bit depth.")) }
        }
    }

    private func audioRows(_ audio: Media.Audio, compact: Bool, allowsBitrate: Bool) -> some View {
        let codec = codecLabel(audio.codec) + (audio.channels.map { L("，\($0) 声道", ", \($0) ch") } ?? "")
        let bitrate = audio.sourceBitrate > 0 ? bitrateLabel(audio.sourceBitrate) : L("未知", "Unknown")
        let rate = audio.sampleRate > 0 ? "\(decimalLabel(Double(audio.sampleRate))) Hz" : L("未知", "Unknown")
        return Group {
            row(L("音频编码", "Audio codec"), codec, compact, changed: plan?.audio.map { $0.codec != audio.codec } ?? false,
                tag: plan?.audio.map { $0.copy ? .copy : .encode }) {
                Text(plan?.audio.map { codecLabel($0.codec) } ?? "—")
            }
            row(L("音频码率", "Audio bitrate"), bitrate, compact, changed: changed(audio.sourceBitrate, plan?.audio?.bitrate)) {
                if allowsBitrate {
                    picker(L("音频码率", "Audio bitrate"), \.audioBitrate, [("source", audio.sourceBitrate > 0 ? L("原始", "Source") + " · " + bitrate : L("原始（源未知）", "Source (unknown)")),
                        ("128", "128 kbps"), ("192", "192 kbps"), ("256", "256 kbps"), ("320", "320 kbps")])
                } else { Text(plan?.audio.map { bitrateLabel($0.bitrate) } ?? "—") }
            }
            row(L("采样率", "Sample rate"), rate, compact, changed: plan?.audio.map { $0.sampleRate != audio.sampleRate } ?? false) {
                picker(L("采样率", "Sample rate"), \.sampleRate, [("source", L("原始", "Source") + " · " + rate), ("44100", "44,100 Hz"), ("48000", "48,000 Hz")])
            }
        }
    }

    private func gifRows(_ video: Media.Video, compact: Bool) -> some View {
        let total = decimalLabel(media.duration)
        return Group {
            group(L("动图", "GIF")) {
                row(L("尺寸", "Size"), "\(video.width) × \(video.height)", compact, changed: true) {
                    HStack {
                        picker(L("GIF 尺寸", "GIF size"), \.gifSize, ["240", "360", "480", "720"].map { ($0, $0 + "p") })
                        if let dimensions = plan?.dimensions { Text("\(dimensions.width) × \(dimensions.height)").foregroundStyle(.secondary) }
                    }
                }
                row(L("开始时间", "Start time"), "00:00", compact, changed: options.gifStart > 0) {
                    GIFNumber(converter: converter, isStart: true)
                }
                row(L("片段长度", "Duration"), total + L(" 秒", " s"), compact, changed: abs(options.gifDuration - media.duration) > 0.005) {
                    GIFNumber(converter: converter, isStart: false)
                }
                row(L("声音", "Audio"), media.audio == nil ? L("无", "None") : L("有", "Present"), compact, changed: media.audio != nil) { Text(L("无", "None")) }
            }
            notes {
                if converter.inputError.isEmpty {
                    let start = decimalLabel(options.gifStart)
                    let end = decimalLabel(min(media.duration, options.gifStart + options.gifDuration))
                    Text(L("截取 \(start) 到 \(end) 秒，源文件共 \(total) 秒", "Selected \(start)–\(end) s of \(total) s"))
                } else { Text(converter.inputError + L("。离开输入框后会自动调整。", ". The value adjusts when you leave the field.")).foregroundStyle(.orange) }
                Text(L("GIF 循环播放，时间精度为 0.01 秒，片段越长，文件越大。", "GIFs loop with 0.01-second precision. Longer clips produce larger files."))
            }
        }
    }

    private func subtitleRows(compact: Bool) -> some View {
        let supported = media.subtitles.filter(\.supported)
        let selected = supported.first { $0.index == options.subtitleIndex }
        return Group {
            group(L("字幕", "Subtitles")) {
                let count = media.subtitles.count
                row(L("字幕轨", "Track"), L("\(count) 条", count == 1 ? "1 track" : "\(count) tracks"), compact) {
                    if supported.isEmpty { Text(L("没有可提取的文字字幕轨", "No text subtitle tracks to extract")).foregroundStyle(.secondary) }
                    else {
                        popup(L("字幕轨", "Track"), selection: Binding(get: { String(options.subtitleIndex) },
                            set: { if let index = Int($0) { converter.change(\.subtitleIndex, index) } }),
                            items: supported.map {
                                let name = $0.title.isEmpty ? $0.language : $0.title
                                let track = L("轨道", "Track")
                                return (String($0.index), "\(name) · \($0.codec) · \(track) \($0.index)")
                            }, fitContent: false)
                    }
                }
                row(L("格式", "Format"), selected?.codec.uppercased() ?? "—", compact, changed: true) { Text(L("SRT（UTF-8）", "SRT (UTF-8)")) }
                row(L("样式", "Styling"), L("保留", "Original"), compact, changed: true) { Text(L("纯文本", "Plain text")) }
            }
            notes {
                Text(L("保留源视频时间轴。画面上的硬字幕、图片字幕和语音不做识别。", "Original timing is preserved. Burned-in subtitles, image subtitles and speech are not transcribed."))
                let unsupported = media.subtitles.filter { !$0.supported }
                if !unsupported.isEmpty {
                    let codecs = unsupported.map(\.codec).joined(separator: L("、", ", "))
                    Text(L("不支持 \(codecs) 字幕轨。", "Unsupported subtitle formats include \(codecs)."))
                }
            }
        }
    }
}

private struct GIFNumber: View {
    @ObservedObject var converter: Converter
    let isStart: Bool
    @State private var draft = ""
    @FocusState private var focused: Bool
    private var value: Double { isStart ? converter.options.gifStart : converter.options.gifDuration }
    private var title: String { isStart ? L("开始时间", "Start time") : L("片段长度", "Duration") }
    private var minimum: Double { isStart ? 0 : 0.1 }
    private var maximum: Double {
        isStart ? converter.maximumGIFStart : max(0.1, (converter.media?.duration ?? 0.1) - converter.options.gifStart)
    }

    var body: some View {
        HStack(spacing: 5) {
            TextField(title, text: Binding(get: { focused ? draft : decimalLabel(value, digits: 3) }, set: edit))
                .labelsHidden()
                .frame(width: 68)
                .monospacedDigit()
                .focused($focused)
                .accessibilityLabel(title + L("（秒）", " (seconds)"))
                .onSubmit { settle(); focused = false }
                .onChange(of: focused) { active in
                    if active { draft = String(value) }
                    else { settle() }
                }
                .onChange(of: converter.language) { _ in
                    if focused && !converter.inputError.isEmpty { converter.inputError = rangeError }
                }
            Text(L("秒", "s")).foregroundStyle(.secondary)
        }
    }

    private var rangeError: String {
        let range = "\(decimalLabel(minimum))–\(decimalLabel(maximum))"
        return L("\(title)需在 \(range) 秒之间", "\(title) must be within \(range) seconds")
    }

    private func edit(_ text: String) {
        draft = text
        guard let number = Double(text), number.isFinite, number >= minimum, number <= maximum else {
            converter.inputError = rangeError
            return
        }
        apply(number)
    }

    private func apply(_ number: Double) {
        let start = isStart ? number : converter.options.gifStart
        let duration = isStart ? converter.options.gifDuration : number
        converter.gifRange(start: start, end: start + duration)
    }

    private func settle() {
        guard converter.options.mode == .gif, !draft.isEmpty || !converter.inputError.isEmpty else { return }
        let number = Double(draft).flatMap { $0.isFinite ? $0 : nil } ?? value
        apply(min(maximum, max(minimum, number)))
        draft = String(value)
    }
}
