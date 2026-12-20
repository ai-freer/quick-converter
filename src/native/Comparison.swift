import SwiftUI

struct Comparison: View {
    @ObservedObject var converter: Converter
    let media: Media
    @Environment(\.colorScheme) private var scheme
    private var options: Options { converter.options }
    private var plan: Plan? { converter.plan }
    private var fileFormat: String { media.url.pathExtension.isEmpty ? "未知" : media.url.pathExtension.uppercased() }

    var body: some View {
        GeometryReader { geometry in
            let compact = geometry.size.width < 760
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    Text("这次会改变什么").font(.system(size: 17, weight: .semibold))
                    columns(" ", "源文件", compact: compact) { Text("导出后") }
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

    private func columns<Content: View>(_ label: String, _ before: String, compact: Bool, tag: String = "",
                                       arrow: Bool = false, @ViewBuilder content: () -> Content) -> some View {
        HStack(spacing: compact ? 8 : 12) {
            Text(label).foregroundStyle(.secondary).lineLimit(1).frame(width: compact ? 72 : 92, alignment: .leading)
            Text(before).lineLimit(1).truncationMode(.middle).frame(width: compact ? 86 : 138, alignment: .leading).help(before)
            Group {
                if arrow { Image(systemName: "arrow.right").font(.system(size: 10)).foregroundStyle(.tertiary) }
                else { Color.clear.frame(height: 1) }
            }.frame(width: 14).accessibilityHidden(true)
            content().frame(maxWidth: .infinity, alignment: .leading)
            Group {
                if !tag.isEmpty {
                    Text(tag).font(.system(size: 11)).fixedSize()
                        .foregroundStyle(tag == "重新编码" ? Color.blue : Color.secondary)
                        .padding(.horizontal, 6).padding(.vertical, 2)
                        .background((tag == "重新编码" ? Color.blue : Color.secondary).opacity(0.11), in: Capsule())
                }
            }.frame(width: 57, alignment: .trailing)
        }
    }

    private func row<Content: View>(_ label: String, _ before: String, _ compact: Bool, changed: Bool = false, tag: String = "",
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

    private func popup(_ title: String, selection: Binding<String>, items: [(String, String)]) -> some View {
        Picker(title, selection: selection) {
            ForEach(items, id: \.0) { item in Text(item.1).tag(item.0) }
        }
        .labelsHidden()
        .pickerStyle(.menu)
        .tint(.primary)
        .fixedSize(horizontal: true, vertical: false)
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
            group("画面") {
                row("格式", fileFormat, compact, changed: fileFormat != options.format.uppercased()) {
                    picker("视频格式", \.format, [("mp4", "MP4"), ("mov", "MOV"), ("mkv", "MKV")])
                }
                row("视频编码", codecLabel(video.codec), compact, changed: plan?.video.map { $0.codec != video.codec } ?? false,
                    tag: plan?.video.map { $0.copy ? "直接复制" : "重新编码" } ?? "") {
                    picker("视频编码", \.codec, [("source", "原始 · \(codecLabel(video.codec))"), ("h264", "H.264 · 兼容优先"), ("hevc", "H.265 / HEVC")])
                }
                row("分辨率", size, compact, changed: dimensions.map { $0.width != video.width || $0.height != video.height } ?? false) {
                    HStack(spacing: 8) {
                        picker("分辨率", \.resolution, video.resolutionChoices)
                            .disabled(video.hdr)
                        if let dimensions, dimensions.width != video.width || dimensions.height != video.height {
                            Text("\(dimensions.width) × \(dimensions.height)").foregroundStyle(.secondary).monospacedDigit()
                        }
                    }
                }
                if enlarging {
                    row("放大方式", "—", compact, changed: true) {
                        if video.fastScales.isEmpty {
                            HStack(spacing: 8) {
                                Text("普通放大")
                                Text("AI 快速超分不可用").font(.system(size: 11)).foregroundStyle(.secondary)
                            }
                            .help("AI 快速超分需要 macOS 26 或更新版本及兼容设备。视频需为固定帧率、方形像素，宽高均为偶数，长边不超过 1280 像素。普通放大使用 Lanczos。")
                        } else {
                            picker("放大方式", \.upscale, [("lanczos", "普通放大"), ("ai", "AI 快速超分")])
                                .help("普通放大使用 Lanczos。AI 快速超分在本机处理，必要时再用 Lanczos 调整到目标尺寸。")
                        }
                    }
                }
                row("视频码率", video.sourceBitrate > 0 ? bitrateLabel(video.sourceBitrate) : "未知", compact,
                    changed: plan?.video?.copy == false && changed(video.sourceBitrate, plan?.video?.bitrate)) {
                    videoBitrate(video)
                }
                row("帧率", fps, compact, tag: "保持") { Text(fps).monospacedDigit() }
                row("片头封面", "无", compact, changed: options.coverPath != nil) { coverControls(compact: compact) }
            }
            if let audio = media.audio { group("声音") { audioRows(audio, compact: compact, allowsBitrate: true) } }
            group("处理") {
                row("转换引擎", "—", compact) {
                    picker("转换引擎", \.engine, [("auto", "自动 · 速度优先"), ("hardware", "优先 Mac 硬件加速"), ("software", "软件编码")])
                }
            }
            notes {
                if plan?.video?.presets.limitedBySource == true { Text("预设受源文件换算码率限制。") }
                Text("自动码率随输出分辨率、帧率和编码计算。自定义码率为固定值。")
                Text("分辨率按短边设置，放大最高到 1080p，长边不超过 1920 像素。帧率保持源文件。")
                Text("片头封面插入 3 帧，声音同步后移。只导出第一条音轨。")
                if options.upscale != "ai" {
                    Text("自动引擎会对 15 秒以上的可加速视频先比较短片段速度。")
                }
            }
        }
    }

    private func videoBitrate(_ video: Media.Video) -> some View {
        let videoPlan = plan?.video
        let presets = videoPlan?.presets
        let sourceLabel: String
        if videoPlan?.copy == true {
            sourceLabel = video.sourceBitrate > 0 ? "沿用源值 · \(bitrateLabel(video.sourceBitrate))" : "沿用源轨道"
        } else if let presets {
            sourceLabel = "自动换算 · \(bitrateLabel(presets.source))"
        } else {
            sourceLabel = "自动"
        }
        var items = [("source", sourceLabel),
                     ("low", presets.map { "更低 · \(bitrateLabel($0.low))" } ?? "更低"),
                     ("recommended", presets.map { "推荐 · \(bitrateLabel($0.recommended))" } ?? "推荐")]
        if presets.map({ $0.high > $0.recommended }) ?? true || options.bitrate == "high" {
            items.append(("high", presets.map { "更高 · \(bitrateLabel($0.high))" } ?? "更高"))
        }
        let isCustom = !["source", "low", "recommended", "high"].contains(options.bitrate)
        items.append(("custom", "自定义…"))
        return HStack(spacing: 6) {
            popup("视频码率", selection: Binding(get: { isCustom ? "custom" : options.bitrate }, set: { value in
                let megabits = max(0.25, (plan?.video?.bitrate ?? presets?.recommended ?? 5e6) / 1e6)
                converter.change(\.bitrate, value == "custom" ? String((megabits * 100).rounded() / 100) : value)
            }), items: items)
            .help("直接复制时沿用源码率，重新编码时自动换算。选择自定义可固定码率。")
            if isCustom {
                TextField("自定义视频码率", text: Binding(get: { options.bitrate }, set: { converter.change(\.bitrate, $0) }))
                    .labelsHidden().frame(width: 56).help("固定目标码率，范围 0.25–200 Mbps")
                Text("Mbps").foregroundStyle(.secondary).font(.system(size: 11))
            }
        }
    }

    private func coverControls(compact: Bool) -> some View {
        let layout = compact ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4)) : AnyLayout(HStackLayout(spacing: 12))
        return layout {
            HStack(spacing: 7) {
                Toggle("片头封面", isOn: Binding(get: { options.coverPath != nil }, set: converter.toggleCover))
                    .labelsHidden().toggleStyle(.switch).controlSize(.small)
                    .disabled(converter.cover == nil && !converter.canSetCover)
                if let cover = converter.cover {
                    Image(nsImage: cover.image).resizable().scaledToFill().frame(width: 48, height: 25)
                        .clipShape(RoundedRectangle(cornerRadius: 4)).opacity(options.coverPath != nil ? 1 : 0.55)
                        .accessibilityLabel("已选片头封面")
                    Text(cover.name).lineLimit(1).truncationMode(.middle).help(cover.name)
                    if let time = cover.time, !compact { Text(timeCode(time)).font(.system(size: 11, design: .monospaced)) }
                } else {
                    Text(converter.coverSaving ? "正在保存…" : "打开即用时间轴上的画面").font(.system(size: 11)).foregroundStyle(.secondary)
                }
            }
            coverActions
        }
        .padding(.vertical, 3)
    }

