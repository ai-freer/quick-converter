import AppKit
import AVKit
import SwiftUI
import UniformTypeIdentifiers
import IOKit.pwr_mgt

enum Appearance: String, CaseIterable {
    case system, light, dark
    @MainActor var title: String {
        switch self {
        case .system: L("跟随系统", "System")
        case .light: L("浅色", "Light")
        case .dark: L("深色", "Dark")
        }
    }
    var native: NSAppearance? {
        switch self {
        case .system: nil
        case .light: NSAppearance(named: .aqua)
        case .dark: NSAppearance(named: .darkAqua)
        }
    }
}

private struct Preferences: Codable {
    var directory: String?
    var theme: String?
    var language: String?
}

struct Cover {
    let url: URL
    let image: NSImage
    let time: Double?
    @MainActor var name: String { time == nil ? url.lastPathComponent : L("视频截帧", "Video frame") }
}

struct FilmFrame: Identifiable {
    let seconds: Double
    let image: NSImage?
    var id: Double { seconds }
}

@MainActor
final class Converter: ObservableObject {
    let engine: Engine?
    let player = AVPlayer()
    weak var window: NSWindow?

    @Published private(set) var media: Media?
    @Published private(set) var cover: Cover?
    @Published private(set) var options = Options()
    @Published private(set) var hardware: Hardware?
    @Published private(set) var plan: Plan?
    @Published private(set) var planError = ""
    @Published var inputError = ""
    @Published private(set) var planning = false
    @Published private(set) var appearance = Appearance.system
    @Published private(set) var language = AppLanguage.zh
    @Published private(set) var directory: URL
    @Published private(set) var followsSource = true
    @Published private(set) var loading = false
    @Published private(set) var coverSaving = false
    @Published private(set) var exporting = false
    @Published private(set) var cancelling = false
    @Published private(set) var started: Date?
    @Published private(set) var progress: ExportProgress?
    @Published private(set) var output: ExportResult?
    @Published private(set) var position = 0.0
    @Published private(set) var thumbnails: [FilmFrame] = []
    @Published private(set) var preview: NSImage?
    @Published private(set) var previewAt: Double?
    @Published private(set) var previewError = false
    @Published private(set) var scrubbing = false
    @Published private(set) var stepping = false
    @Published private(set) var playbackFailed = false
    @Published var error = ""
    @Published var notice = ""

    private let preferencesURL: URL
    private let coverDirectory = FileManager.default.temporaryDirectory.appendingPathComponent("quick-converter-\(UUID())")
    private var preferences = Preferences()
    private var planTask: Task<Void, Never>?
    private var previewTask: Task<Void, Never>?
    private var stripTask: Task<Void, Never>?
    private var stepTask: Task<Void, Never>?
    private var stepQueue = [Int]()
    private var exportTask: Task<Void, Never>?
    private var playerStatus: NSKeyValueObservation?
    private var previewPending = false
    @Published private var activePanel: NSSavePanel?

    var disabled: Bool { loading || coverSaving || exporting || activePanel != nil }
    var canExport: Bool { media != nil && plan != nil && planError.isEmpty && inputError.isEmpty && !planning && !disabled }
    var canSetCover: Bool { !disabled && !stepping && previewAt == position && !previewError }
    var lastFrame: Double {
        guard let video = media?.video else { return 0 }
        return max(0, floor((video.duration - 1 / (video.fps > 0 ? video.fps : 30)) * 1_000) / 1_000)
    }
    var maximumGIFStart: Double { max(0, (media?.duration ?? 0) - 0.1) }

    init(resources: URL, preferencesURL: URL) {
        self.preferencesURL = preferencesURL
        directory = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first ?? FileManager.default.homeDirectoryForCurrentUser
        if let data = try? Data(contentsOf: preferencesURL),
           let saved = try? JSONDecoder().decode(Preferences.self, from: data) {
            preferences = saved
            appearance = Appearance(rawValue: saved.theme ?? "") ?? .system
            var isDirectory: ObjCBool = false
            if let path = saved.directory, FileManager.default.fileExists(atPath: path, isDirectory: &isDirectory), isDirectory.boolValue {
                directory = URL(fileURLWithPath: path, isDirectory: true)
                followsSource = false
            }
        }
        let preferred = Locale.preferredLanguages.first ?? Locale.current.identifier
        let systemLanguage: AppLanguage = Locale.Language(identifier: preferred).languageCode?.identifier == "zh" ? .zh : .en
        let selected = preferences.language.flatMap(AppLanguage.init(rawValue:)) ?? systemLanguage
        language = selected
        AppLanguage.current = selected
        do { engine = try Engine(resources: resources) }
        catch { engine = nil; self.error = error.localizedDescription }
        if let engine {
            Task { hardware = try? await engine.call("hardware", false) }
        }
    }

