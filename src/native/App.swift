import AppKit
import SwiftUI
#if canImport(Sparkle)
import Sparkle
#endif

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, NSMenuItemValidation {
    private var converter: Converter?
    private var window: NSWindow?
    private var closePending = false
    private var openAtLaunch: URL?
#if canImport(Sparkle)
    private lazy var updates = SPUStandardUpdaterController(startingUpdater: false, updaterDelegate: self, userDriverDelegate: nil)
#endif

    func applicationDidFinishLaunching(_ notification: Notification) {
        guard let resources = Bundle.main.resourceURL else { NSApp.terminate(nil); return }
        let applicationSupport = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        let profileArgument = "--user-data-dir="
        let profile = CommandLine.arguments.first { $0.hasPrefix(profileArgument) }
            .map { URL(fileURLWithPath: String($0.dropFirst(profileArgument.count)), isDirectory: true) }
            ?? applicationSupport.appendingPathComponent("quick-converter", isDirectory: true)
        let preferences = profile.appendingPathComponent("preferences.json")
        let model = Converter(resources: resources, preferencesURL: preferences)
        converter = model
        NSApp.appearance = model.appearance.native
        installMenu()

        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1240, height: 860),
            styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
        window.title = "Quick Converter"
        window.titlebarAppearsTransparent = true
        window.toolbarStyle = .unifiedCompact
        window.isOpaque = false
        window.backgroundColor = .clear
        window.isMovableByWindowBackground = true
        window.collectionBehavior.insert(.fullScreenPrimary)
        window.minSize = NSSize(width: 960, height: 720)
        let hostingView = NSHostingView(rootView: Workspace(converter: model))
        if #available(macOS 26, *) {
            window.toolbarStyle = .unified
            hostingView.sceneBridgingOptions = [.toolbars]
            window.titleVisibility = .visible
        } else {
            window.titleVisibility = .hidden
            window.toolbar = NSToolbar(identifier: "WorkspaceToolbar")
        }
        window.contentView = hostingView
        window.delegate = self
        model.window = window
        self.window = window
        window.center()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
#if canImport(Sparkle)
        updates.startUpdater()
#endif
        if let url = openAtLaunch { Task { await model.load(url) } }
    }

    func application(_ application: NSApplication, open urls: [URL]) {
        guard urls.count == 1, let url = urls.first else {
            converter?.error = "一次只能处理一个文件，请只打开一个视频或音频"
            return
        }
        if let converter { Task { await converter.load(url) } }
        else { openAtLaunch = url }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    func applicationWillTerminate(_ notification: Notification) { converter?.close() }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard converter?.exporting == true else { return .terminateNow }
        guard !closePending else { return .terminateCancel }
        confirmCancellation { allowed in sender.reply(toApplicationShouldTerminate: allowed) }
        return .terminateLater
    }

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        guard converter?.exporting == true else { return true }
        confirmCancellation { allowed in if allowed { sender.close() } }
        return false
    }

    private func confirmCancellation(_ completion: @escaping (Bool) -> Void) {
        guard !closePending, let converter, let window else { completion(false); return }
        closePending = true
        Task {
            let alert = NSAlert()
            alert.messageText = "转换仍在进行，要取消并关闭吗？"
            alert.addButton(withTitle: "继续转换")
            alert.addButton(withTitle: "取消并关闭")
            let answer = alert.runModal()
            if answer == .alertSecondButtonReturn {
                converter.cancelExport()
                while converter.exporting { try? await Task.sleep(for: .milliseconds(75)) }
            }
            closePending = false
            completion(answer == .alertSecondButtonReturn)
            if answer != .alertSecondButtonReturn { window.makeKeyAndOrderFront(nil) }
        }
    }

    @objc private func chooseSource() { converter?.chooseSource() }
    @objc private func changeAppearance(_ item: NSMenuItem) {
        if let raw = item.representedObject as? String, let appearance = Appearance(rawValue: raw) {
            converter?.setAppearance(appearance)
        }
    }
    func validateMenuItem(_ menuItem: NSMenuItem) -> Bool {
#if canImport(Sparkle)
        if menuItem.action == #selector(checkForUpdates) {
            return converter?.disabled == false && updates.updater.canCheckForUpdates
        }
        if menuItem.action == #selector(toggleAutomaticChecks) {
            menuItem.state = updates.updater.automaticallyChecksForUpdates ? .on : .off
        }
