import AVFoundation
import Foundation
import Observation

/// Single-active-stream audio player that fetches protected MP3s via CurveAPIClient's cookie-backed URLSession.
/// Supports sequential playlist playback, normal (1.0x) and slow (0.75x) rates, and guaranteed completion callbacks.
@Observable
@MainActor
final class AudioPlayerService: NSObject, AVAudioPlayerDelegate {
    private(set) var activeKey: String?
    private(set) var playingMode: String? // "normal" | "slow" | nil
    private(set) var isPlaying: Bool = false
    private(set) var isLoading: Bool = false
    private(set) var errorMessage: String?

    private var player: AVAudioPlayer?
    private var fetchTask: Task<Void, Never>?
    private var queue: [String] = []
    private var currentIndex: Int = 0
    private var currentRate: Float = 1.0
    private var onSequenceComplete: (() -> Void)?
    private var playbackGeneration: Int = 0
    private weak var apiClient: CurveAPIClient?

    init(apiClient: CurveAPIClient) {
        self.apiClient = apiClient
        super.init()
        configureAudioSession()
    }

    private func configureAudioSession() {
        #if os(iOS)
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playback, mode: .spokenAudio, options: [.duckOthers])
            try session.setActive(true)
        } catch {
            // Non-fatal in simulator or background
        }
        #endif
    }

    func play(url: String, rate: Float = 1.0, key: String? = nil, onComplete: (() -> Void)? = nil) {
        playSequence(urls: [url], rate: rate, key: key ?? url, onComplete: onComplete)
    }

    func playSequence(
        urls: [String],
        rate: Float = 1.0,
        key: String? = nil,
        toggle: Bool = false,
        onComplete: (() -> Void)? = nil
    ) {
        guard !urls.isEmpty else { return }
        let resolvedKey = key ?? urls.joined(separator: "|")
        let mode = rate < 1.0 ? "slow" : "normal"
        if toggle && activeKey == resolvedKey && (isPlaying || isLoading) && playingMode == mode {
            stop()
            return
        }
        stop()

        playbackGeneration += 1
        let gen = playbackGeneration
        queue = urls
        currentIndex = 0
        currentRate = rate
        activeKey = resolvedKey
        playingMode = mode
        onSequenceComplete = onComplete
        errorMessage = nil
        isLoading = true

        playItem(at: 0, generation: gen)
    }

    func stop() {
        playbackGeneration += 1
        fetchTask?.cancel()
        fetchTask = nil
        player?.stop()
        player = nil
        queue = []
        currentIndex = 0
        onSequenceComplete = nil
        activeKey = nil
        playingMode = nil
        isPlaying = false
        isLoading = false
        errorMessage = nil
    }

    private func playItem(at index: Int, generation: Int) {
        guard generation == playbackGeneration, index < queue.count, let api = apiClient else { return }
        let path = queue[index]
        isLoading = true
        errorMessage = nil

        fetchTask = Task { [weak self] in
            do {
                let data = try await api.fetchAudioData(from: path)
                guard let self, !Task.isCancelled, generation == self.playbackGeneration else { return }
                self.configureAudioSession()
                let avPlayer = try AVAudioPlayer(data: data)
                avPlayer.delegate = self
                avPlayer.enableRate = true
                avPlayer.rate = self.currentRate
                avPlayer.prepareToPlay()
                self.player = avPlayer
                self.isLoading = false
                if avPlayer.play() {
                    self.isPlaying = true
                } else {
                    self.isPlaying = false
                    self.playingMode = nil
                    self.errorMessage = "请点播放来听录音。"
                }
            } catch is CancellationError {
                return
            } catch {
                guard let self, generation == self.playbackGeneration else { return }
                self.isLoading = false
                self.isPlaying = false
                self.activeKey = nil
                self.playingMode = nil
                self.errorMessage = "这段音频暂时无法播放，请重试。"
            }
        }
    }

    nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        Task { @MainActor [weak self] in
            guard let self, self.player === player else { return }
            if flag && self.currentIndex + 1 < self.queue.count {
                self.currentIndex += 1
                self.playItem(at: self.currentIndex, generation: self.playbackGeneration)
            } else {
                let completion = self.onSequenceComplete
                self.isPlaying = false
                self.isLoading = false
                self.activeKey = nil
                self.playingMode = nil
                self.player = nil
                self.onSequenceComplete = nil
                if flag {
                    completion?()
                }
            }
        }
    }

    nonisolated func audioPlayerDecodeErrorDidOccur(_ player: AVAudioPlayer, error: Error?) {
        Task { @MainActor [weak self] in
            guard let self, self.player === player else { return }
            self.isPlaying = false
            self.isLoading = false
            self.activeKey = nil
            self.playingMode = nil
            self.errorMessage = "音频解码失败，请重试。"
        }
    }
}