    func close() {
        engine?.close()
        try? FileManager.default.removeItem(at: coverDirectory)
    }

    func unavailable(_ mode: Mode) -> String? {
        guard let media else { return nil }
        switch mode {
        case .video, .gif: return media.video == nil ? L("这个文件没有视频画面", "This file has no video track.") : nil
        case .audio: return media.audio == nil ? L("这个文件没有音轨", "This file has no audio track.") : nil
        case .subtitle: return media.subtitles.isEmpty ? L("这个文件没有字幕轨", "This file has no subtitle tracks.") : nil
        }
    }

    private func showError(_ error: Error) {
        if !(error is CancellationError) { self.error = error.localizedDescription }
    }

    private func savePreferences() {
        do {
            try FileManager.default.createDirectory(at: preferencesURL.deletingLastPathComponent(), withIntermediateDirectories: true)
            try JSONEncoder().encode(preferences).write(to: preferencesURL, options: .atomic)
        } catch { showError(error) }
    }

    func setAppearance(_ value: Appearance) {
        appearance = value
        NSApp.appearance = value.native
        preferences.theme = value.rawValue
        savePreferences()
    }

    func setLanguage(_ value: AppLanguage) {
        guard value != language else { return }
        AppLanguage.current = value
        language = value
        preferences.language = value.rawValue
        savePreferences()
        if !exporting && !loading { requestPlan() }
    }

    private func present(_ panel: NSSavePanel) async -> NSApplication.ModalResponse {
        activePanel = panel
        defer { activePanel = nil }
        return await withCheckedContinuation { continuation in
            let completion: (NSApplication.ModalResponse) -> Void = { continuation.resume(returning: $0) }
            if let window { panel.beginSheetModal(for: window, completionHandler: completion) }
            else { panel.begin(completionHandler: completion) }
        }
    }

    func chooseSource() {
        guard !disabled else { return }
        Task {
            let panel = NSOpenPanel()
            panel.title = L("选择视频或音频", "Choose a Video or Audio File")
            panel.prompt = L("打开", "Open")
            panel.allowedContentTypes = [.movie, .video, .audio]
                + ["mkv", "webm", "mka", "asf"].compactMap { UTType(filenameExtension: $0) }
            panel.allowsMultipleSelection = false
            if await present(panel) == .OK, let url = panel.url { await load(url) }
        }
    }

    func load(_ url: URL) async {
        guard !disabled, let engine, url.isFileURL else { return }
        loading = true
        error = ""
        notice = ""
        defer { loading = false }
        do {
            let imported: Media = try await engine.call("open", ["path": url.path])
            stopPreviewWork()
            plan = nil
            inputError = ""
            output = nil
            progress = nil
            options.prepareResolution(from: media?.video, to: imported.video)
            media = imported
            if followsSource { directory = imported.url.deletingLastPathComponent() }
            if cover?.time != nil { replaceCover(nil) }
            position = 0
            preview = nil
            previewAt = nil
            previewError = false
            thumbnails = []
            scrubbing = false
            playbackFailed = false
            player.pause()
            let item = AVPlayerItem(url: imported.url)
            playerStatus = item.observe(\.status, options: [.initial, .new]) { [weak self] item, _ in
                if item.status == .failed {
                    Task { @MainActor in
                        if self?.player.currentItem === item { self?.playbackFailed = true }
                    }
                }
            }
            player.replaceCurrentItem(with: item)
            options.mode = imported.video == nil ? .audio : .video
            options.gifStart = 0
            options.gifDuration = max(0.1, min(10, imported.duration))
            options.subtitleIndex = imported.subtitles.first(where: \.supported)?.index ?? -1
            requestPlan()
            refreshTimeline()
        } catch { showError(error) }
    }

    func chooseDirectory() {
        guard !disabled else { return }
        Task {
            let panel = NSOpenPanel()
            panel.title = L("选择保存位置", "Choose a Destination")
            panel.prompt = L("选择", "Choose")
            panel.directoryURL = directory
            panel.canChooseDirectories = true
            panel.canChooseFiles = false
            panel.canCreateDirectories = true
            if await present(panel) == .OK, let url = panel.url { setDirectory(url) }
        }
    }