    private var coverActions: some View {
        HStack(spacing: 10) {
            Button("选择本地图片", action: converter.chooseCover).foregroundStyle(.blue)
            if converter.cover != nil { Button("移除封面", action: converter.clearCover).foregroundStyle(.secondary) }
        }
        .buttonStyle(.link)
        .font(.system(size: 11))
        .fixedSize()
    }

    private func standaloneAudio(_ audio: Media.Audio, compact: Bool) -> some View {
        Group {
            group("声音") {
                row("格式", fileFormat, compact, changed: fileFormat != options.audioFormat.uppercased()) {
                    picker("音频格式", \.audioFormat, [("mp3", "MP3"), ("m4a", "M4A / AAC"), ("wav", "WAV / PCM")])
                }
                audioRows(audio, compact: compact, allowsBitrate: options.audioFormat != "wav")
            }
            notes { Text("使用第一条音轨。兼容音频直接提取，WAV 的码率由采样率、声道和位深决定。") }
        }
    }

    private func audioRows(_ audio: Media.Audio, compact: Bool, allowsBitrate: Bool) -> some View {
        let codec = codecLabel(audio.codec) + (audio.channels.map { "，\($0) 声道" } ?? "")
        let bitrate = audio.sourceBitrate > 0 ? bitrateLabel(audio.sourceBitrate) : "未知"
        let rate = audio.sampleRate > 0 ? "\(decimalLabel(Double(audio.sampleRate))) Hz" : "未知"
        return Group {
            row("音频编码", codec, compact, changed: plan?.audio.map { $0.codec != audio.codec } ?? false,
                tag: plan?.audio.map { $0.copy ? "直接复制" : "重新编码" } ?? "") {
                Text(plan?.audio.map { codecLabel($0.codec) } ?? "—")
            }
            row("音频码率", bitrate, compact, changed: changed(audio.sourceBitrate, plan?.audio?.bitrate)) {
                if allowsBitrate {
                    picker("音频码率", \.audioBitrate, [("source", audio.sourceBitrate > 0 ? "原始 · \(bitrate)" : "原始（源未知）"),
                        ("128", "128 kbps"), ("192", "192 kbps"), ("256", "256 kbps"), ("320", "320 kbps")])
                } else { Text(plan?.audio.map { bitrateLabel($0.bitrate) } ?? "—") }
            }
            row("采样率", rate, compact, changed: plan?.audio.map { $0.sampleRate != audio.sampleRate } ?? false) {
                picker("采样率", \.sampleRate, [("source", "原始 · \(rate)"), ("44100", "44,100 Hz"), ("48000", "48,000 Hz")])
            }
        }
    }

