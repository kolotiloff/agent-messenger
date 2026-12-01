import AppKit
import WebKit
import Darwin

// The page under a transparent title bar (T-082). The page reports the empty
// parts of its top (in page points, from the top left) and the controls in
// them; a press there moves the window, a double click does what the
// system's title bar does.
final class TitlebarWebView: WKWebView {
    var dragZones: [NSRect] = []
    var dragHoles: [NSRect] = []
    var fileDropZones: [NSRect] = []
    var fileDropDraft: Int?
    private let attachmentQueue = DispatchQueue(label: "Kotel file drop")
    override func performDragOperation(_ sender: NSDraggingInfo) -> Bool {
        let local = convert(sender.draggingLocation, from: nil)
        let point = NSPoint(x: local.x, y: isFlipped ? local.y : bounds.height - local.y)
        guard fileDropZones.contains(where: { $0.contains(point) }) else { return super.performDragOperation(sender) }
        let items = sender.draggingPasteboard.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL] ?? []
        guard !items.isEmpty else { return super.performDragOperation(sender) }
        if let draft = fileDropDraft {
            let urls = Array(items.prefix(17))
            attachmentQueue.async { [weak self] in
                var result: [String: Any]
                do {
                    result = ["groups": try DraftDrop.items(urls)]
                } catch {
                    result = ["error": (error as? DraftDrop)?.rawValue ?? DraftDrop.unreadable.rawValue]
                }
                guard let data = try? JSONSerialization.data(withJSONObject: result),
                      let json = String(data: data, encoding: .utf8) else { return }
                DispatchQueue.main.async { [weak self] in
                    self?.evaluateJavaScript("window.messengerDropAttachments?.(\(json), \(draft), \(point.x), \(point.y))")
                }
            }
            return true
        }
        let paths = items.prefix(17).map(\.path)
        guard let data = try? JSONSerialization.data(withJSONObject: paths),
              let json = String(data: data, encoding: .utf8) else { return false }
        evaluateJavaScript("window.messengerDropFiles?.(\(json), \(point.x), \(point.y))")
        return true
    }
    override func mouseDown(with event: NSEvent) {
        let local = convert(event.locationInWindow, from: nil)
        let point = NSPoint(x: local.x, y: isFlipped ? local.y : bounds.height - local.y)
        guard let window = window, dragZones.contains(where: { $0.contains(point) }), !dragHoles.contains(where: { $0.contains(point) }) else {
            super.mouseDown(with: event)
            return
        }
        if event.clickCount == 2 {
            switch UserDefaults.standard.string(forKey: "AppleActionOnDoubleClick") {
            case "Minimize": window.miniaturize(nil)
            case "None": break
            default: window.zoom(nil)
            }
            return
        }
        window.performDrag(with: event)
    }
}

// Read only URLs supplied by the owner's native drop. Limit allocation and
// reject special files without opening them as streams.
private enum DraftDrop: String, Error {
    case limit
    case unreadable

    static func items(_ urls: [URL]) throws -> [[String: Any]] {
        guard urls.count <= 16 else { throw DraftDrop.limit }
        var remaining = 112 * 1024
        var count = 0
        let manager = FileManager.default
        let keys: [URLResourceKey] = [.isDirectoryKey, .isRegularFileKey, .isSymbolicLinkKey]
        return try urls.map { url in
            var files = [[String: Any]]()
            func read(_ entry: URL, _ relative: String) throws {
                count += 1
                guard count <= 64 else { throw DraftDrop.limit }
                let values = try entry.resourceValues(forKeys: Set(keys))
                guard values.isSymbolicLink != true else { throw DraftDrop.unreadable }
                if values.isDirectory == true {
                    files.append(["path": relative, "dir": true])
                    for child in try manager.contentsOfDirectory(at: entry, includingPropertiesForKeys: keys) {
                        try read(child, relative + "/" + child.lastPathComponent)
                    }
                } else if values.isRegularFile == true {
                    let fd = Darwin.open(entry.path, O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK)
                    guard fd >= 0 else { throw DraftDrop.unreadable }
                    let handle = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
                    defer { try? handle.close() }
                    var statInfo = stat()
                    guard fstat(fd, &statInfo) == 0, statInfo.st_mode & S_IFMT == S_IFREG else {
                        throw DraftDrop.unreadable
                    }
                    guard statInfo.st_size <= remaining else { throw DraftDrop.limit }
                    let data = try handle.read(upToCount: remaining + 1) ?? Data()
                    guard data.count <= remaining else { throw DraftDrop.limit }
                    remaining -= data.count
                    files.append(["path": relative, "data": data.base64EncodedString()])
                } else {
                    throw DraftDrop.unreadable
                }
            }
            let name = url.lastPathComponent
            try read(url, name)
            return ["name": name, "files": files]
        }
    }
}