#endif
        if menuItem.action == #selector(changeAppearance(_:)) {
            menuItem.state = converter?.appearance.rawValue == (menuItem.representedObject as? String) ? .on : .off
        }
        if menuItem.action == #selector(chooseSource) { return converter?.disabled == false }
        return true
    }

    private func installMenu() {
        let bar = NSMenu()
        func menu(_ title: String) -> NSMenu {
            let item = NSMenuItem()
            let menu = NSMenu(title: title)
            item.submenu = menu
            bar.addItem(item)
            return menu
        }
        let app = menu("Quick Converter")
        app.addItem(withTitle: "关于 Quick Converter", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
#if canImport(Sparkle)
        app.addItem(withTitle: "检查更新…", action: #selector(checkForUpdates), keyEquivalent: "").target = self
        app.addItem(withTitle: "自动检查更新", action: #selector(toggleAutomaticChecks), keyEquivalent: "").target = self
        app.addItem(.separator())
#endif
        let open = app.addItem(withTitle: "打开文件…", action: #selector(chooseSource), keyEquivalent: "o")
        open.target = self
        app.addItem(.separator())
        app.addItem(withTitle: "隐藏 Quick Converter", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        let hideOthers = app.addItem(withTitle: "隐藏其他", action: #selector(NSApplication.hideOtherApplications(_:)), keyEquivalent: "h")
        hideOthers.keyEquivalentModifierMask = [.command, .option]
        app.addItem(withTitle: "全部显示", action: #selector(NSApplication.unhideAllApplications(_:)), keyEquivalent: "")
        app.addItem(.separator())
        app.addItem(withTitle: "退出 Quick Converter", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")

        let edit = menu("编辑")
        edit.addItem(withTitle: "撤销", action: Selector(("undo:")), keyEquivalent: "z")
        let redo = edit.addItem(withTitle: "重做", action: Selector(("redo:")), keyEquivalent: "z")
        redo.keyEquivalentModifierMask = [.command, .shift]
        edit.addItem(.separator())
        edit.addItem(withTitle: "剪切", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        edit.addItem(withTitle: "复制", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        edit.addItem(withTitle: "粘贴", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        edit.addItem(withTitle: "全选", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")

        let view = menu("显示")
        let appearance = NSMenuItem(title: "外观", action: nil, keyEquivalent: "")
        let choices = NSMenu(title: appearance.title)
        for mode in Appearance.allCases {
            let choice = choices.addItem(withTitle: mode.title, action: #selector(changeAppearance(_:)), keyEquivalent: "")
            choice.target = self
            choice.representedObject = mode.rawValue
            choice.state = converter?.appearance == mode ? .on : .off
        }
        appearance.submenu = choices
        view.addItem(appearance)
        view.addItem(.separator())
        let fullScreen = view.addItem(withTitle: "进入全屏幕", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
        fullScreen.keyEquivalentModifierMask = [.command, .control]

        let windows = menu("窗口")
        windows.addItem(withTitle: "最小化", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windows.addItem(withTitle: "缩放", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
        windows.addItem(withTitle: "关闭窗口", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        NSApp.mainMenu = bar
        NSApp.windowsMenu = windows
    }
}

#if canImport(Sparkle)
extension AppDelegate: SPUUpdaterDelegate {
    @objc private func checkForUpdates() {
        guard converter?.disabled == false, updates.updater.canCheckForUpdates else { return }
        updates.checkForUpdates(nil)
    }

    @objc private func toggleAutomaticChecks() {
        updates.updater.automaticallyChecksForUpdates.toggle()
    }

    func updater(_ updater: SPUUpdater, mayPerform updateCheck: SPUUpdateCheck) throws {
        if converter?.exporting == true { throw EngineError("请在导出完成后检查更新。") }
    }

    // A background check started before export may finish while it is in progress.
    func updater(_ updater: SPUUpdater, shouldProceedWithUpdate updateItem: SUAppcastItem, updateCheck: SPUUpdateCheck) throws {
        try self.updater(updater, mayPerform: updateCheck)
    }

    func updater(_ updater: SPUUpdater, shouldPostponeRelaunchForUpdate item: SUAppcastItem,
                 untilInvokingBlock installHandler: @escaping () -> Void) -> Bool {
        guard let converter, converter.exporting else { return false }
        Task {
            for await exporting in converter.$exporting.values where !exporting {
                installHandler()
                return
            }
        }
        return true
    }
}
#endif

@main
struct QuickConverter {
    @MainActor static func main() {
        let app = NSApplication.shared
        let delegate = AppDelegate()
        app.delegate = delegate
        app.setActivationPolicy(.regular)
        withExtendedLifetime(delegate) { app.run() }
    }
}
