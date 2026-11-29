import AppKit
import AVFoundation
import CryptoKit
import UserNotifications

// The bridge and audio objects run on the main thread. URLSession also delivers
// its callbacks to the main queue.
final class ConversationAudio: NSObject, AVSpeechSynthesizerDelegate, AVAudioPlayerDelegate, UNUserNotificationCenterDelegate, URLSessionDownloadDelegate, @unchecked Sendable {
    private struct Voice {
        let id: String
        let name: String
        let language: String
        let bytes: Int64
        let checksum: String

        var url: URL {
            URL(string: "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/\(id).tar.bz2")!
        }
    }

    private let voices = [
        Voice(id: "vits-piper-ru_RU-denis-medium-int8", name: "Denis", language: "ru", bytes: 21058905,
              checksum: "d710e29eb7854c42461d16d65d3cef753cc559639ca75806edc75ba71f23af66"),
        Voice(id: "vits-piper-ru_RU-dmitri-medium-int8", name: "Dmitri", language: "ru", bytes: 21129441,
              checksum: "7636793307f634ce54c6e65528a91a61683114f1a6635a08caf64ba6c54e6a63"),
        Voice(id: "vits-piper-en_US-ljspeech-medium-int8", name: "LJ Speech", language: "en", bytes: 21090429,
              checksum: "24dc3bd77dd48c291e52c297878d3437c9492f245d823d7f6a06c4bbb67f4b6b")
    ]
    private let files = FileManager.default
    private let synth = AVSpeechSynthesizer()
    private var player: AVAudioPlayer?
    private var utterance: AVSpeechUtterance?
    private var process: Process?
    private var playing = ""
    private var paused = false
    private var pending: [(String, String)] = []
    private var download: URLSessionDownloadTask?
    private var downloading: Voice?
    private var runtimeTransfer: Int64 = 0
    private var downloadingRuntime = false
    private var transferred: Int64 = 0
    private var downloadError = false
    private var playbackError = false
    private lazy var session = URLSession(configuration: .ephemeral, delegate: self, delegateQueue: .main)
    private var root: URL {
        files.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent(Bundle.main.bundleIdentifier ?? "Kotel").appendingPathComponent("SpeechVoices")
    }
    private static let engineName = "sherpa-onnx-offline-tts"
    private static let runtimeVersion = "1.13.0"
    #if arch(arm64)
    private static let runtimeArch = "arm64"
    private static let runtimeBytes: Int64 = 211354962
    private static let runtimeChecksum = "ca44fc35df96d4f5bf527a62dc48d6282ba059441d68a1d0f6c7705611012bf5"
    #else
    private static let runtimeArch = "x64"
    private static let runtimeBytes: Int64 = 233404619
    private static let runtimeChecksum = "1da91ee96d0cbe38f1dbc85f4dfd336cf41eaf1918f57c139a3f818674906e20"
    #endif
    private static var runtimeArchiveName: String {
        "sherpa-onnx-v\(runtimeVersion)-osx-\(runtimeArch)-static"
    }
    private var runtime: URL { root.appendingPathComponent("\(Self.engineName)-\(Self.runtimeVersion)") }
    private var engine: URL? {
        if let bundled = Bundle.main.url(forAuxiliaryExecutable: Self.engineName) { return bundled }
        return files.isExecutableFile(atPath: runtime.path) ? runtime : nil
    }
    private let defaults = UserDefaults.standard
    private var selected: String { defaults.string(forKey: "conversationSpeechVoice") ?? "system" }
    var onState: (([String: Any]) -> Void)?
    var onOpen: ((String, String) -> Void)?
    var onNotificationResult: ((String) -> Void)?
    var inBackground: (() -> Bool)?

    override init() {
        super.init()
        synth.delegate = self
    }

    func connectNotifications() {
        UNUserNotificationCenter.current().delegate = self
    }

    private func directory(_ voice: Voice) -> URL { root.appendingPathComponent(voice.id) }

