import Foundation
import Observation

@Observable @MainActor
final class PhotoEditSession {
    private(set) var photo: MirrorPhoto
    private(set) var message: String?
    private(set) var preparing = false
    private(set) var refining = false
    private(set) var refinementCount = 0
    private(set) var autoFitOnRelease = true
    private(set) var history = EditHistory<MirrorPhoto>()
    private let detector: any MirrorDetecting
    private let directory: URL
    private let nextPhoto: MirrorPhoto?
    private let canPreload: @MainActor () -> Bool
    @ObservationIgnored private var preloadTask: Task<Void, Never>?
    @ObservationIgnored private var preloadingSuppressed = false
    @ObservationIgnored private var prepareTask: Task<Void, Never>?
    @ObservationIgnored private var refinementTask: Task<Void, Never>?
    @ObservationIgnored private var revision: UInt64 = 0
    @ObservationIgnored private var active = true
    @ObservationIgnored private var suspended = false
    @ObservationIgnored private var interactionStart: MirrorPhoto?

    init(
        photo: MirrorPhoto, detector: any MirrorDetecting, directory: URL, nextPhoto: MirrorPhoto? = nil,
        canPreload: @escaping @MainActor () -> Bool = { DetectionPreloading.isAllowed }
    ) {
        self.photo = photo
        self.detector = detector
        self.directory = directory
        self.nextPhoto = nextPhoto
        self.canPreload = canPreload
    }

    func start() {
        guard active else { return }
        suspended = false
        message = nil
        guard autoFitOnRelease else { return }
        prepareTask?.cancel()
        preparing = true
        let current = photo
        let preparationRevision = revision
        prepareTask = Task { [weak self, detector, directory] in
            do {
                _ = try await detector.prepare(current, at: directory.appendingPathComponent(current.filename))
                guard let self, self.active, !self.suspended, !Task.isCancelled else { return }
                self.preparing = false
                self.preloadNext()
            } catch {
                guard let self, self.active, !self.suspended, !Task.isCancelled else { return }
                self.preparing = false
                guard !(error is CancellationError) else { return }
                if self.revision == preparationRevision && !self.refining {
                    self.message = ProjectError.missingModel.localizedDescription
                }
            }
        }
    }

    func beginInteraction() {
        invalidate()
        if interactionStart == nil { interactionStart = photo }
        message = nil
    }

    func previewCircle(_ circle: MirrorCircle) {
        guard [circle.x, circle.y, circle.radius].allSatisfy(\.isFinite) else { return }
        photo.circle = Alignment.sourceClamped(circle)
    }

    func previewRotation(_ rotation: Double) { if rotation.isFinite { photo.rotation = rotation } }
    func previewCrop(_ crop: PhotoCrop) { photo.crop = crop.clamped }

    func finishCircle(_ circle: MirrorCircle) {
        let before = interactionStart ?? photo
        previewCircle(circle)
        photo.origin = autoFitOnRelease ? .guide : .manual
        history.record(before, photo)
        interactionStart = nil
        if autoFitOnRelease { refine() }
    }

    func setAutoFitOnRelease(_ enabled: Bool) {
        guard autoFitOnRelease != enabled else { return }
        autoFitOnRelease = enabled
        message = nil
        if enabled {
            refine(immediate: true)
        } else {
            invalidate()
            prepareTask?.cancel()
            preparing = false
        }
    }

    func finishAdjustment() {
        if let before = interactionStart { history.record(before, photo) }
        interactionStart = nil
        preloadNext()
    }

    func setCrop(_ crop: PhotoCrop) {
        beginInteraction()
        previewCrop(crop)
        finishAdjustment()
    }
    func toggleFlip() {
        let before = photo
        beginInteraction()
        photo.flipped.toggle()
        // Negating rotation makes this a horizontal reflection in the visible frame
        photo.rotation = -photo.rotation
        photo.crop = PhotoGeometry.reorientedCrop(from: before, to: photo)
        finishAdjustment()
    }

