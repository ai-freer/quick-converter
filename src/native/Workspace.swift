import AppKit
import AVKit
import SwiftUI
import UniformTypeIdentifiers

func byteLabel(_ bytes: Int64) -> String {
    switch bytes {
    case 1_000_000_000...: String(format: "%.2f GB", Double(bytes) / 1e9)
    case 1_000_000...: String(format: "%.1f MB", Double(bytes) / 1e6)
    default: "\(max(1, Int((Double(bytes) / 1_000).rounded()))) KB"
    }
}

func timeLabel(_ seconds: Double) -> String {
    let whole = Int(max(0, seconds))
    return whole >= 3_600 ? String(format: "%d:%02d:%02d", whole / 3_600, whole / 60 % 60, whole % 60)
      : String(format: "%02d:%02d", whole / 60, whole % 60)
}

func timeCode(_ seconds: Double) -> String {
    let milliseconds = Int((max(0, seconds) * 1_000).rounded())
    return String(format: "%02d:%02d.%03d", milliseconds / 60_000, milliseconds / 1_000 % 60, milliseconds % 1_000)
}

func decimalLabel(_ value: Double, digits: Int = 2) -> String {
    value.formatted(.number.precision(.fractionLength(0...digits)).locale(Locale(identifier: "zh_CN")))
}

func bitrateLabel(_ bits: Double) -> String {
    bits >= 1e6 ? "\(decimalLabel(bits / 1e6)) Mbps" : "\(decimalLabel(bits / 1e3, digits: 1)) kbps"
}

func codecLabel(_ codec: String) -> String {
    ["h264": "H.264", "hevc": "H.265 / HEVC", "pcm_s16le": "PCM"][codec] ?? codec.uppercased()
}

@available(macOS 26, *)
func clearGlass(_ scheme: ColorScheme, lens: Bool = false) -> Glass {
    .clear.tint(.black.opacity((scheme == .dark ? 0.25 : 0.10) * (lens ? 0.3 : 1)))
}

private struct WindowBackdrop: NSViewRepresentable {
    func makeNSView(context: Context) -> NSVisualEffectView {
        let view = NSVisualEffectView()
        view.material = .underWindowBackground
        view.blendingMode = .behindWindow
        view.state = .followsWindowActiveState
        return view
    }

    func updateNSView(_ view: NSVisualEffectView, context: Context) {}
}

struct GlassButton: ViewModifier {
    @Environment(\.colorScheme) private var scheme

    func body(content: Content) -> some View {
        if #available(macOS 26.1, *) { content.buttonStyle(.glass(clearGlass(scheme))).buttonBorderShape(.capsule) }
        else if #available(macOS 26, *) { content.buttonStyle(.glass).buttonBorderShape(.capsule) }
        else { content.buttonStyle(.bordered) }
    }
}

struct GlassIconButton: ViewModifier {
    @Environment(\.colorScheme) private var scheme

    func body(content: Content) -> some View {
        if #available(macOS 26.1, *) { content.buttonStyle(.glass(clearGlass(scheme))).buttonBorderShape(.circle) }
        else if #available(macOS 26, *) { content.buttonStyle(.glass).buttonBorderShape(.circle) }
        else { content.buttonStyle(.bordered) }
    }
}

struct Panel: ViewModifier {
    let color: Color
    var radius: CGFloat = 18

    func body(content: Content) -> some View {
        content
            .background(color, in: RoundedRectangle(cornerRadius: radius))
            .overlay { RoundedRectangle(cornerRadius: radius).strokeBorder(.primary.opacity(0.06), lineWidth: 1) }
    }
}

struct MainAction: ViewModifier {
    func body(content: Content) -> some View {
        if #available(macOS 26, *) { content.buttonStyle(.glassProminent).buttonBorderShape(.capsule).tint(.blue) }
        else { content.buttonStyle(.borderedProminent).tint(.blue) }
    }
}

