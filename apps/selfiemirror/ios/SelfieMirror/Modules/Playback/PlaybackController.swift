import Foundation
import Observation

@Observable @MainActor
final class PlaybackController {
    private(set) var time: Double = 0
    private(set) var isPlaying = false
    private(set) var isScrubbing = false
    private(set) var selectedID: UUID?
    private(set) var holdDuration: Double = 0.6
    private(set) var duration: Double = 0
    @ObservationIgnored private(set) var revision: UInt64 = 0
    @ObservationIgnored var onSelectionChanged: (@MainActor () -> Void)?
    @ObservationIgnored var onStateChanged: (@MainActor () -> Void)?
    @ObservationIgnored private var ids: [UUID] = []
    @ObservationIgnored private var anchor: ContinuousClock.Instant?
    @ObservationIgnored private var origin: Double = 0
    @ObservationIgnored private var task: Task<Void, Never>?
    @ObservationIgnored private let now: @MainActor () -> ContinuousClock.Instant

    init(now: @escaping @MainActor () -> ContinuousClock.Instant = { .now }) { self.now = now }

    func configure(photos: [MirrorPhoto], secondsPerPhoto: Double) {
        pause()
        let oldIndex = ids.firstIndex(of: selectedID ?? UUID()) ?? 0
        let fraction = min(1, max(0, time / holdDuration - Double(oldIndex)))
        ids = photos.filter(\.included).map(\.id)
        holdDuration = ProjectDocument.holdDuration(for: secondsPerPhoto)
        duration = Double(ids.count) * holdDuration
        isScrubbing = false
        invalidateInteraction()
        if let id = selectedID, let index = ids.firstIndex(of: id) {
            time = (Double(index) + fraction) * holdDuration
        } else {
            let index = min(oldIndex, max(0, ids.count - 1))
            selectedID = ids.isEmpty ? nil : ids[index]
            time = Double(index) * holdDuration
        }
        origin = time
    }

    func select(_ id: UUID) {
        guard let index = ids.firstIndex(of: id) else { return }
        pause()
        isScrubbing = false
        invalidateInteraction()
        time = Double(index) * holdDuration
        origin = time
        setSelected(id)
    }

    func playPause() {
        if isPlaying {
            pause()
            return
        }
        guard !ids.isEmpty else { return }
        invalidateInteraction()
        isScrubbing = false
        if time >= duration {
            time = 0
            reconcileSelection()
        }
        origin = time
        anchor = now()
        isPlaying = true
        task = Task { [weak self] in
            while !Task.isCancelled {
                do { try await Task.sleep(for: .milliseconds(16)) } catch { return }
                guard let self, self.isPlaying else { return }
                self.tick()
            }
        }
        onStateChanged?()
    }

    func pause() {
        if isPlaying { tick() }
        anchor = nil
        origin = time
        isPlaying = false
        task?.cancel()
        task = nil
        onStateChanged?()
    }

    func scrub(to time: Double) {
        guard time.isFinite else { return }
        if !isScrubbing {
            isScrubbing = true
            pause()
        }
        invalidateInteraction()
        self.time = min(duration, max(0, time))
        origin = self.time
        reconcileSelection()
    }

    func finishScrubbing() {
        guard isScrubbing else { return }
        isScrubbing = false
        onStateChanged?()
    }
    func suspend() {
        pause()
        isScrubbing = false
        invalidateInteraction()
    }
    func invalidateInteraction() { revision &+= 1 }

    func tick() {
        guard let anchor, isPlaying, duration > 0 else { return }
        let elapsed = anchor.duration(to: now()).components
        let seconds = Double(elapsed.seconds) + Double(elapsed.attoseconds) / 1e18
        time = (origin + seconds).truncatingRemainder(dividingBy: duration)
        reconcileSelection()
    }

    private func reconcileSelection() {
        let index = min(ids.count - 1, max(0, Int((time / holdDuration + 1e-9).rounded(.down))))
        setSelected(ids.indices.contains(index) ? ids[index] : nil)
    }

    private func setSelected(_ id: UUID?) {
        guard selectedID != id else { return }
        selectedID = id
        onSelectionChanged?()
    }
}