// Project documents run in their own WebView with no app message handlers.
final class HTMLReportView: WKWebView, WKNavigationDelegate {
    func showHTML(_ text: String) {
        navigationDelegate = self
        let escaped = text.replacingOccurrences(of: "&", with: "&amp;")
            .replacingOccurrences(of: "\"", with: "&quot;")
            .replacingOccurrences(of: "<", with: "&lt;")
            .replacingOccurrences(of: ">", with: "&gt;")
        loadHTMLString("""
        <!doctype html>
        <meta charset="utf-8">
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data: blob:; media-src data: blob:; base-uri 'none'; form-action 'none'">
        <style>
          html, body, iframe { width: 100%; height: 100%; margin: 0; }
          iframe { display: block; border: 0; }
        </style>
        <iframe sandbox="allow-scripts" referrerpolicy="no-referrer" title="HTML" srcdoc="\(escaped)"></iframe>
        """, baseURL: nil)
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let frame = action.targetFrame, let url = action.request.url else {
            decisionHandler(.cancel)
            return
        }
        let allowed = frame.isMainFrame ? url.absoluteString == "about:blank" : url.absoluteString == "about:srcdoc"
        decisionHandler(allowed ? .allow : .cancel)
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    private let localPreview = Bundle.main.object(forInfoDictionaryKey: "AMLocalDesktopPreview") as? Bool == true
    var window: NSWindow!
    var web: WKWebView!
    var statusView: NSStackView!
    var statusLabel: NSTextField!
    var statusSpinner: NSProgressIndicator!
    var retryButton: NSButton!
    var statusNote: NSTextField!
    var child: Process?
    var input: Pipe?
    var origin: URL?
    var generation = 0
    var lockFD: Int32 = -1
    lazy var updates = DesktopUpdater()
    let dictation = ComposerDictation()
    let conversationAudio = ConversationAudio()
    private var notificationPoll: Timer?
    var statusItem: NSStatusItem?
    private var reportWindows: [NSWindow] = []
    private var taskWindows: [String: (window: NSWindow, web: WKWebView, url: URL)] = [:]
    private weak var dictationView: WKWebView?

    func applicationDidFinishLaunching(_ notification: Notification) {
        if let renamed = BundleName.migrate(Bundle.main.bundleURL) {
            let configuration = NSWorkspace.OpenConfiguration()
            configuration.createsNewApplicationInstance = true
            configuration.promptsUserIfNeeded = false
            NSWorkspace.shared.openApplication(at: renamed, configuration: configuration) { [weak self] application, _ in
                DispatchQueue.main.async {
                    if let application, application.processIdentifier != getpid(), !application.isTerminated {
                        NSApp.terminate(nil)
                    } else {
                        self?.startDesktop()
                    }
                }
            }
            return
        }
        startDesktop()
    }

    private func startDesktop() {
        // LaunchServices normally reuses the app. flock also covers open -n and
        // direct executable launches without affecting the client's own lock.
        let folder = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/AgentMessenger")
        do { try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700]) }
        catch { fatalLaunch("Не удалось открыть каталог приложения."); return }
        let lockName = localPreview ? "desktop-preview.lock" : "desktop.lock"
        lockFD = Darwin.open(folder.appendingPathComponent(lockName).path, O_CREAT | O_RDWR | O_CLOEXEC | O_NOFOLLOW, 0o600)
        guard lockFD >= 0, flock(lockFD, LOCK_EX | LOCK_NB) == 0 else {
            if let other = NSRunningApplication.runningApplications(withBundleIdentifier: Bundle.main.bundleIdentifier ?? "").first(where: { $0.processIdentifier != getpid() }) {
                other.activate(options: [.activateAllWindows])
                NSApp.terminate(nil)
            } else { fatalLaunch("Другое окно Kotel уже запускается. Откройте его через Dock.") }
            return
        }
        // Read the installed resource directly after an in-place update.
        if let resource = Bundle.main.url(forResource: "KotelIcon", withExtension: "icns"),
           let icon = NSImage(contentsOf: resource) {
            NSApp.applicationIconImage = icon
        }
        if localPreview, let installed = UserDefaults.standard.persistentDomain(forName: "io.github.kolotiloff.agent-messenger") {
            UserDefaults.standard.register(defaults: installed.filter { ["appearance", "chatFont"].contains($0.key) })
        }
        applyTheme(UserDefaults.standard.string(forKey: "appearance") ?? "system")
        buildMenu()
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.userContentController.add(self, name: "updates")
        config.userContentController.add(self, name: "appearance")
        config.userContentController.add(self, name: "chatFont")
        config.userContentController.add(self, name: "windowPreference")
        config.userContentController.add(self, name: "folder")
        config.userContentController.add(self, name: "app")
        config.userContentController.add(self, name: "titlebar")
        config.userContentController.add(self, name: "composerDictation")
        config.userContentController.add(self, name: "conversationAudio")
        config.userContentController.add(self, name: "reportFileSave")
        config.userContentController.add(self, name: "reportFileWindow")
        config.userContentController.add(self, name: "taskWindow")
        dictation.onEvent = { [weak self] id, event, text in
            let payload = ["id": id, "event": event, "text": text ?? ""]
            guard let data = try? JSONSerialization.data(withJSONObject: payload),
                  let json = String(data: data, encoding: .utf8) else { return }
            self?.dictationView?.evaluateJavaScript("window.messengerDictationEvent?.(\(json))")
        }
        dictation.onModels = { [weak self] models in
            guard let data = try? JSONSerialization.data(withJSONObject: models),
                  let json = String(data: data, encoding: .utf8) else { return }
            self?.notifyChatViews("window.messengerDictationModels?.(\(json))")
        }
        conversationAudio.onState = { [weak self] state in
            guard let data = try? JSONSerialization.data(withJSONObject: state),
                  let json = String(data: data, encoding: .utf8) else { return }
            self?.notifyChatViews("window.kotelConversationAudio?.(\(json))")
        }
        conversationAudio.inBackground = { [weak self] in
            guard NSApp.isActive, let self else { return true }
            if self.window?.isVisible == true && self.window?.isMiniaturized == false { return false }
            return !self.taskWindows.values.contains { $0.window.isVisible && !$0.window.isMiniaturized }
        }
        conversationAudio.onNotificationResult = { [weak self] result in
            self?.web?.callAsyncJavaScript("window.kotelNotificationResult?.(result)",
                                          arguments: ["result": result], in: nil, in: .page,
                                          completionHandler: nil)
        }
        conversationAudio.onOpen = { [weak self] project, task in
            self?.showWindow()
            self?.web?.callAsyncJavaScript("window.kotelOpenNotification?.(project, task)",
                                          arguments: ["project": project, "task": task], in: nil, in: .page,
                                          completionHandler: nil)
        }
        conversationAudio.connectNotifications()
        // Timers inside a hidden WebKit page may be throttled by macOS.
        notificationPoll = Timer.scheduledTimer(withTimeInterval: 4, repeats: true) { [weak self] _ in
            guard let self, self.origin != nil, self.conversationAudio.inBackground?() == true else { return }
            self.web?.evaluateJavaScript("window.kotelCheckBackgroundNotifications?.()")
        }
        refreshPageScripts(config.userContentController)
        updates.onStatus = { [weak self] _ in self?.showUpdateStatus() }
        updates.onRun = { [weak self] state in self?.showUpdateRun(state) }
        web = TitlebarWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = false
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1200, height: 850), styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
        window.title = "Kotel"
        // T-082: no separate title bar; the page runs to the top edge and the
        // system's window buttons stay at the top left over it.
        window.titlebarAppearsTransparent = true
        window.titleVisibility = .hidden
        window.acceptsMouseMovedEvents = true
        window.minSize = NSSize(width: 780, height: 600)
        window.isReleasedWhenClosed = false
        window.delegate = self
        window.setFrameAutosaveName("AgentMessengerMainWindow")
        window.center()
        let content = NSView()
        window.contentView = content
        web.translatesAutoresizingMaskIntoConstraints = false
        content.addSubview(web)
        NSLayoutConstraint.activate([web.leadingAnchor.constraint(equalTo: content.leadingAnchor), web.trailingAnchor.constraint(equalTo: content.trailingAnchor), web.topAnchor.constraint(equalTo: content.topAnchor), web.bottomAnchor.constraint(equalTo: content.bottomAnchor)])
        // While the window connects it shows only a spinner. The retry button
        // and the note appear only when connecting failed; choosing another
        // data directory stays in the File menu for the rare case it is needed.
        statusSpinner = NSProgressIndicator()
        statusSpinner.style = .spinning
        statusSpinner.controlSize = .regular
        statusLabel = NSTextField(wrappingLabelWithString: "")
        statusLabel.font = .systemFont(ofSize: 17)
        statusLabel.alignment = .center
        retryButton = NSButton(title: "Повторить подключение", target: self, action: #selector(connect))
        statusNote = NSTextField(wrappingLabelWithString: "Фоновый клиент, задачи и очередь сохраняются.")
        statusNote.alignment = .center
        statusNote.textColor = .secondaryLabelColor
        statusView = NSStackView(views: [statusSpinner, statusLabel, retryButton, statusNote])
        statusView.orientation = .vertical
        statusView.spacing = 18
        statusView.translatesAutoresizingMaskIntoConstraints = false
        content.addSubview(statusView)
        NSLayoutConstraint.activate([statusView.centerXAnchor.constraint(equalTo: content.centerXAnchor), statusView.centerYAnchor.constraint(equalTo: content.centerYAnchor), statusView.widthAnchor.constraint(equalToConstant: 560)])
        buildStatusItem()
        showWindow()
        connect()
    }
    // The menu bar button opens the window. Its view-level context menu is
    // available on secondary click, including Control-click (T-293).
    func buildStatusItem() {
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        guard let button = item.button else { return }
        if let image = NSImage(systemSymbolName: "bubble.left.fill", accessibilityDescription: "Kotel") {
            image.isTemplate = true
            button.image = image
        } else {
            button.title = "AM"
        }
        button.toolTip = "Kotel"
        button.target = self
        button.action = #selector(showWindow)
        let menu = NSMenu()
        let open = menu.addItem(withTitle: "Открыть окно", action: #selector(showWindow), keyEquivalent: ""); open.target = self
        menu.addItem(.separator())
        menu.addItem(withTitle: "Закрыть приложение", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "")
        button.menu = menu
        statusItem = item
    }
    func windowWillClose(_ notification: Notification) {
        guard let closed = notification.object as? NSWindow else { return }
        if closed === window {
            cancelDictation(in: web)
            if taskWindows.isEmpty { NSApp.setActivationPolicy(.accessory) }
        } else if let id = taskWindows.first(where: { $0.value.window === closed })?.key,
                  let task = taskWindows.removeValue(forKey: id) {
            cancelDictation(in: task.web)
            task.web.stopLoading()
            taskWindowClosed(id)
            if !window.isVisible && taskWindows.isEmpty { NSApp.setActivationPolicy(.accessory) }
        }
    }

    func applicationDidBecomeActive(_ notification: Notification) {
        if window != nil { updates.checkAutomaticallyIfDue() }
    }

    func fatalLaunch(_ text: String) {
        let alert = NSAlert(); alert.messageText = "Kotel"; alert.informativeText = text
        alert.runModal(); NSApp.terminate(nil)
    }
    func buildMenu() {
        let bar = NSMenu()
        let appItem = NSMenuItem(); bar.addItem(appItem)
        let appMenu = NSMenu(); appItem.submenu = appMenu
        appMenu.addItem(withTitle: "О Kotel", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        updates.attach(menu: appMenu)
        appMenu.addItem(withTitle: "Скрыть Kotel", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        appMenu.addItem(withTitle: "Закрыть приложение", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        let file = NSMenuItem(); file.title = "Файл"; bar.addItem(file)
        let fileMenu = NSMenu(title: "Файл"); file.submenu = fileMenu
        let show = fileMenu.addItem(withTitle: "Открыть окно", action: #selector(showWindow), keyEquivalent: "0"); show.target = self
        let choose = fileMenu.addItem(withTitle: "Выбрать каталог данных…", action: #selector(chooseData), keyEquivalent: ""); choose.target = self
        let auto = fileMenu.addItem(withTitle: "Использовать сохранённые данные автоматически", action: #selector(automaticData), keyEquivalent: ""); auto.target = self
        fileMenu.addItem(withTitle: "Закрыть окно", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        let edit = NSMenuItem(); edit.title = "Правка"; bar.addItem(edit)
        let editMenu = NSMenu(title: "Правка"); edit.submenu = editMenu
        for (title, selector, key) in [("Отменить", "undo:", "z"), ("Вырезать", "cut:", "x"), ("Копировать", "copy:", "c"), ("Вставить", "paste:", "v"), ("Выделить всё", "selectAll:", "a")] {
            editMenu.addItem(withTitle: title, action: Selector(selector), keyEquivalent: key)
        }
        let view = NSMenuItem(); view.title = "Вид"; bar.addItem(view)
        let viewMenu = NSMenu(title: "Вид"); view.submenu = viewMenu
        let refresh = viewMenu.addItem(withTitle: "Обновить задачи и статусы", action: #selector(refreshMessages), keyEquivalent: "r"); refresh.target = self
        NSApp.mainMenu = bar
    }
    @objc func refreshMessages() {
        guard origin != nil, !web.isHidden else { return }
        web.evaluateJavaScript("window.messengerRefresh && window.messengerRefresh()", completionHandler: nil)
    }
    @objc func showWindow() {
        if NSApp.activationPolicy() != .regular { NSApp.setActivationPolicy(.regular) }
        if window?.isMiniaturized == true { window?.deminiaturize(nil) }
        window?.makeKeyAndOrderFront(nil)
        positionWindowButtons()
        NSApp.activate(ignoringOtherApps: true)
    }
    // Keep the native controls on the web toolbar's 44-point row.
    private func positionWindowButtons() {
        guard let window, let content = window.contentView, !window.styleMask.contains(.fullScreen) else { return }
        let controls: [NSWindow.ButtonType] = [.closeButton, .miniaturizeButton, .zoomButton]
        for (index, type) in controls.enumerated() {
            guard let button = window.standardWindowButton(type), let bar = button.superview else { continue }
            let center = NSPoint(x: 24 + CGFloat(index) * 23, y: content.isFlipped ? 22 : content.bounds.maxY - 22)
            let point = bar.convert(center, from: content)
            button.setFrameOrigin(NSPoint(x: point.x - button.frame.width / 2, y: point.y - button.frame.height / 2))
        }
    }
    func windowDidResize(_ notification: Notification) { positionWindowButtons() }
    func windowDidBecomeKey(_ notification: Notification) { positionWindowButtons() }
    func windowDidExitFullScreen(_ notification: Notification) { positionWindowButtons() }

    @objc func chooseData() {
        let panel = NSOpenPanel(); panel.canChooseDirectories = true; panel.canChooseFiles = false
        panel.allowsMultipleSelection = false; panel.canCreateDirectories = false
        panel.prompt = "Подключить"; panel.message = "Выберите существующий каталог данных Kotel. Файлы и защитные резервы не переносятся и не удаляются."
        if panel.runModal() == .OK, let url = panel.url {
            UserDefaults.standard.set(url.path, forKey: "dataRoot"); connect()
        }
    }
    @objc func automaticData() { UserDefaults.standard.removeObject(forKey: "dataRoot"); connect() }
    func stopUI() {
        dictation.cancel()
        for task in Array(taskWindows.values) { task.window.close() }
        generation += 1
        // EOF revokes this app-owned HTTP server; never send shutdown to client.
        try? input?.fileHandleForWriting.close(); input = nil
        child = nil
        origin = nil
        if lockFD >= 0 { updates.endpoint = nil }
        web?.stopLoading()
    }
    // A failure: the reason, a retry button and a short note.
    func message(_ text: String) {
        statusSpinner.stopAnimation(nil); statusSpinner.isHidden = true
        statusLabel.stringValue = text; statusLabel.isHidden = false
        retryButton.isHidden = false; statusNote.isHidden = false
        statusView.isHidden = false; web.isHidden = true
    }
    // Normal start or restart: only a spinner, no buttons or texts.
    func showConnecting() {
        statusLabel.isHidden = true; retryButton.isHidden = true; statusNote.isHidden = true
        statusSpinner.isHidden = false; statusSpinner.startAnimation(nil)
        statusView.isHidden = false; web.isHidden = true
    }
    @objc func connect() {
        stopUI()
        let version = generation
        refreshPageScripts(web.configuration.userContentController)
        showConnecting()
        guard let executable = Bundle.main.url(forResource: "kotel", withExtension: nil) else { message("В приложении отсутствует клиент. Заново распакуйте проверенную сборку."); return }
        let process = Process(); process.executableURL = executable
        var args: [String] = []
        let installedRoot = localPreview ? UserDefaults.standard.persistentDomain(forName: "io.github.kolotiloff.agent-messenger")?["dataRoot"] as? String : nil
        if let root = UserDefaults.standard.string(forKey: "dataRoot") ?? installedRoot, !root.isEmpty { args += ["--root", root] }
        args.append("desktop"); process.arguments = args
        let output = Pipe(), errors = Pipe(), lifetime = Pipe()
        process.standardOutput = output; process.standardError = errors; process.standardInput = lifetime
        // The app child never inherits a terminal, shell command, or model flag.
        process.terminationHandler = { [weak self] p in
            let data = errors.fileHandleForReading.readDataToEndOfFile()
            let detail = String(data: data.prefix(8192), encoding: .utf8) ?? ""
            DispatchQueue.main.async {
                guard let self = self, self.generation == version else { return }
                self.message("Соединение с окном завершено. Фоновый клиент и письма сохраняются.\n\n" + (detail.isEmpty ? "Повторите подключение." : detail))
            }
        }
        child = process; input = lifetime
        do { try process.run() } catch { stopUI(); message("Не удалось запустить встроенный клиент: \(error.localizedDescription)"); return }
        // Close the parent's duplicates; only the child holds these pipe ends.
        try? output.fileHandleForWriting.close(); try? errors.fileHandleForWriting.close(); try? lifetime.fileHandleForReading.close()
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            var line = Data()
            while line.count < 2048 {
                let byte = output.fileHandleForReading.readData(ofLength: 1)
                if byte.isEmpty || byte == Data([10]) { break }
                line.append(byte)
            }
            let text = String(data: line, encoding: .utf8) ?? ""
            DispatchQueue.main.async {
                guard let self = self, self.generation == version, process.isRunning else { return }
                guard let url = URL(string: text), self.validEndpoint(url) else { self.stopUI(); self.message("Клиент не подтвердил безопасный локальный адрес окна."); return }
                self.origin = url
                self.updates.connect(url, window: self.window)
                self.web.load(URLRequest(url: url))
            }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 30) { [weak self] in
            guard let self = self, self.generation == version, self.origin == nil else { return }
            self.stopUI(); self.message("Клиент не ответил вовремя. Защитные резервы сохранены. Повторите подключение.")
        }
    }
    func validEndpoint(_ url: URL) -> Bool {
        guard url.scheme == "http", url.host == "127.0.0.1", let port = url.port, port > 0 && port < 65536,
              url.user == nil, url.password == nil, url.path == "/", url.query == nil,
              let token = url.fragment, token.count == 64 else { return false }
        return token.allSatisfy { "0123456789abcdef".contains($0) }
    }
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url, let frame = navigationAction.targetFrame else {
            decisionHandler(.cancel)
            return
        }
        if !frame.isMainFrame && url.absoluteString == "about:srcdoc" {
            decisionHandler(.allow)
            return
        }
        guard let allowed = origin,
              url.scheme == allowed.scheme, url.host == allowed.host, url.port == allowed.port,
              url.user == nil, url.password == nil
        else { decisionHandler(.cancel); return }
        let allowedPage: Bool
        if webView === web {
            allowedPage = frame.isMainFrame ? (url.path == "/" && url.query == nil) : ["/task-pane", "/html-preview"].contains(url.path)
        } else if let task = taskWindows.values.first(where: { $0.web === webView }) {
            allowedPage = frame.isMainFrame ? (url.path == task.url.path && url.query == task.url.query) : url.path == "/html-preview"
        } else { allowedPage = false }
        guard allowedPage else { decisionHandler(.cancel); return }
        decisionHandler(.allow)
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard webView === web else { return }
        statusSpinner.stopAnimation(nil); statusView.isHidden = true; web.isHidden = false; showUpdateStatus()
    }
    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) { cancelDictation(in: webView) }
    func showUpdateStatus() {
        let status: [String: Any] = ["version": updates.shownVersion ?? "", "installedVersion": Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "", "channel": "github", "detail": updates.fetchStatus, "checking": updates.fetching || updates.waitingForDownload]
        guard let data = try? JSONSerialization.data(withJSONObject: status), let json = String(data: data, encoding: .utf8) else { return }
        web?.evaluateJavaScript("window.messengerUpdateStatus && window.messengerUpdateStatus(" + json + ")", completionHandler: nil)
    }
    // The update dialog of the page follows Sparkle's steps (T-199).
    func showUpdateRun(_ state: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: state), let json = String(data: data, encoding: .utf8) else { return }
        web?.evaluateJavaScript("window.messengerUpdateRun && window.messengerUpdateRun(" + json + ")", completionHandler: nil)
    }
    // The project folder is chosen in a standard panel; only its path goes to the page.
    func pickProjectFolder() {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true; panel.canChooseFiles = false; panel.allowsMultipleSelection = false
        panel.canCreateDirectories = true; panel.prompt = "Выбрать"; panel.message = "Папка проекта на этом компьютере"
        guard let window = window else { return }
        panel.beginSheetModal(for: window) { [weak self] response in
            guard response == .OK, let url = panel.url,
                  let data = try? JSONSerialization.data(withJSONObject: [url.path]), let json = String(data: data, encoding: .utf8) else { return }
            self?.web?.evaluateJavaScript("window.messengerFolderPicked && window.messengerFolderPicked(" + json + "[0])", completionHandler: nil)
        }
    }
    private static let chatFonts = ["system", "system-readable", "inter", "source-sans"]

    private var preferencesKey: String {
        "windowPreferences." + (UserDefaults.standard.string(forKey: "dataRoot") ?? "default")
    }
    private static let windowPreferenceKeys = ["kotel-task-panes", "kotel-active-pane", "kotel-pane-layout", "messenger-notice-dismissal", "kotel-conversation-audio"]
    func refreshPageScripts(_ controller: WKUserContentController) {
        let defaults = UserDefaults.standard
        let savedTheme = defaults.string(forKey: "appearance") ?? "system"
        let theme = ["system", "light", "dark"].contains(savedTheme) ? savedTheme : "system"
        let savedFont = defaults.string(forKey: "chatFont") ?? "inter"
        let font = Self.chatFonts.contains(savedFont) ? savedFont : "inter"
        controller.removeAllUserScripts()
        let source = "window.messengerInitialTheme = '\(theme)'; window.messengerInitialChatFont = '\(font)'; window.amMacTitlebar = true"
        let preferences = defaults.dictionary(forKey: preferencesKey) as? [String: String] ?? [:]
        let data = try? JSONSerialization.data(withJSONObject: preferences)
        let json = data.flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
        controller.addUserScript(WKUserScript(source: source + "; window.messengerPreferences = " + json, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    }
    func rects(_ value: Any?) -> [NSRect] {
        guard let list = value as? [[Double]] else { return [] }
        return list.prefix(64).compactMap { r in r.count == 4 && r.allSatisfy({ $0.isFinite }) ? NSRect(x: r[0], y: r[1], width: r[2], height: r[3]) : nil }
    }
    func applyTheme(_ theme: String) {
        NSApp.appearance = theme == "dark" ? NSAppearance(named: .darkAqua) : theme == "light" ? NSAppearance(named: .aqua) : nil
    }
    private func saveReportFile(_ body: [String: String], in source: WKWebView) {
        guard let id = body["id"].flatMap(UUID.init(uuidString:)) else { return }
        func finish(_ result: String) {
            source.evaluateJavaScript("window.taskFiles?.saved('\(id.uuidString.lowercased())', '\(result)')")
        }
        guard let name = body["name"], !name.isEmpty, name != ".", name != "..",
              name.utf8.count <= 255, name.rangeOfCharacter(from: CharacterSet(charactersIn: "/\\:").union(.controlCharacters)) == nil,
              let encoded = body["data"], encoded.utf8.count <= 1_400_000,
              let data = Data(base64Encoded: encoded), data.count <= 1_048_576,
              let window = source.window, window.isKeyWindow, window.attachedSheet == nil else { finish("failed"); return }
        let panel = NSSavePanel()
        panel.nameFieldStringValue = name
        panel.canCreateDirectories = true
        panel.beginSheetModal(for: window) { response in
            guard response == .OK, let url = panel.url else { finish("cancelled"); return }
            do { try data.write(to: url, options: .atomic); finish("saved") }
            catch { finish("failed") }
        }
    }
    private func openReportWindow(_ body: [String: Any], in source: WKWebView) {
        let hasHTML = body["format"] as? String == "html"
        guard let name = body["name"] as? String, !name.isEmpty, name.utf8.count <= 1024,
              let text = body["text"] as? String, text.utf8.count <= (hasHTML ? 4_194_304 : 1_048_576),
              source.window?.isKeyWindow == true else { return }
        let preview = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 860, height: 680),
                               styleMask: [.titled, .closable, .miniaturizable, .resizable],
                               backing: .buffered, defer: false)
        preview.title = name
        preview.isReleasedWhenClosed = false
        preview.minSize = NSSize(width: 340, height: 240)
        if hasHTML {
            let configuration = WKWebViewConfiguration()
            configuration.websiteDataStore = .nonPersistent()
            let content = HTMLReportView(frame: .zero, configuration: configuration)
            preview.contentView = content
            content.showHTML(text)
            showReportWindow(preview)
            return
        }
        let scroll = NSTextView.scrollableTextView()
        guard let content = scroll.documentView as? NSTextView else { return }
        content.isEditable = false
        content.textContainerInset = NSSize(width: 16, height: 16)
        content.font = .monospacedSystemFont(ofSize: NSFont.systemFontSize, weight: .regular)
        content.string = text
        preview.contentView = scroll
        showReportWindow(preview)
        if let line = body["line"] as? Int, line > 0 {
            let source = text as NSString
            var start = 0
            for _ in 1..<line {
                if start >= source.length { return }
                start = NSMaxRange(source.lineRange(for: NSRange(location: start, length: 0)))
            }
            if start < source.length {
                let range = source.lineRange(for: NSRange(location: start, length: 0))
                content.setSelectedRange(range)
                content.scrollRangeToVisible(range)
            }
        }
    }
    private func showReportWindow(_ preview: NSWindow) {
        reportWindows.removeAll { !$0.isVisible && !$0.isMiniaturized }
        reportWindows.append(preview)
        preview.center()
        preview.makeKeyAndOrderFront(nil)
    }
    private func notifyChatViews(_ script: String) {
        web?.evaluateJavaScript(script)
        for task in taskWindows.values { task.web.evaluateJavaScript(script) }
    }
    private func cancelDictation(in source: WKWebView) {
        if dictationView === source { dictation.cancel(); dictationView = nil }
        source.evaluateJavaScript("window.messengerCancelDictation?.()")
    }
    private func taskWindowClosed(_ id: String, failed: Bool = false) {
        web?.callAsyncJavaScript("window.messengerTaskWindowClosed?.(id, failed)",
                                 arguments: ["id": id, "failed": failed], in: nil, in: .page, completionHandler: nil)
    }
    private func handleTaskWindow(_ body: [String: Any]) {
        guard let action = body["action"] as? String, let id = body["id"] as? String,
              !id.isEmpty, id.utf8.count <= 256 else { return }
        if let existing = taskWindows[id]?.window {
            if existing.isMiniaturized { existing.deminiaturize(nil) }
            existing.makeKeyAndOrderFront(nil)
            return
        }
        guard action == "open", window.isKeyWindow, let origin,
              let project = body["project"] as? String, !project.isEmpty, project.utf8.count <= 1024,
              let title = body["title"] as? String,
              var route = URLComponents(url: origin, resolvingAgainstBaseURL: false) else {
            taskWindowClosed(id, failed: action == "open")
            return
        }
        route.path = "/task-pane"
        route.queryItems = [URLQueryItem(name: "task", value: id), URLQueryItem(name: "project", value: project)]
        route.percentEncodedQuery = route.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
        guard let url = route.url else { taskWindowClosed(id, failed: true); return }
        let config = WKWebViewConfiguration()
        config.websiteDataStore = web.configuration.websiteDataStore
        config.userContentController = web.configuration.userContentController
        let chat = WKWebView(frame: .zero, configuration: config)
        chat.navigationDelegate = self
        let separate = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 860, height: 720),
                                styleMask: [.titled, .closable, .miniaturizable, .resizable],
                                backing: .buffered, defer: false)
        separate.minSize = NSSize(width: 340, height: 300)
        separate.isReleasedWhenClosed = false
        separate.delegate = self
        separate.title = title
        separate.contentView = chat
        if let screen = window.screen ?? NSScreen.main {
            let bounds = screen.visibleFrame
            let width = min(separate.frame.width, bounds.width)
            let height = min(separate.frame.height, bounds.height)
            let right = window.frame.maxX + 12
            let left = window.frame.minX - 12 - width
            let x = right + width <= bounds.maxX ? right : left >= bounds.minX ? left : bounds.maxX - width
            let y = max(bounds.minY, min(window.frame.maxY, bounds.maxY) - height)
            separate.setFrame(NSRect(x: x, y: y, width: width, height: height), display: false)
        } else { separate.center() }
        taskWindows[id] = (separate, chat, url)
        separate.makeKeyAndOrderFront(nil)
        chat.load(URLRequest(url: url))
    }
    private func handleDictation(_ body: [String: Any], in source: WKWebView) {
        switch body["action"] as? String {
        case "models": dictation.reportModels()
        case "download":
            if let model = body["model"] as? String { dictation.downloadModel(model) }
        case "select":
            if let model = body["model"] as? String { dictation.selectModel(model) }
        case "remove-model":
            if let model = body["model"] as? String { dictation.removeModel(model) }
        case "cancel-download":
            if let model = body["model"] as? String { dictation.cancelDownload(model) }
        case "set-enabled":
            if let enabled = body["enabled"] as? Bool {
                dictation.setEnabled(enabled)
            } else if let enabled = body["enabled"] as? String, ["true", "false"].contains(enabled) {
                dictation.setEnabled(enabled == "true")
            }
        case "start", "test-microphone", "stop", "cancel":
            guard let id = body["id"] as? String, UUID(uuidString: id) != nil else { return }
            switch body["action"] as? String {
            case "start", "test-microphone":
                guard source.window?.isKeyWindow == true else {
                    source.callAsyncJavaScript("window.messengerDictationEvent?.({id, event:'failed'})",
                                               arguments: ["id": id], in: nil, in: .page, completionHandler: nil)
                    return
                }
                if dictationView !== source, let previous = dictationView { cancelDictation(in: previous) }
                dictationView = source
                let requestedLanguage = body["language"] as? String ?? "auto"
                let language = ["ru", "en"].contains(requestedLanguage) ? requestedLanguage : "auto"
                if body["action"] as? String == "test-microphone" {
                    dictation.testMicrophone(id, language: language)
                } else {
                    let silence = body["silence"] as? Int ?? 0
                    dictation.start(id, language: language, silence: [5, 15, 30].contains(silence) ? silence : 0)
                }
            case "stop": dictation.stop(id)
            default: dictation.cancel(id)
            }
        default: break
        }
    }
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame,
              let source = message.webView,
              let page = message.frameInfo.request.url, let origin = origin,
              page.scheme == origin.scheme, page.host == origin.host, page.port == origin.port,
              page.user == nil, page.password == nil else { return }
        let primary = source === web && page.path == "/" && page.query == nil
        if !primary {
            guard let task = taskWindows.values.first(where: { $0.web === source }),
                  page.path == task.url.path, page.query == task.url.query else { return }
            if message.name == "taskWindow", let body = message.body as? [String: String],
               body["action"] == "title", let title = body["title"] { task.window.title = title }
        }
        if message.name == "reportFileWindow", let body = message.body as? [String: Any] { openReportWindow(body, in: source) }
        if message.name == "reportFileSave", let body = message.body as? [String: String] { saveReportFile(body, in: source) }
        if message.name == "composerDictation", let body = message.body as? [String: Any] { handleDictation(body, in: source) }
        if message.name == "conversationAudio", let body = message.body as? [String: Any] { conversationAudio.handle(body) }
        guard primary else { return }
        if message.name == "taskWindow", let body = message.body as? [String: Any] { handleTaskWindow(body) }
        if message.name == "updates", message.body as? String == "check" { updates.check() }
        if message.name == "updates", message.body as? String == "install" { updates.install() }
        if message.name == "folder", message.body as? String == "pick" { pickProjectFolder() }
        // Quits only the app; the background client and its reservations stay.
        if message.name == "app", message.body as? String == "quit" { NSApp.terminate(nil) }
        if message.name == "appearance", let theme = message.body as? String, ["system", "light", "dark"].contains(theme) {
            UserDefaults.standard.set(theme, forKey: "appearance"); applyTheme(theme)
            // A reconnect creates a new document in the same WebView.
            refreshPageScripts(userContentController)
            for task in taskWindows.values {
                task.web.callAsyncJavaScript("window.messengerPaneAppearance?.(theme)",
                                             arguments: ["theme": theme], in: nil, in: .page, completionHandler: nil)
            }
        }
        if message.name == "windowPreference", let body = message.body as? [String: String],
           let key = body["key"], Self.windowPreferenceKeys.contains(key),
           let value = body["value"], value.utf8.count <= 262144 {
            var preferences = UserDefaults.standard.dictionary(forKey: preferencesKey) as? [String: String] ?? [:]
            preferences[key] = value
            UserDefaults.standard.set(preferences, forKey: preferencesKey)
            refreshPageScripts(userContentController)
        }
        if message.name == "chatFont", let font = message.body as? String, Self.chatFonts.contains(font) {
            UserDefaults.standard.set(font, forKey: "chatFont")
            refreshPageScripts(userContentController)
            for task in taskWindows.values {
                task.web.callAsyncJavaScript("window.messengerPaneAppearance?.(undefined, font)",
                                             arguments: ["font": font], in: nil, in: .page, completionHandler: nil)
            }
        }
        // The empty parts of the page's top that move the window (T-082).
        if message.name == "titlebar", let body = message.body as? [String: Any], let view = web as? TitlebarWebView {
            view.dragZones = rects(body["zones"])
            view.dragHoles = rects(body["holes"])
            view.fileDropZones = rects(body["fileDrop"])
            view.fileDropDraft = body["fileDropDraft"] as? Int
        }
    }

    private func windowFailed(_ source: WKWebView, _ text: String) {
        if source === web { message(text) }
        else if let task = taskWindows.first(where: { $0.value.web === source }) {
            task.value.window.close()
            taskWindowClosed(task.key, failed: true)
        }
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { windowFailed(webView, "Не удалось открыть окно: \(error.localizedDescription)") }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { windowFailed(webView, "Ошибка окна: \(error.localizedDescription)") }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        cancelDictation(in: webView)
        windowFailed(webView, "Окно было остановлено системой. Повторите подключение; сохранённые исходящие останутся в клиенте.")
    }
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? { nil }
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool { showWindow(); return true }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }
    func applicationWillTerminate(_ notification: Notification) {
        notificationPoll?.invalidate()
        stopUI()
        if lockFD >= 0 { Darwin.close(lockFD) }
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.setActivationPolicy(.regular)
app.delegate = delegate
app.run()
