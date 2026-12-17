import Foundation
import AVFoundation
import Capacitor

/**
 * 自研原生音频插件：锁屏/后台可靠出声的关键。
 *
 * 设计要点：
 * 1. AVAudioSession 使用 .playback 类目 → 不受静音开关影响，且允许后台播放；
 * 2. Info.plist 声明 UIBackgroundModes=audio，配合 keepAlive 低音轨让 App 在后台不被挂起；
 * 3. 铃声使用 AVAudioPlayer 循环播放，由 JS 状态机在 30 秒到点时调用 stopRing；
 * 4. 启动时把音效复制到 Library/Sounds，供 UNNotificationSound(named:) 使用（本地通知兜底）。
 */
@objc(NativeAudioPlugin)
public class NativeAudioPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NativeAudioPlugin"
    public let jsName = "NativeAudio"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "unlock", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setVolume", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "playBeeps", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopBeeps", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startRing", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopRing", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "speak", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setKeepAlive", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getStatus", returnType: CAPPluginReturnPromise)
    ]

    private var volume: Float = 0.8
    private var ringPlayer: AVAudioPlayer?
    private var keepAlivePlayer: AVAudioPlayer?
    private var beepPlayers: [AVAudioPlayer] = []
    private let synthesizer = AVSpeechSynthesizer()
    private let soundNames = ["beep", "bell-down", "bell-up", "keepalive"]

    override public func load() {
        configureSession()
        prepareNotificationSounds()
        preloadPlayers()
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleInterruption(_:)),
            name: AVAudioSession.interruptionNotification,
            object: nil
        )
    }

    // MARK: - 会话

    private func configureSession() {
        let session = AVAudioSession.sharedInstance()
        do {
            // .playback：静音开关下依然出声；.mixWithOthers 允许与其它 App 共存
            try session.setCategory(.playback, mode: .default, options: [.mixWithOthers])
            try session.setActive(true, options: [])
        } catch {
            CAPLog.print("⚠️ AVAudioSession 配置失败: \(error.localizedDescription)")
        }
    }

    @objc private func handleInterruption(_ notification: Notification) {
        guard
            let info = notification.userInfo,
            let typeValue = info[AVAudioSessionInterruptionTypeKey] as? UInt,
            let type = AVAudioSession.InterruptionType(rawValue: typeValue)
        else { return }

        if type == .ended {
            configureSession()
            if ringPlayer?.isPlaying == true || keepAlivePlayer?.isPlaying == true {
                keepAlivePlayer?.play()
            }
        }
    }

    // MARK: - 资源

    private func soundURL(_ name: String) -> URL? {
        // Capacitor 会把 dist 内容放进 App bundle 的 public 目录（folder reference）
        let candidates: [URL?] = [
            Bundle.main.url(forResource: name, withExtension: "wav"),
            Bundle.main.url(forResource: "sounds/\(name)", withExtension: "wav"),
            Bundle.main.url(forResource: "public/sounds/\(name)", withExtension: "wav")
        ]
        return candidates.compactMap { $0 }.first
    }

    /// iOS 本地通知只认 App bundle 或 Library/Sounds 下的音频，这里复制一份
    private func prepareNotificationSounds() {
        guard let library = FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask).first else { return }
        let directory = library.appendingPathComponent("Sounds", isDirectory: true)
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)

        for name in ["beep", "bell-down", "bell-up"] {
            guard let source = soundURL(name) else { continue }
            let target = directory.appendingPathComponent("\(name).wav")
            if FileManager.default.fileExists(atPath: target.path) { continue }
            try? FileManager.default.copyItem(at: source, to: target)
        }
    }

    private func preloadPlayers() {
        if let url = soundURL("keepalive"), let player = try? AVAudioPlayer(contentsOf: url) {
            player.numberOfLoops = -1
            player.volume = 0.02
            player.prepareToPlay()
            keepAlivePlayer = player
        }
    }

    // MARK: - 插件方法

    @objc func unlock(_ call: CAPPluginCall) {
        configureSession()
        preloadPlayers()
        let ready = AVAudioSession.sharedInstance().category == .playback
        call.resolve(["ready": ready])
    }

    @objc func setVolume(_ call: CAPPluginCall) {
        volume = Float(call.getDouble("volume") ?? 0.8)
        ringPlayer?.volume = volume
        call.resolve()
    }

    @objc func playBeeps(_ call: CAPPluginCall) {
        let times = max(1, call.getInt("times") ?? 6)
        stopBeepsInternal()

        guard let url = soundURL("beep") else {
            call.reject("beep.wav 未找到")
            return
        }
        for index in 0..<times {
            DispatchQueue.main.asyncAfter(deadline: .now() + Double(index) * 0.26) { [weak self] in
                guard let self, let player = try? AVAudioPlayer(contentsOf: url) else { return }
                player.volume = self.volume
                player.play()
                self.beepPlayers.append(player)
            }
        }
        call.resolve()
    }

    @objc func stopBeeps(_ call: CAPPluginCall) {
        stopBeepsInternal()
        call.resolve()
    }

    private func stopBeepsInternal() {
        for player in beepPlayers { player.stop() }
        beepPlayers.removeAll()
    }

    @objc func startRing(_ call: CAPPluginCall) {
        let kind = call.getString("kind") ?? "down"
        let name = kind == "down" ? "bell-down" : "bell-up"

        stopRingInternal()
        guard let url = soundURL(name), let player = try? AVAudioPlayer(contentsOf: url) else {
            call.reject("铃声文件未找到")
            return
        }
        player.numberOfLoops = -1
        player.volume = volume
        player.play()
        ringPlayer = player
        call.resolve()
    }

    @objc func stopRing(_ call: CAPPluginCall) {
        stopRingInternal()
        call.resolve()
    }

    private func stopRingInternal() {
        guard let player = ringPlayer else { return }
        // 快速淡出，避免爆音
        player.setVolume(0, fadeDuration: 0.12)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.14) {
            player.stop()
        }
        ringPlayer = nil
    }

    @objc func speak(_ call: CAPPluginCall) {
        guard let text = call.getString("text"), !text.isEmpty else {
            call.resolve()
            return
        }
        let utterance = AVSpeechUtterance(string: text)
        utterance.voice = AVSpeechSynthesisVoice(language: "zh-CN")
        utterance.volume = volume
        utterance.rate = AVSpeechUtteranceDefaultSpeechRate
        synthesizer.speak(utterance)
        call.resolve()
    }

    @objc func setKeepAlive(_ call: CAPPluginCall) {
        let enabled = call.getBool("enabled") ?? true
        if enabled {
            if keepAlivePlayer == nil { preloadPlayers() }
            keepAlivePlayer?.play()
        } else {
            keepAlivePlayer?.stop()
        }
        call.resolve()
    }

    @objc func getStatus(_ call: CAPPluginCall) {
        let session = AVAudioSession.sharedInstance()
        call.resolve([
            "ready": session.category == .playback,
            "sessionActive": session.isOtherAudioPlaying == false
        ])
    }
}