    private func gifRows(_ video: Media.Video, compact: Bool) -> some View {
        Group {
            group("动图") {
                row("尺寸", "\(video.width) × \(video.height)", compact, changed: true) {
                    HStack {
                        picker("GIF 尺寸", \.gifSize, ["240", "360", "480", "720"].map { ($0, $0 + "p") })
                        if let dimensions = plan?.dimensions { Text("\(dimensions.width) × \(dimensions.height)").foregroundStyle(.secondary) }
                    }
                }
                row("开始时间", "00:00", compact, changed: options.gifStart > 0) {
                    GIFNumber(converter: converter, isStart: true)
                }
                row("片段长度", "\(decimalLabel(media.duration)) 秒", compact, changed: abs(options.gifDuration - media.duration) > 0.005) {
                    GIFNumber(converter: converter, isStart: false)
                }
                row("声音", media.audio == nil ? "无" : "有", compact, changed: media.audio != nil) { Text("无") }
            }
            notes {
                if converter.inputError.isEmpty {
                    Text("截取 \(decimalLabel(options.gifStart)) 到 \(decimalLabel(min(media.duration, options.gifStart + options.gifDuration))) 秒，源文件共 \(decimalLabel(media.duration)) 秒")
                } else { Text(converter.inputError + "。离开输入框后会自动调整。").foregroundStyle(.orange) }
                Text("GIF 循环播放，时间精度为 0.01 秒，片段越长，文件越大。")
            }
        }
    }

    private func subtitleRows(compact: Bool) -> some View {
        let supported = media.subtitles.filter(\.supported)
        let selected = supported.first { $0.index == options.subtitleIndex }
        return Group {
            group("字幕") {
                row("字幕轨", "\(media.subtitles.count) 条", compact) {
                    if supported.isEmpty { Text("没有可提取的文字字幕轨").foregroundStyle(.secondary) }
                    else {
                        popup("字幕轨", selection: Binding(get: { String(options.subtitleIndex) },
                            set: { if let index = Int($0) { converter.change(\.subtitleIndex, index) } }),
                            items: supported.map { (String($0.index), "\($0.title.isEmpty ? $0.language : $0.title) · \($0.codec) · 轨道 \($0.index)") })
                    }
                }
                row("格式", selected?.codec.uppercased() ?? "—", compact, changed: true) { Text("SRT（UTF-8）") }
                row("样式", "保留", compact, changed: true) { Text("纯文本") }
            }
            notes {
                Text("保留源视频时间轴。画面上的硬字幕、图片字幕和语音不做识别。")
                let unsupported = media.subtitles.filter { !$0.supported }
                if !unsupported.isEmpty { Text("检测到不支持的字幕轨：\(unsupported.map(\.codec).joined(separator: "、"))。") }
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
    private var title: String { isStart ? "开始时间" : "片段长度" }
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
                .accessibilityLabel(title + "（秒）")
                .onSubmit { settle(); focused = false }
                .onChange(of: focused) { active in
                    if active { draft = String(value) }
                    else { settle() }
                }
            Text("秒").foregroundStyle(.secondary)
        }
    }

    private func edit(_ text: String) {
        draft = text
        guard let number = Double(text), number.isFinite, number >= minimum, number <= maximum else {
            converter.inputError = "\(title)需在 \(decimalLabel(minimum))–\(decimalLabel(maximum)) 秒之间"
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