    private func model(in folder: URL) -> URL? {
        (try? files.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil))?
            .first { $0.pathExtension == "onnx" }
    }

    private func installed(_ voice: Voice) -> Bool { engine != nil && model(in: directory(voice)) != nil }

    private var russianSystemVoices: [AVSpeechSynthesisVoice] {
        AVSpeechSynthesisVoice.speechVoices().filter { $0.language.hasPrefix("ru-") }
            .sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
    }

    private func state() {
        onState?([
            "selected": selected, "playing": playing, "paused": paused, "download_error": downloadError, "playback_error": playbackError,
            "system_voices": russianSystemVoices.map {
                ["id": $0.identifier, "name": $0.name, "quality": $0.quality.rawValue]
            },
            "voices": voices.map { voice in
                let current = downloading?.id == voice.id
                let runtimeSize = current ? runtimeTransfer : engine == nil ? Self.runtimeBytes : 0
                let modelSize = model(in: directory(voice)) == nil ? voice.bytes : 0
                return ["id": voice.id, "name": voice.name, "language": voice.language, "size": modelSize + runtimeSize,
                        "installed": installed(voice), "downloading": current,
                        "transferred": current ? transferred : 0] as [String: Any]
            }
        ])
    }

    func handle(_ body: [String: Any]) {
        let id = body["id"] as? String ?? ""
        let voice = voices.first { $0.id == id }
        switch body["action"] as? String {
        case "state": state()
        case "download":
            guard let voice, downloading == nil, !installed(voice) else { return }
            downloading = voice
            transferred = 0
            downloadError = false
            downloadingRuntime = engine == nil
            runtimeTransfer = downloadingRuntime ? Self.runtimeBytes : 0
            let url = downloadingRuntime
                ? URL(string: "https://github.com/k2-fsa/sherpa-onnx/releases/download/v\(Self.runtimeVersion)/\(Self.runtimeArchiveName).tar.bz2")!
                : voice.url
            startDownload(url)
            state()
        case "cancel":
            guard downloading?.id == id else { return }
            download?.cancel()
            finishDownload(failed: false)
        case "remove":
            guard let voice, installed(voice), downloading?.id != id else { return }
            if selected == id { stop(); defaults.removeObject(forKey: "conversationSpeechVoice") }
            do { try files.removeItem(at: directory(voice)); downloadError = false }
            catch { downloadError = true }
            state()
        case "select":
            guard id == "system" || voice.map(installed) == true ||
                russianSystemVoices.contains(where: { $0.identifier == id }) else { return }
            stop()
            defaults.set(id, forKey: "conversationSpeechVoice")
            state()
        case "stop": stop(); state()
        case "pause":
            guard !id.isEmpty, id == playing, !paused else { return }
            paused = true
            player?.pause()
            if utterance != nil { synth.pauseSpeaking(at: .immediate) }
            state()
        case "resume":
            guard !id.isEmpty, id == playing, paused else { return }
            paused = false
            if let player, !player.play() { finished(error: true); return }
            if utterance != nil { synth.continueSpeaking() }
            state()
        case "speak":
            guard let text = body["text"] as? String, !id.isEmpty, id.utf8.count <= 512 else { return }
            let clean = String(text.prefix(20_000)).replacingOccurrences(of: "\0", with: "")
                .trimmingCharacters(in: .whitespacesAndNewlines)
            guard !clean.isEmpty else { return }
            if body["automatic"] as? Bool == true, !playing.isEmpty {
                if pending.count < 8 { pending.append((id, clean)) }
                return
            }
            stop()
            speak(id, clean)
        case "notify": notify(body)
        case "notification-test": sendNotification(
            id: "kotel-notification-test", title: "Kotel",
            caption: body["caption"] as? String ?? "", userInfo: [:], test: true
        )
        default: break
        }
    }

    private func stop() {
        pending.removeAll()
        playing = ""
        paused = false
        utterance = nil
        synth.stopSpeaking(at: .immediate)
        if let process, process.isRunning { process.terminate() }
        process = nil
        player?.stop()
        player = nil
        playbackError = false
    }

    private func speak(_ id: String, _ text: String) {
        playing = id
        playbackError = false
        if let voice = voices.first(where: { $0.id == selected }), let engine,
           let model = model(in: directory(voice)) {
            speakDownloaded(engine, model: model, text: text)
        } else {
            let message = AVSpeechUtterance(string: text)
            message.voice = russianSystemVoices.first { $0.identifier == selected }
            utterance = message
            synth.speak(message)
        }
        state()
    }

    private func speakDownloaded(_ engine: URL, model: URL, text: String) {
        let folder = model.deletingLastPathComponent()
        let wav = files.temporaryDirectory.appendingPathComponent("kotel-speech-\(UUID()).wav")
        let child = Process()
        child.executableURL = engine
        child.arguments = [
            "--vits-model=\(model.path)", "--vits-tokens=\(folder.appendingPathComponent("tokens.txt").path)",
            "--vits-data-dir=\(folder.appendingPathComponent("espeak-ng-data").path)", "--output-filename=\(wav.path)",
            " " + text
        ]
        child.standardOutput = FileHandle.nullDevice
        child.standardError = FileHandle.nullDevice
        child.terminationHandler = { [weak self] finished in
            DispatchQueue.main.async {
                defer { try? FileManager.default.removeItem(at: wav) }
                guard let self, self.process === finished else { return }
                self.process = nil
                guard finished.terminationStatus == 0, let data = try? Data(contentsOf: wav),
                      let audio = try? AVAudioPlayer(data: data) else { self.finished(error: true); return }
                self.player = audio
                audio.delegate = self
                if !self.paused && !audio.play() { self.finished(error: true) }
            }
        }
        do { try child.run(); process = child }
        catch { finished(error: true) }
    }

    private func finished(error: Bool = false) {
        playing = ""
        paused = false
        player = nil
        utterance = nil
        playbackError = error
        if !pending.isEmpty {
            let (id, text) = pending.removeFirst()
            speak(id, text)
        } else { state() }
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish message: AVSpeechUtterance) {
        DispatchQueue.main.async { [weak self] in
            if self?.utterance === message { self?.finished() }
        }
    }

    func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        DispatchQueue.main.async { [weak self] in
            if self?.player === player { self?.finished(error: !flag) }
        }
    }

    private func finishDownload(failed: Bool) {
        download = nil
        downloading = nil
        downloadError = failed
        state()
    }

    private func startDownload(_ url: URL) {
        let task = session.downloadTask(with: url)
        download = task
        task.resume()
    }

    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didWriteData bytesWritten: Int64, totalBytesWritten: Int64, totalBytesExpectedToWrite: Int64) {
        guard download === downloadTask else { return }
        transferred = (downloadingRuntime ? 0 : runtimeTransfer) + totalBytesWritten
        state()
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        if download === task, error != nil { finishDownload(failed: true) }
    }

    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
        guard download === downloadTask, let voice = downloading else { return }
        if downloadingRuntime {
            installRuntime(from: location, task: downloadTask, voice: voice)
            return
        }
        let stage = root.appendingPathComponent(UUID().uuidString)
        defer { try? files.removeItem(at: stage) }
        do {
            guard let response = downloadTask.response as? HTTPURLResponse, response.statusCode == 200,
                  (try location.resourceValues(forKeys: [.fileSizeKey]).fileSize).map(Int64.init) == voice.bytes else {
                finishDownload(failed: true); return
            }
            let data = try Data(contentsOf: location, options: [.mappedIfSafe])
            let hash = SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
            guard hash == voice.checksum else { finishDownload(failed: true); return }
            try files.createDirectory(at: stage, withIntermediateDirectories: true)
            let unpack = Process()
            unpack.executableURL = URL(fileURLWithPath: "/usr/bin/tar")
            unpack.arguments = ["-xf", location.path, "-C", stage.path]
            unpack.standardError = FileHandle.nullDevice
            try unpack.run()
            unpack.waitUntilExit()
            let source = stage.appendingPathComponent(voice.id)
            guard unpack.terminationStatus == 0, model(in: source) != nil else { finishDownload(failed: true); return }
            try files.moveItem(at: source, to: directory(voice))
            finishDownload(failed: false)
        } catch { finishDownload(failed: true) }
    }

    private func installRuntime(from location: URL, task: URLSessionDownloadTask, voice: Voice) {
        let stage = root.appendingPathComponent(UUID().uuidString)
        let archive = stage.appendingPathComponent("runtime.tar.bz2")
        do {
            guard let response = task.response as? HTTPURLResponse, response.statusCode == 200,
                  (try location.resourceValues(forKeys: [.fileSizeKey]).fileSize).map(Int64.init) == Self.runtimeBytes else {
                finishDownload(failed: true)
                return
            }
            try files.createDirectory(at: stage, withIntermediateDirectories: true)
            try files.moveItem(at: location, to: archive)
        } catch {
            try? files.removeItem(at: stage)
            finishDownload(failed: true)
            return
        }
        DispatchQueue.global(qos: .utility).async {
            let executable = stage.appendingPathComponent(Self.engineName)
            let verified = Self.unpackRuntime(archive, in: stage)
            DispatchQueue.main.async { [weak self] in
                defer { try? FileManager.default.removeItem(at: stage) }
                guard let self, self.download === task else { return }
                guard verified, self.files.isExecutableFile(atPath: executable.path) else {
                    self.finishDownload(failed: true)
                    return
                }
                do {
                    try self.files.moveItem(at: executable, to: self.runtime)
                    if self.installed(voice) {
                        self.finishDownload(failed: false)
                    } else {
                        self.downloadingRuntime = false
                        self.startDownload(voice.url)
                    }
                } catch { self.finishDownload(failed: true) }
            }
        }
    }

    private static func unpackRuntime(_ archive: URL, in stage: URL) -> Bool {
        do {
            let data = try Data(contentsOf: archive, options: [.mappedIfSafe])
            let hash = SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
            guard hash == runtimeChecksum else { return false }
            let unpack = Process()
            unpack.executableURL = URL(fileURLWithPath: "/usr/bin/tar")
            unpack.arguments = ["-xf", archive.path, "-C", stage.path, "--strip-components", "2",
                                "\(runtimeArchiveName)/bin/\(engineName)"]
            unpack.standardError = FileHandle.nullDevice
            try unpack.run()
            unpack.waitUntilExit()
            return unpack.terminationStatus == 0
        } catch { return false }
    }

    private func notify(_ body: [String: Any]) {
        guard body["background"] as? Bool != true || inBackground?() == true,
              let task = body["task"] as? String, let project = body["project"] as? String,
              let id = body["id"] as? String, let title = body["title"] as? String,
              let caption = body["caption"] as? String else { return }
        sendNotification(id: id, title: title, caption: caption, userInfo: ["task": task, "project": project])
    }

    private func sendNotification(id: String, title: String, caption: String, userInfo: [String: String], test: Bool = false) {
        let center = UNUserNotificationCenter.current()
        center.requestAuthorization(options: [.alert, .sound]) { [weak self] allowed, error in
            guard error == nil, allowed else {
                self?.notificationResult(error == nil ? "denied" : "error")
                return
            }
            let content = UNMutableNotificationContent()
            content.title = String(title.prefix(160))
            content.body = String(caption.prefix(160))
            content.sound = .default
            content.userInfo = userInfo
            center.add(UNNotificationRequest(identifier: id, content: content, trigger: nil)) { [weak self] error in
                if error != nil { self?.notificationResult("error") }
                else if test {
                    center.getNotificationSettings { [weak self] settings in
                        self?.notificationResult(settings.alertSetting == .enabled ? "sent" : "alerts-off")
                    }
                }
            }
        }
    }

    private func notificationResult(_ result: String) {
        DispatchQueue.main.async { [weak self] in self?.onNotificationResult?(result) }
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .list, .sound])
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                withCompletionHandler completionHandler: @escaping () -> Void) {
        let info = response.notification.request.content.userInfo
        if let project = info["project"] as? String, let task = info["task"] as? String {
            DispatchQueue.main.async { [weak self] in self?.onOpen?(project, task) }
        }
        completionHandler()
    }
}
