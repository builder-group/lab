import Foundation
import Observation

@Observable @MainActor
final class ProjectSession {
    private(set) var document: ProjectDocument
    private(set) var importing = false
    private(set) var progress: String?
    var error: String?
    private(set) var errorTitle = "Couldn’t Save Changes"
    let repository: PhotoRepository
    let detector: any MirrorDetecting
    let directory: URL
    let playback: PlaybackController
    private let storage: ProjectStorage
    private let preferences: PhotoEditPreferences
    private let canPreload: @MainActor () -> Bool
    @ObservationIgnored private var saveTask: Task<Void, Never>?
    @ObservationIgnored private var importTask: Task<Void, Never>?
    @ObservationIgnored private var displayTask: Task<Void, Never>?
    @ObservationIgnored private var detectionTask: Task<Void, Never>?
    @ObservationIgnored private var suspended = false
    @ObservationIgnored private var editing = false
    @ObservationIgnored private var memoryConstrained = false
    @ObservationIgnored private var removedPhotos: [UUID: MirrorPhoto] = [:]

    init(
        document: ProjectDocument, storage: ProjectStorage, repository: PhotoRepository? = nil,
        detector: (any MirrorDetecting)? = nil, playback: PlaybackController? = nil,
        preferences: PhotoEditPreferences? = nil,
        canPreload: @escaping @MainActor () -> Bool = { DetectionPreloading.isAllowed }
    ) {
        self.document = document
        self.storage = storage
        self.preferences = preferences ?? PhotoEditPreferences()
        self.canPreload = canPreload
        let directory = storage.directory(for: document.id).appendingPathComponent("photos", isDirectory: true)
        self.directory = directory
        self.repository = repository ?? PhotoRepository(directory: directory)
        self.detector = detector ?? SAMDetector()
        self.playback = playback ?? PlaybackController()
        self.playback.configure(photos: document.photos, secondsPerPhoto: document.secondsPerPhoto)
        self.playback.onSelectionChanged = { [weak self] in self?.warmSelection() }
        self.playback.onStateChanged = { [weak self] in self?.warmSelection() }
    }

    var selectedID: UUID? { playback.selectedID }
    var pending: [MirrorPhoto] { document.pendingPhotos }
    var pendingIndex: Int { document.pendingIndex }
    var selected: MirrorPhoto? { document.includedPhotos.first { $0.id == selectedID } }
    var selectedIndex: Int { document.includedPhotos.firstIndex { $0.id == selectedID } ?? 0 }
    var pendingPhoto: MirrorPhoto? { pending.indices.contains(pendingIndex) ? pending[pendingIndex] : nil }
    var pendingNext: MirrorPhoto? { pending.indices.contains(pendingIndex + 1) ? pending[pendingIndex + 1] : nil }
    var interactionRevision: UInt64 { playback.revision }

    func startImport(
        count: Int, load: @escaping @MainActor (Int) async throws -> (Data, String),
        onFinish: @escaping @MainActor () -> Void = {}
    ) {
        guard importTask == nil else { return }
        importTask = Task {
            await importBatch(count: count, load: load)
            importTask = nil
            onFinish()
        }
    }

    func cancelImport() { importTask?.cancel() }

    func cancelImportAndWait() async {
        let task = importTask
        task?.cancel()
        await task?.value
    }

    func importBatch(_ data: [(Data, String)]) async {
        await importBatch(count: data.count) { data[$0] }
    }

    func importBatch(count: Int, load: @escaping @MainActor (Int) async throws -> (Data, String)) async {
        guard !importing, pending.isEmpty, count > 0 else { return }
        guard count <= 30 - document.photos.count else {
            errorTitle = "Couldn’t Add Photos"
            error = ProjectError.tooManyPhotos.localizedDescription
            return
        }
        playback.pause()
        cancelWarmth()
        importing = true
        defer {
            importing = false
            progress = nil
            if pending.isEmpty { warmSelection() }
        }
        var batch: [MirrorPhoto] = []
        do {
            for index in 0..<count {
                try Task.checkCancellation()
                progress = "Adding photo \(index + 1) of \(count)…"
                let input = try await load(index)
                try Task.checkCancellation()
                batch.append(try await repository.importPhoto(data: input.0, name: input.1))
                if index == 0 { prepareDetection(batch[0], after: .zero) }
            }
            try Task.checkCancellation()
            document.pendingPhotos = batch
            document.pendingIndex = 0
            changed(immediate: true)
            await flush()
        } catch is CancellationError {
            cancelWarmth()
            await repository.removeImported(batch)
        } catch {
            cancelWarmth()
            await repository.removeImported(batch)
            errorTitle = "Couldn’t Add Photos"
            self.error = AppErrorMessage.message(
                for: error, fallback: "Try choosing the photos again.")
        }
    }