    func rotateLeft() {
        let before = photo
        beginInteraction()
        photo.rotation -= 90
        photo.crop = PhotoGeometry.reorientedCrop(from: before, to: photo)
        finishAdjustment()
    }
    func setRotation(_ rotation: Double) {
        beginInteraction()
        previewRotation(rotation)
        finishAdjustment()
    }
    func setIncluded(_ included: Bool) {
        beginInteraction()
        photo.included = included
        finishAdjustment()
    }

    func resetCrop() {
        beginInteraction()
        photo.crop = .full
        photo.rotation = 0
        photo.flipped = false
        finishAdjustment()
    }

    func refine(immediate: Bool = false) {
        guard active, !suspended, autoFitOnRelease else { return }
        invalidate()
        refining = true
        message = nil
        let request = revision
        let input = photo
        refinementTask = Task { [weak self, detector, directory] in
            do {
                if !immediate { try await Task.sleep(for: .milliseconds(320)) }
                guard let self, self.active, !self.suspended, !Task.isCancelled, self.revision == request else {
                    return
                }
                let result = try await detector.detect(
                    input, at: directory.appendingPathComponent(input.filename), box: nil)
                guard self.active, !self.suspended, !Task.isCancelled, self.revision == request else { return }
                let before = self.photo
                self.photo.circle = result.circle
                self.photo.origin = .sam
                self.photo.timing = result.timing
                self.refinementCount += 1
                self.history.record(before, self.photo)
                self.refining = false
                self.preparing = false
                self.message = nil
                self.preloadNext()
            } catch is CancellationError {
                guard let self, self.active, !self.suspended, self.revision == request else { return }
                self.refining = false
            } catch {
                guard let self, self.active, !self.suspended, !Task.isCancelled, self.revision == request else {
                    return
                }
                self.refining = false
                self.preparing = false
                self.message =
                    switch error {
                    case ProjectError.noCircle: ProjectError.noCircle.localizedDescription
                    default: ProjectError.missingModel.localizedDescription
                    }
                self.preloadNext()
            }
        }
    }

    func undo() {
        invalidate()
        interactionStart = nil
        photo = history.undo(photo)
        message = nil
    }
    func redo() {
        invalidate()
        interactionStart = nil
        photo = history.redo(photo)
        message = nil
    }

    func accepted() -> MirrorPhoto {
        stop()
        var result = photo
        if result.origin == .guide { result.origin = .manual }
        return result
    }

    func stop() {
        active = false
        invalidate()
        prepareTask?.cancel()
        preparing = false
    }

    func suspend() {
        suspended = true
        invalidate()
        prepareTask?.cancel()
        preparing = false
    }

    func relieveMemory() {
        preloadingSuppressed = true
        let wasRefining = refining
        invalidate()
        prepareTask?.cancel()
        preparing = false
        if wasRefining { message = "Automatic fitting stopped. You can continue with your outline." }
    }

    func cancelPreloadingIfNeeded() {
        if !canPreload() { preloadTask?.cancel() }
    }

    private func preloadNext() {
        preloadTask?.cancel()
        guard active, !suspended, autoFitOnRelease, !refining, interactionStart == nil, !preloadingSuppressed,
            let nextPhoto, canPreload()
        else { return }
        preloadTask = Task(priority: .utility) { [weak self, detector, directory] in
            do {
                try await Task.sleep(for: .seconds(1))
                guard let self, self.active, !self.suspended, !self.refining, self.interactionStart == nil,
                    !self.preloadingSuppressed, self.canPreload()
                else { return }
                _ = try await detector.prepare(nextPhoto, at: directory.appendingPathComponent(nextPhoto.filename))
            } catch {}
        }
    }

    private func invalidate() {
        preloadTask?.cancel()
        preloadTask = nil
        revision &+= 1
        refinementTask?.cancel()
        refinementTask = nil
        refining = false
    }

}