    func setDirectory(_ url: URL?) {
        guard !disabled else { return }
        if let url { directory = url }
        else if let media { directory = media.url.deletingLastPathComponent() }
        else { return }
        followsSource = url == nil
        preferences.directory = url?.path
        savePreferences()
    }

    func selectMode(_ mode: Mode) {
        guard !disabled, unavailable(mode) == nil else { return }
        inputError = ""
        change(\.mode, mode)
        if mode != .video && mode != .gif {
            stopPreviewWork()
            scrubbing = false
        } else { refreshTimeline() }
    }

    func change<Value>(_ key: WritableKeyPath<Options, Value>, _ value: Value) {
        guard !disabled else { return }
        options[keyPath: key] = value
        if options.upscale == "ai", media?.video?.isUpscaling(to: options.resolution) != true {
            options.upscale = "lanczos"
        }
        output = nil
        error = ""
        notice = ""
        requestPlan()
    }

    func gifRange(start: Double, end: Double) {
        guard let media, !disabled else { return }
        let start = min(maximumGIFStart, max(0, start))
        options.gifStart = start
        options.gifDuration = max(0.1, min(media.duration - start, end - start))
        inputError = ""
        output = nil
        requestPlan()
    }

    private func requestPlan() {
        guard let engine, media != nil else { return }
        planTask?.cancel()
        planning = true
        let request = PlanRequest(options: options)
        planTask = Task {
            do {
                try await Task.sleep(for: .milliseconds(70))
                let next: Plan = try await engine.call("plan", request)
                plan = next
                planError = ""
            } catch {
                if Task.isCancelled { return }
                plan = nil
                planError = error.localizedDescription
            }
            planning = false
        }
    }

    private func stopPreviewWork() {
        previewTask?.cancel()
        previewTask = nil
        previewPending = false
        stripTask?.cancel()
        stripTask = nil
        stopStepping()
    }

    private func stopStepping() {
        stepTask?.cancel()
        stepTask = nil
        stepQueue.removeAll()
        stepping = false
    }

    private func refreshTimeline() {
        guard let engine, media?.video != nil else { return }
        if thumbnails.isEmpty, stripTask == nil {
            stripTask = Task {
                defer { if !Task.isCancelled { stripTask = nil } }
                guard let frames: [Thumbnail] = try? await engine.call("filmstrip", false), !Task.isCancelled else { return }
                thumbnails = frames.map { frame in
                    let image = frame.url?.split(separator: ",", maxSplits: 1).last.flatMap { Data(base64Encoded: String($0)) }.flatMap(NSImage.init(data:))
                    return FilmFrame(seconds: frame.seconds, image: image)
                }
            }
        }
        requestPreview()
    }

    private func requestPreview() {
        guard let engine, media?.video != nil else { return }
        previewPending = true
        guard previewTask == nil else { return }
        previewTask = Task {
            defer { if !Task.isCancelled { previewTask = nil } }
            while previewPending && !Task.isCancelled {
                previewPending = false
                let seconds = position
                do {
                    let encoded: String = try await engine.call("preview", FrameRequest(seconds: seconds))
                    guard let data = Data(base64Encoded: encoded), let image = NSImage(data: data) else {
                        throw EngineError("这一位置无法预览")
                    }
                    preview = image
                    previewAt = seconds
                    previewError = false
                } catch {
                    if !Task.isCancelled && !previewPending { previewError = true }
                }
                try? await Task.sleep(for: .milliseconds(30))
            }
        }
    }

    func seek(_ seconds: Double) {
        guard !disabled else { return }
        stopStepping()
        movePlayhead(min(lastFrame, max(0, (seconds * 1_000).rounded() / 1_000)))
    }

    private func movePlayhead(_ seconds: Double) {
        player.pause()
        scrubbing = true
        position = seconds
        previewError = false
        requestPreview()
    }

    func returnToPlayback() {
        scrubbing = false
        player.seek(to: CMTime(seconds: position, preferredTimescale: 60_000))
    }

    func step(_ direction: Int) {
        guard !disabled, let engine, media?.video != nil else { return }
        stepQueue.append(direction)
        guard stepTask == nil else { return }
        stepping = true
        stepTask = Task {
            defer {
                if !Task.isCancelled { stepTask = nil; stepping = false }
            }
            while !stepQueue.isEmpty && !Task.isCancelled {
                let direction = stepQueue.removeFirst()
                do {
                    let next: Double = try await engine.call("step", FrameRequest(seconds: position, direction: direction))
                    movePlayhead(next)
                } catch {
                    if !Task.isCancelled { previewError = true }
                }
            }
        }
    }