private struct LocationRowStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View { LocationRow(configuration: configuration) }
}

private struct LocationRow: View {
    let configuration: ButtonStyleConfiguration
    @Environment(\.isEnabled) private var enabled
    @Environment(\.colorScheme) private var scheme
    @State private var hovering = false

    var body: some View {
        configuration.label
            .padding(.horizontal, 12)
            .frame(height: 36)
            .background(Color.white.opacity(scheme == .dark ? 0.06 : 0.42), in: RoundedRectangle(cornerRadius: 10))
            .overlay {
                RoundedRectangle(cornerRadius: 10)
                    .fill(Color.primary.opacity(configuration.isPressed ? 0.08 : hovering && enabled ? 0.04 : 0))
            }
            .overlay { RoundedRectangle(cornerRadius: 10).strokeBorder(.primary.opacity(0.04), lineWidth: 1) }
            .opacity(enabled ? 1 : 0.5)
            .contentShape(RoundedRectangle(cornerRadius: 10))
            .onHover { hovering = $0 }
    }
}

private struct SelectedModeGlass: ViewModifier {
    let selected: Bool
    let namespace: Namespace.ID
    @Environment(\.colorScheme) private var scheme

    @ViewBuilder func body(content: Content) -> some View {
        if #available(macOS 26, *) {
            if selected {
                content
                    .glassEffect(clearGlass(scheme, lens: true).interactive(), in: .capsule)
                    .glassEffectID("selected-mode", in: namespace)
            } else {
                content
            }
        } else {
            content.background { if selected { Capsule().fill(.primary.opacity(0.12)) } }
        }
    }
}

private struct ModeTrack: ViewModifier {
    @Environment(\.colorScheme) private var scheme

    @ViewBuilder func body(content: Content) -> some View {
        if #available(macOS 26, *) {
            GlassEffectContainer { content }.padding(2).glassEffect(clearGlass(scheme), in: .capsule)
        } else {
            content.padding(3).background(.regularMaterial, in: Capsule())
        }
    }
}

private struct PreviewPlayer: NSViewRepresentable {
    let player: AVPlayer
    func makeNSView(context: Context) -> AVPlayerView {
        let view = AVPlayerView()
        view.controlsStyle = .inline
        view.showsFullScreenToggleButton = false
        view.videoGravity = .resizeAspect
        view.player = player
        return view
    }
    func updateNSView(_ view: AVPlayerView, context: Context) { view.player = player }
}

private struct SystemToolbar<Modes: View, Status: View>: ViewModifier {
    let modes: Modes
    let status: Status

    @ViewBuilder func body(content: Content) -> some View {
        if #available(macOS 26, *) {
            content.toolbar {
                ToolbarItem(placement: .principal) { modes }
                    .sharedBackgroundVisibility(.hidden)
                ToolbarItem(placement: .primaryAction) { status.padding(.trailing, 12) }
                    .sharedBackgroundVisibility(.hidden)
            }
        } else {
            content
        }
    }
}

struct Workspace: View {
    @ObservedObject var converter: Converter
    @Environment(\.colorScheme) private var scheme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var dragging = false
    @Namespace private var modeGlass