    func acceptPending(_ photo: MirrorPhoto) {
        guard let current = pendingPhoto, current.id == photo.id else { return }
        document.pendingPhotos[pendingIndex] = photo
        if pendingIndex + 1 < pending.count {
            document.pendingIndex += 1
            changed(immediate: true)
            return
        }
        commitPending()
    }

    func discardPending() {
        guard !pending.isEmpty else { return }
        for photo in pending { removedPhotos[photo.id] = photo }
        document.pendingPhotos = []
        document.pendingIndex = 0
        changed(immediate: true)
        warmSelection()
    }

    func removePending() {
        guard pending.indices.contains(pendingIndex) else { return }
        let removed = document.pendingPhotos.remove(at: pendingIndex)
        removedPhotos[removed.id] = removed
        if pending.isEmpty {
            document.pendingIndex = 0
            changed(immediate: true)
            warmSelection()
        } else if pendingIndex >= pending.count {
            commitPending()
        } else {
            changed(immediate: true)
        }
    }

    func applyPhoto(_ photo: MirrorPhoto) {
        guard let index = document.photos.firstIndex(where: { $0.id == photo.id }) else { return }
        document.photos[index] = photo
        reconcile()
        changed()
        editing = false
        warmSelection()
    }

    func removePhoto(_ id: UUID) {
        guard let removed = document.photos.first(where: { $0.id == id }) else { return }
        removedPhotos[id] = removed
        document.photos.removeAll { $0.id == id }
        reconcile()
        changed()
        warmSelection()
    }

    func setIncluded(_ id: UUID, _ included: Bool) {
        guard let index = document.photos.firstIndex(where: { $0.id == id }),
            document.photos[index].included != included
        else { return }
        document.photos[index].included = included
        reconcile()
        changed()
        warmSelection()
    }

    func move(_ id: UUID, to target: UUID) {
        guard let from = document.photos.firstIndex(where: { $0.id == id }),
            let to = document.photos.firstIndex(where: { $0.id == target }), from != to
        else { return }
        let photo = document.photos.remove(at: from)
        document.photos.insert(photo, at: to)
        reconcile()
        changed()
        warmSelection()
    }

    func previewTarget(_ circle: MirrorCircle) {
        guard [circle.x, circle.y, circle.radius].allSatisfy(\.isFinite) else { return }
        document.target = Alignment.targetClamped(circle, aspectRatio: document.format.aspectRatio)
    }

    func setTarget(_ circle: MirrorCircle) {
        guard [circle.x, circle.y, circle.radius].allSatisfy(\.isFinite) else { return }
        document.target = Alignment.targetClamped(circle, aspectRatio: document.format.aspectRatio)
        changed()
    }

    func setFormat(_ format: FrameFormat) {
        playback.pause()
        playback.invalidateInteraction()
        document.format = format
        document.target = Alignment.targetClamped(document.target, aspectRatio: format.aspectRatio)
        changed()
    }

    func center() {
        playback.pause()
        playback.invalidateInteraction()
        var target = document.target
        target.x = 0.5
        target.y = 0.5
        setTarget(target)
    }

    func fill() {
        playback.pause()
        playback.invalidateInteraction()
        setTarget(Alignment.filledTarget(photos: document.includedPhotos, format: document.format))
    }

    func setTiming(_ seconds: Double) {
        guard seconds.isFinite else { return }
        document.secondsPerPhoto = min(2, max(0.2, seconds))
        reconcile()
        changed()
        warmSelection()
    }

    func rename(_ title: String) {
        let title = title.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !title.isEmpty, title != document.title else { return }
        document.title = title
        changed()
    }

    func select(_ id: UUID) {
        playback.select(id)
        warmSelection()
    }

    @discardableResult func selectFromSwipe(_ id: UUID, startedAt revision: UInt64) -> UUID? {
        if interactionRevision == revision && !editing && !suspended { select(id) }
        return selectedID
    }