    private func replaceCover(_ value: Cover?) {
        if let cover, cover.time != nil { try? FileManager.default.removeItem(at: cover.url) }
        cover = value
        options.coverPath = value?.url.path
    }

    func toggleCover(_ enabled: Bool) {
        if enabled, cover == nil { saveFrameCover(); return }
        change(\.coverPath, enabled ? cover?.url.path : nil)
    }

    func clearCover() {
        guard !disabled else { return }
        replaceCover(nil)
        output = nil
        requestPlan()
    }

    func chooseCover() {
        guard !disabled else { return }
        Task {
            let panel = NSOpenPanel()
            panel.title = L("选择片头封面", "Choose a Cover Image")
            panel.prompt = L("打开", "Open")
            panel.allowedContentTypes = [.png, .jpeg, .webP]
            guard await present(panel) == .OK, let url = panel.url else { return }
            guard let image = NSImage(contentsOf: url), image.isValid else { error = "无法读取这张图片"; return }
            replaceCover(Cover(url: url, image: image, time: nil))
            output = nil
            requestPlan()
        }
    }

    func saveFrameCover() {
        guard canSetCover, let engine else { return }
        coverSaving = true
        let seconds = position
        Task {
            defer { coverSaving = false }
            let url = coverDirectory.appendingPathComponent("\(UUID()).png")
            do {
                try FileManager.default.createDirectory(at: coverDirectory, withIntermediateDirectories: true)
                let _: Bool = try await engine.call("capture", FrameRequest(seconds: seconds, output: url.path))
                guard let image = NSImage(contentsOf: url), image.isValid else { throw EngineError("无法读取选中的视频帧") }
                replaceCover(Cover(url: url, image: image, time: seconds))
                output = nil
                requestPlan()
            } catch {
                try? FileManager.default.removeItem(at: url)
                showError(error)
            }
        }
    }

    func export() {
        guard canExport, let media, let plan, let engine else { return }
        let options = options
        player.pause()
        exporting = true
        cancelling = false
        output = nil
        progress = nil
        notice = ""
        error = ""
        started = nil
        stopPreviewWork()
        exportTask = Task { [self] in
            var assertion = IOPMAssertionID()
            var preventedSleep = false
            defer {
                if preventedSleep { IOPMAssertionRelease(assertion) }
                exporting = false
                cancelling = false
                exportTask = nil
                if options.mode == .video || options.mode == .gif { refreshTimeline() }
            }
            let panel = NSSavePanel()
            panel.title = L("导出到", "Export To")
            panel.prompt = L("保存", "Save")
            panel.canCreateDirectories = true
            panel.directoryURL = directory
            let name = media.url.deletingPathExtension().lastPathComponent + L("_导出", "_export")
            if let type = UTType(filenameExtension: plan.extension), type.preferredFilenameExtension == plan.extension, !type.isDynamic {
                panel.allowedContentTypes = [type]
                panel.nameFieldStringValue = name
            } else {
                panel.nameFieldStringValue = name + "." + plan.extension
            }
            guard await present(panel) == .OK, var url = panel.url, !Task.isCancelled else { return }
            do {
                if url.pathExtension.lowercased() != plan.extension {
                    url.appendPathExtension(plan.extension)
                    let existing: String? = try await engine.call("fingerprint", ["path": url.path])
                    if existing != nil { throw EngineError("添加扩展名后的目标文件已存在，请选择新文件名") }
                }
                let fingerprint: String? = try await engine.call("fingerprint", ["path": url.path])
                started = Date()
                preventedSleep = IOPMAssertionCreateWithName(kIOPMAssertionTypePreventUserIdleSystemSleep as CFString,
                    IOPMAssertionLevel(kIOPMAssertionLevelOn), L("Quick Converter 正在导出", "Quick Converter is exporting") as CFString, &assertion) == kIOReturnSuccess
                output = try await engine.call("export", ExportRequest(options: options, output: url.path, expectedTarget: fingerprint)) { [weak self] update in
                    guard let self else { return }
                    progress = ExportProgress(seconds: update.seconds ?? progress?.seconds, speed: update.speed ?? progress?.speed,
                        route: update.route, duration: update.duration, notice: update.notice)
                    if let message = update.notice { notice = message }
                }
            } catch {
                if Task.isCancelled { notice = "已取消导出，临时文件已清理" }
                else { showError(error) }
            }
        }
    }

    func cancelExport() {
        guard exporting else { return }
        cancelling = true
        activePanel?.cancel(nil)
        exportTask?.cancel()
    }

    func reveal(_ url: URL) { NSWorkspace.shared.activateFileViewerSelecting([url]) }
}