    var body: some View {
        GeometryReader { geometry in
            VStack(spacing: 10) {
                if embedsToolbar { inlineToolbar }
                if let media = converter.media {
                    HStack(spacing: 10) {
                        sidebar(media).frame(width: geometry.size.width > 1080 ? 320 : 270)
                        Comparison(converter: converter, media: media)
                            .modifier(Panel(color: panelColor))
                    }
                    if let video = media.video, converter.options.mode == .video || converter.options.mode == .gif {
                        FilmTimeline(converter: converter, video: video, compact: geometry.size.height < 780)
                            .modifier(Panel(color: panelColor))
                    }
                } else { empty }
                if !converter.error.isEmpty || !converter.notice.isEmpty { message }
                footer(compact: geometry.size.width <= 1080)
            }
            .padding(.horizontal, 10)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background { WindowBackdrop().ignoresSafeArea() }
        }
        .contentShape(Rectangle())
        .overlay {
            if dragging, !converter.disabled, converter.media != nil {
                VStack(spacing: 10) {
                    Image(systemName: "arrow.down.to.line").font(.system(size: 38))
                    Text(L("松开，放入文件", "Drop to open")).font(.title2.bold())
                    Text(L("一次处理一个视频或音频", "One video or audio file at a time")).foregroundStyle(.secondary)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(.regularMaterial)
                .allowsHitTesting(false)
            }
        }
        .onDrop(of: [.fileURL], isTargeted: $dragging) { providers in
            guard !converter.disabled else { return false }
            guard providers.count == 1, let provider = providers.first else {
                converter.error = "一次只能处理一个文件，请只拖入一个视频或音频"
                return false
            }
            _ = provider.loadObject(ofClass: NSURL.self) { object, _ in
                if let url = object as? URL { Task { @MainActor in await converter.load(url) } }
            }
            return true
        }
        .font(.system(size: 13))
        .ignoresSafeArea(.container, edges: embedsToolbar ? .top : [])
        .modifier(SystemToolbar(modes: modeButtons, status: engineLabel))
        .environment(\.locale, Locale(identifier: converter.language == .zh ? "zh_CN" : "en_US"))
    }

    private var panelColor: Color {
        scheme == .dark ? Color(red: 0.137, green: 0.137, blue: 0.145) : .white
    }

    private var embedsToolbar: Bool {
        if #available(macOS 26, *) { return false }
        return true
    }

    private var inlineToolbar: some View {
        ZStack {
            HStack {
                Text("Quick Converter").fontWeight(.semibold).padding(.leading, 78)
                Spacer()
                engineLabel
            }
            .padding(.trailing, 8)
            modeButtons
        }
        .frame(height: 44)
    }

    private var modeButtons: some View {
        HStack(spacing: 2) {
            ForEach(Mode.allCases) { mode in
                if converter.media == nil {
                    modeLabel(mode, selected: false)
                        .foregroundStyle(.secondary)
                } else {
                    let selected = converter.options.mode == mode
                    let unavailable = converter.unavailable(mode)
                    Button { converter.selectMode(mode) } label: {
                        modeLabel(mode, selected: selected)
                            .foregroundStyle(.primary)
                            .modifier(SelectedModeGlass(selected: selected, namespace: modeGlass))
                            .contentShape(Capsule())
                    }
                    .buttonStyle(.plain)
                    .disabled(converter.disabled || unavailable != nil)
                    .help(unavailable ?? mode.title)
                    .accessibilityAddTraits(selected ? .isSelected : [])
                }
            }
        }
        .modifier(ModeTrack())
        .animation(.smooth(duration: 0.32), value: converter.options.mode)
    }

    private func modeLabel(_ mode: Mode, selected: Bool) -> some View {
        Label(mode.title, systemImage: mode.icon)
            .labelStyle(.titleAndIcon)
            .font(.system(size: 14, weight: selected ? .semibold : .medium))
            .frame(width: 88, height: 32)
    }

    private var engineLabel: some View {
        Label(engineStatus, systemImage: "bolt")
            .labelStyle(.titleAndIcon)
            .font(.system(size: 12))
            .foregroundStyle(.secondary)
    }

    private var engineStatus: String {
        guard let hardware = converter.hardware else { return L("正在检测转换引擎", "Checking media engine…") }
        return hardware.h264 || hardware.hevc ? L("Mac 硬件加速已就绪", "Hardware acceleration ready") : L("本地转换引擎已就绪", "Media engine ready")
    }

    private var empty: some View {
        let dropReady = dragging && !converter.disabled
        let title = dropReady ? L("松开，放入文件", "Drop to open") : L("拖入视频或音频", "Drop a video or audio file")
        return VStack(spacing: 20) {
            importMark
                .scaleEffect(dropReady && !reduceMotion ? 1.06 : 1)
                .animation(reduceMotion ? nil : .easeOut(duration: 0.16), value: dropReady)
            Text(converter.loading ? L("正在读取文件…", "Opening file…") : title)
                .font(.system(size: 30, weight: .semibold))
                .accessibilityAddTraits(.isHeader)
            Button(action: converter.chooseSource) {
                Label(L("选择文件…", "Choose File…"), systemImage: "folder")
                    .font(.system(size: 15, weight: .semibold))
                    .padding(.horizontal, 10)
                    .frame(minHeight: 28)
            }
            .modifier(MainAction())
            .controlSize(.large)
            .disabled(converter.disabled)
            VStack(spacing: 12) {
                HStack(spacing: 8) {
                    ForEach(["MP4", "MOV", "MKV", "WebM", "MP3"], id: \.self) { format in
                        Text(format)
                            .font(.system(size: 12, weight: .medium))
                            .padding(.horizontal, 10)
                            .padding(.vertical, 4)
                            .background(.primary.opacity(0.06), in: Capsule())
                    }
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(L("支持 MP4、MOV、MKV、WebM、MP3 等格式", "Supports MP4, MOV, MKV, WebM, MP3 and more"))
                Text(L("本机转换，不修改原文件", "Converted locally. Your original stays intact.")).font(.system(size: 12))
            }
            .foregroundStyle(.secondary)
        }
        .padding(.vertical, 28)
        .frame(width: 460)
        .overlay {
            if dropReady {
                RoundedRectangle(cornerRadius: 24)
                    .strokeBorder(.blue.opacity(0.7), lineWidth: 2)
                    .allowsHitTesting(false)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private var importMark: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 20)
                .fill(.blue.opacity(0.10))
                .frame(width: 98, height: 82)
                .offset(x: 5, y: 4)
            Image(systemName: "doc.on.doc")
                .font(.system(size: 59, weight: .light))
                .symbolRenderingMode(.hierarchical)
            Image(systemName: "film")
                .font(.system(size: 20, weight: .medium))
                .offset(x: -9, y: 11)
        }
        .foregroundStyle(.blue)
        .frame(width: 112, height: 96)
        .accessibilityHidden(true)
    }

    private func sidebar(_ media: Media) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                stage(media)
                VStack(alignment: .leading, spacing: 3) {
                    Text(media.name).font(.system(size: 15, weight: .semibold)).lineLimit(1).truncationMode(.middle).help(media.path)
                    Text("\(byteLabel(media.size))   \(timeLabel(media.duration))").foregroundStyle(.secondary)
                    Text(L("\(media.audioCount) 条音轨，\(media.subtitles.count) 条字幕轨", "Audio tracks: \(media.audioCount)   Subtitles: \(media.subtitles.count)")).foregroundStyle(.tertiary)
                }
                .font(.system(size: 12))
                HStack(spacing: 8) {
                    sidebarButton(L("显示源文件", "Show in Finder")) { converter.reveal(media.url) }.help(media.path)
                    sidebarButton(L("更换文件", "Change File"), action: converter.chooseSource).disabled(converter.disabled)
                    Spacer(minLength: 0)
                }
            }
            .padding(12)
        }
        .modifier(Panel(color: panelColor))
    }

    private func sidebarButton(_ title: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title).fontWeight(.medium).frame(minHeight: 24)
        }
            .modifier(GlassButton())
            .controlSize(.large)
    }

    private func stage(_ media: Media) -> some View {
        ZStack {
            Color(red: 0.09, green: 0.09, blue: 0.10)
            if media.video == nil {
                VStack(spacing: 7) {
                    Image(systemName: "music.note").font(.system(size: 27))
                    Text(L("音频文件", "Audio file")).font(.system(size: 12))
                    if !converter.playbackFailed { PreviewPlayer(player: converter.player).frame(height: 36) }
                }
                .foregroundStyle(.white.opacity(0.64))
                .padding(12)
            } else if !converter.playbackFailed {
                PreviewPlayer(player: converter.player).accessibilityLabel(L("源视频预览", "Video preview"))
            } else if converter.preview == nil {
                VStack(spacing: 8) {
                    Image(systemName: "play.rectangle").font(.system(size: 28))
                    Text(L("这个编码无法在窗口内播放，不影响转换", "Preview unavailable for this codec. You can still export.")).font(.system(size: 12))
                }
                .foregroundStyle(.white.opacity(0.64))
            }
            if media.video != nil, let preview = converter.preview, converter.scrubbing || converter.playbackFailed {
                Color.black
                Image(nsImage: preview).resizable().scaledToFit().accessibilityLabel(L("时间轴所在画面", "Current frame"))
                if !converter.playbackFailed {
                    VStack {
                        Spacer()
                        HStack {
                            Button {
                                converter.returnToPlayback()
                                converter.player.play()
                            } label: { Image(systemName: "play.fill") }
                                .accessibilityLabel(L("播放源视频", "Play video"))
                                .modifier(GlassIconButton())
                                .controlSize(.large)
                            Spacer()
                        }
                    }
                    .padding(8)
                    .environment(\.colorScheme, .dark)
                }
            }
            if converter.loading {
                Text(L("正在分析文件…", "Analyzing file…"))
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(.black.opacity(0.6)).foregroundStyle(.white)
            }
        }
        .aspectRatio(16 / 9, contentMode: .fit)
        .clipShape(RoundedRectangle(cornerRadius: 10))
    }

    private var message: some View {
        HStack {
            Image(systemName: converter.error.isEmpty ? "checkmark.circle" : "exclamationmark.triangle").foregroundStyle(converter.error.isEmpty ? .blue : .red)
            Text(localizedEngineText(converter.error.isEmpty ? converter.notice : converter.error))
            Spacer()
            Button {
                converter.error = ""
                converter.notice = ""
            } label: { Image(systemName: "xmark") }.buttonStyle(.plain).accessibilityLabel(L("关闭提示", "Dismiss"))
        }
        .padding(10)
        .background(panelColor, in: RoundedRectangle(cornerRadius: 10))
    }

    private func footer(compact: Bool) -> some View {
        HStack(spacing: 12) {
            if converter.exporting {
                progressSection
                Button(action: converter.cancelExport) { Text(L("取消导出", "Cancel Export")).frame(minHeight: 24) }
                    .disabled(converter.cancelling)
                    .modifier(GlassButton())
            } else if let output = converter.output {
                Image(systemName: "checkmark.circle.fill").font(.system(size: 20)).foregroundStyle(.green)
                VStack(alignment: .leading, spacing: 2) {
                    Text(L("导出完成", "Export complete") + "   " + byteLabel(output.size)).fontWeight(.semibold)
                    Text(output.path).foregroundStyle(.secondary).lineLimit(1).truncationMode(.middle).help(output.path)
                }
                Spacer()
                Button(action: converter.export) { Text(L("再次导出", "Export Again")).frame(minHeight: 24) }
                    .disabled(!converter.canExport)
                    .modifier(GlassButton())
                Button { converter.reveal(URL(fileURLWithPath: output.path)) } label: {
                    Text(L("在 Finder 中显示", "Show in Finder")).frame(minHeight: 24)
                }
                .modifier(MainAction())
            } else {
                destination(compact: compact)
                Spacer(minLength: 4)
                if converter.media != nil {
                    summary(compact: compact)
                    Button(action: converter.export) {
                        Label(converter.loading ? L("正在读取…", "Opening…") : L("导出文件", "Export"), systemImage: "arrow.down.to.line")
                            .padding(.horizontal, 6)
                            .frame(minHeight: 24)
                    }
                    .modifier(MainAction())
                    .controlSize(.large)
                    .disabled(!converter.canExport)
                }
            }
        }
        .controlSize(.large)
        .padding(.horizontal, 8)
        .padding(.bottom, 9)
        .frame(minHeight: 50)
    }

    private func destination(compact: Bool) -> some View {
        HStack(spacing: 12) {
            Button(action: converter.chooseDirectory) {
                HStack(spacing: 8) {
                    Image(systemName: "folder").foregroundStyle(.secondary)
                    Text(L("保存到", "Save to")).foregroundStyle(.secondary).fixedSize()
                    Text(locationLabel).foregroundStyle(.primary).lineLimit(1).truncationMode(.middle)
                    Spacer(minLength: 8)
                    Image(systemName: "chevron.right").font(.system(size: 11, weight: .semibold)).foregroundStyle(.tertiary)
                }
                .font(.system(size: 13))
                .frame(maxWidth: compact ? 270 : 340)
            }
            .buttonStyle(LocationRowStyle())
            .accessibilityLabel(L("保存位置", "Destination"))
            .accessibilityValue(locationLabel)
            .help(converter.directory.path)
            .disabled(converter.disabled)
            if converter.media != nil {
                if converter.followsSource {
                    Label(L("与源文件相同", "Source folder"), systemImage: "checkmark").foregroundStyle(.secondary)
                } else {
                    Button { converter.setDirectory(nil) } label: {
                        Label(L("与源文件相同", "Source folder"), systemImage: "arrow.uturn.backward")
                    }
                        .buttonStyle(.borderless)
                        .foregroundStyle(.blue)
                        .disabled(converter.disabled)
                        .help(L("保存到源文件所在的文件夹", "Save next to the source file"))
                }
            }
        }
        .font(.system(size: 12))
    }

    private var locationLabel: String {
        (converter.directory.path as NSString).abbreviatingWithTildeInPath
    }

    private func summary(compact: Bool) -> some View {
        let error = converter.inputError.isEmpty ? converter.planError : converter.inputError
        let warning = !error.isEmpty
        return HStack(spacing: 7) {
            Image(systemName: warning ? "exclamationmark.triangle" : "bolt").foregroundStyle(warning ? .orange : .blue)
            Text(localizedEngineText(warning ? error : converter.plan?.route ?? L("正在计算导出方式…", "Preparing export…")))
                .lineLimit(warning ? 2 : 1)
                .foregroundStyle(warning ? Color.orange : Color.secondary)
            if let media = converter.media, let plan = converter.plan, !warning {
                Divider().frame(height: 12)
                Text(plan.estimatedSize.map { L("约 ", "≈ ") + byteLabel($0) } ?? L("大小无法预估", "Size unknown"))
                    .fixedSize().help(L("按码率和时长估算", "Estimated from bitrate and duration"))
                if !compact {
                    Text(L("原 ", "Source ") + byteLabel(media.size)).foregroundStyle(.secondary).fixedSize()
                }
            }
        }
        .font(.system(size: 12))
        .monospacedDigit()
    }

    private var progressSection: some View {
        let progress = converter.progress
        let fraction = min(0.99, (progress?.seconds ?? 0) / max(0.001, progress?.duration ?? 1))
        return VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text(converter.cancelling ? L("正在取消…", "Cancelling…") : progress.map { localizedEngineText($0.route) } ?? L("选择保存位置…", "Choose a destination…")).fontWeight(.medium)
                Spacer()
                if progress != nil { Text("\(Int(fraction * 100))%").foregroundStyle(.blue) }
            }
            ProgressView(value: fraction).accessibilityLabel(L("导出进度", "Export progress"))
            TimelineView(.periodic(from: .now, by: 0.5)) { context in
                Text(L("已用 ", "Elapsed ") + timeLabel(converter.started.map { context.date.timeIntervalSince($0) } ?? 0)
                     + (progress?.speed.map { L("，\($0) 播放速度", " · \($0) speed") } ?? ""))
                    .foregroundStyle(.secondary).font(.system(size: 11))
            }
        }
    }
}