    func startInteraction() {
        editing = true
        playback.pause()
        playback.invalidateInteraction()
        cancelWarmth()
    }

    func endInteraction() {
        editing = false
        warmSelection()
    }

    func suspend() {
        suspended = true
        playback.suspend()
        cancelWarmth()
    }
    func resumeWarmth() {
        suspended = false
        memoryConstrained = false
        warmSelection()
    }

    func refreshPreloadingBudget() { warmSelection() }

    func relieveMemory() {
        memoryConstrained = true
        cancelWarmth()
        Task { [repository] in await repository.clearCaches() }
    }

    @discardableResult func flush() async -> Bool {
        saveTask?.cancel()
        saveTask = nil
        do {
            try await persist(document, removing: Array(removedPhotos.values))
            return true
        } catch {
            errorTitle = "Couldn’t Save Changes"
            self.error = AppErrorMessage.message(for: error, fallback: "Try again.")
            return false
        }
    }

    private func reconcile() { playback.configure(photos: document.photos, secondsPerPhoto: document.secondsPerPhoto) }

    private func commitPending() {
        let firstBatch = document.photos.isEmpty
        let first = pending.first(where: \.included)?.id
        document.photos.append(contentsOf: pending)
        document.pendingPhotos = []
        document.pendingIndex = 0
        if firstBatch {
            document.target = Alignment.filledTarget(photos: document.includedPhotos, format: document.format)
        }
        reconcile()
        if let first { playback.select(first) }
        changed(immediate: true)
        warmSelection()
    }

    private func changed(immediate: Bool = false) {
        document.modifiedAt = max(Date(), document.modifiedAt.addingTimeInterval(0.000001))
        saveTask?.cancel()
        let snapshot = document
        let removed = Array(removedPhotos.values)
        saveTask = Task { [weak self] in
            do {
                if !immediate { try await Task.sleep(for: .milliseconds(250)) }
                try Task.checkCancellation()
                try await self?.persist(snapshot, removing: removed)
            } catch is CancellationError {} catch {
                self?.errorTitle = "Couldn’t Save Changes"
                self?.error = AppErrorMessage.message(for: error, fallback: "Try again.")
            }
        }
    }

    private func persist(_ snapshot: ProjectDocument, removing candidates: [MirrorPhoto]) async throws {
        try await storage.write(snapshot)
        guard !candidates.isEmpty else { return }
        let saved = try await storage.read(snapshot.id)
        let referencedPhotos =
            saved.photos + saved.pendingPhotos + document.photos + document.pendingPhotos
        let referenced = Set(referencedPhotos.flatMap { [$0.filename, $0.originalFilename].compactMap { $0 } })
        let removable = candidates.filter { photo in
            !referenced.contains(photo.filename) && !(photo.originalFilename.map(referenced.contains) ?? false)
        }
        await repository.removeImported(removable)
        for photo in removable { removedPhotos.removeValue(forKey: photo.id) }
    }

    private func warmSelection() {
        cancelWarmth()
        guard !suspended, !editing, !importing, pending.isEmpty, let selected else { return }
        let photos = document.includedPhotos
        let next = photos.count > 1 ? photos[(selectedIndex + 1) % photos.count] : nil
        displayTask = Task { [repository] in
            guard !Task.isCancelled else { return }
            _ = try? await repository.image(for: selected)
            guard !Task.isCancelled else { return }
            if let next { _ = try? await repository.image(for: next) }
        }
        guard !playback.isPlaying, !playback.isScrubbing else { return }
        prepareDetection(selected, after: .milliseconds(650))
    }

    private var canPrepareDetection: Bool {
        preferences.autoFitOnRelease && !suspended && !memoryConstrained && canPreload()
    }

    private func prepareDetection(_ photo: MirrorPhoto, after delay: Duration) {
        guard canPrepareDetection else { return }
        detectionTask = Task(priority: .utility) { [weak self, detector, directory] in
            do {
                if delay > .zero { try await Task.sleep(for: delay) }
                try Task.checkCancellation()
                guard self?.canPrepareDetection == true else { return }
                _ = try await detector.prepare(photo, at: directory.appendingPathComponent(photo.filename))
            } catch {}
        }
    }

    private func cancelWarmth() {
        displayTask?.cancel()
        displayTask = nil
        detectionTask?.cancel()
        detectionTask = nil
    }
}
