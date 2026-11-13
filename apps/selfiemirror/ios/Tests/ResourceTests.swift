import Darwin
import UIKit
import XCTest

@testable import SelfieMirror

final class ModelResourceTests: XCTestCase {
    func testDetectorIdleCPUAndRepeatedPreparationMemory() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let repository = PhotoRepository(directory: root)
        let detector = SAMDetector()
        let fixture = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "DDMoAORSN6S", withExtension: "png"))
        let photo = try await repository.importPhoto(data: Data(contentsOf: fixture), name: "Mirror")
        _ = try await detector.prepare(photo, at: root.appendingPathComponent(photo.filename))
        try await Task.sleep(for: .seconds(1))
        let start = try ProcessSample.read()
        try await Task.sleep(for: .seconds(3))
        let idle = try ProcessSample.read()
        for _ in 0..<100 {
            _ = try await detector.prepare(photo, at: root.appendingPathComponent(photo.filename))
        }
        let repeated = try ProcessSample.read()
        print(
            "RESOURCE idleCPU=\((idle.cpu - start.cpu) / 3 * 100)% footprintMB=\(idle.megabytes) cacheGrowthMB=\(repeated.megabytes - idle.megabytes)"
        )
        XCTAssertLessThan((idle.cpu - start.cpu) / 3, 0.15, "A paused model should not keep a CPU core busy")
        XCTAssertLessThan(repeated.megabytes - idle.megabytes, 16, "Cache hits must not accumulate model tensors")
        await detector.releaseResources()
        let cached = await detector.cachedPhotoCount
        XCTAssertEqual(cached, 0)
        try await Task.sleep(for: .milliseconds(300))
        print("RESOURCE releasedMB=\(try ProcessSample.read().megabytes)")
    }
}

private struct ProcessSample {
    let cpu: Double
    let footprint: UInt64
    var megabytes: Double { Double(footprint) / (1024 * 1024) }

    static func read() throws -> Self {
        var usage = rusage()
        let timeResult = getrusage(RUSAGE_SELF, &usage)
        var memory = task_vm_info_data_t()
        var memoryCount = mach_msg_type_number_t(MemoryLayout.size(ofValue: memory) / MemoryLayout<integer_t>.size)
        let memoryResult = withUnsafeMutablePointer(to: &memory) {
            $0.withMemoryRebound(to: integer_t.self, capacity: Int(memoryCount)) {
                task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &memoryCount)
            }
        }
        guard timeResult == KERN_SUCCESS, memoryResult == KERN_SUCCESS else {
            throw NSError(domain: "ProcessSample", code: Int(timeResult != KERN_SUCCESS ? timeResult : memoryResult))
        }
        return Self(
            cpu: Double(usage.ru_utime.tv_sec + usage.ru_stime.tv_sec)
                + Double(usage.ru_utime.tv_usec + usage.ru_stime.tv_usec) / 1_000_000,
            footprint: memory.phys_footprint)
    }
}

private actor PreparationRecorder: MirrorDetecting {
    private(set) var prepared: [UUID] = []
    func prepare(_ photo: MirrorPhoto, at url: URL) async throws -> Double {
        try Task.checkCancellation()
        prepared.append(photo.id)
        return 0
    }
    func detect(_ photo: MirrorPhoto, at url: URL, box: MirrorBox?) async throws -> DetectionResult {
        DetectionResult(circle: photo.circle, timing: .init(encoderMs: 0, decoderMs: 0, fitMs: 0))
    }
}

final class ResourceTests: XCTestCase {
    @MainActor func testFirstPhotoPreparesWhileLaterPhotosLoadWithoutBlockingImport() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let defaults = try XCTUnwrap(UserDefaults(suiteName: UUID().uuidString))
        let detector = HeldImportPreparation()
        let session = ProjectSession(
            document: ProjectDocument(), storage: ProjectStorage(root: root), detector: detector,
            preferences: PhotoEditPreferences(defaults: defaults), canPreload: { true })
        let bytes = try importBytes()
        await session.importBatch(count: 2) { index in
            if index == 1 {
                let started = await self.waitForPreparation { await detector.started }
                XCTAssertTrue(started, "Preparation must start while the next photo is still loading")
            }
            return (bytes, "Photo \(index)")
        }
        XCTAssertEqual(session.pending.count, 2, "Import must finish while preparation is still held")
        let prepared = await detector.prepared
        XCTAssertEqual(prepared, [session.pending[0].id], "Only the first imported photo is prepared")
        let finished = await detector.finished
        XCTAssertFalse(finished)
        session.suspend()
        await detector.release()
    }

    @MainActor func testImportFailureCancelsSpeculativePreparationAndRemovesFiles() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let defaults = try XCTUnwrap(UserDefaults(suiteName: UUID().uuidString))
        let detector = HeldImportPreparation()
        let session = ProjectSession(
            document: ProjectDocument(), storage: ProjectStorage(root: root), detector: detector,
            preferences: PhotoEditPreferences(defaults: defaults), canPreload: { true })
        let bytes = try importBytes()
        await session.importBatch(count: 2) { index in
            if index == 1 {
                let started = await self.waitForPreparation { await detector.started }
                XCTAssertTrue(started)
                throw ProjectError.unreadablePhoto
            }
            return (bytes, "First")
        }
        await detector.release()
        let cancelled = await waitForPreparation { await detector.cancelled }
        XCTAssertTrue(cancelled)
        XCTAssertTrue(session.pending.isEmpty)
        let files = try FileManager.default.contentsOfDirectory(at: session.directory, includingPropertiesForKeys: nil)
        XCTAssertTrue(files.isEmpty)
        session.suspend()
    }

    @MainActor func testImportAndPreviewPreparationRespectPreferenceAndPowerBudget() async throws {
        for (enabled, allowed) in [(false, true), (true, false)] {
            let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
            defer { try? FileManager.default.removeItem(at: root) }
            let name = UUID().uuidString
            let defaults = try XCTUnwrap(UserDefaults(suiteName: name))
            defer { defaults.removePersistentDomain(forName: name) }
            let preferences = PhotoEditPreferences(defaults: defaults)
            preferences.autoFitOnRelease = enabled
            let detector = PreparationRecorder()
            let session = ProjectSession(
                document: ProjectDocument(), storage: ProjectStorage(root: root), detector: detector,
                preferences: preferences, canPreload: { allowed })
            await session.importBatch([(try importBytes(), "First")])
            session.acceptPending(try XCTUnwrap(session.pendingPhoto))
            session.resumeWarmth()
            try await Task.sleep(for: .milliseconds(750))
            let prepared = await detector.prepared
            XCTAssertTrue(prepared.isEmpty)
            session.suspend()
        }
    }

    @MainActor func testDisablingPreferenceCancelsQueuedPreviewPreparation() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let name = UUID().uuidString
        let defaults = try XCTUnwrap(UserDefaults(suiteName: name))
        defer { defaults.removePersistentDomain(forName: name) }
        let preferences = PhotoEditPreferences(defaults: defaults)
        let detector = PreparationRecorder()
        let photo = MirrorPhoto(
            id: UUID(), filename: "photo.jpg", name: "Photo", width: 100, height: 100, circle: .initialSource)
        let session = ProjectSession(
            document: ProjectDocument(photos: [photo]), storage: ProjectStorage(root: root), detector: detector,
            preferences: preferences, canPreload: { true })
        session.resumeWarmth()
        preferences.autoFitOnRelease = false
        session.refreshPreloadingBudget()
        try await Task.sleep(for: .milliseconds(750))
        let cancelled = await detector.prepared
        XCTAssertTrue(cancelled.isEmpty)
        preferences.autoFitOnRelease = true
        session.refreshPreloadingBudget()
        let started = await waitForPreparation { await detector.prepared == [photo.id] }
        XCTAssertTrue(started)
        session.suspend()
    }

    @MainActor private func importBytes() throws -> Data {
        let image = UIGraphicsImageRenderer(size: CGSize(width: 20, height: 30)).image { context in
            UIColor.blue.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 20, height: 30))
        }
        return try XCTUnwrap(image.jpegData(compressionQuality: 0.9))
    }

    @MainActor private func waitForPreparation(_ ready: @MainActor () async -> Bool) async -> Bool {
        let deadline = ContinuousClock.now.advanced(by: .seconds(2))
        while .now < deadline {
            if await ready() { return true }
            do { try await Task.sleep(for: .milliseconds(5)) } catch { return false }
        }
        return false
    }

    @MainActor func testSetupPreparesOnlyOneAheadAndStopsSpeculationDuringInteraction() async throws {
        let first = MirrorPhoto(
            id: UUID(), filename: "first.jpg", name: "First", width: 100, height: 100, circle: .initialSource)
        let next = MirrorPhoto(
            id: UUID(), filename: "next.jpg", name: "Next", width: 100, height: 100, circle: .initialSource)
        let detector = PreparationRecorder()
        let editor = PhotoEditSession(
            photo: first, detector: detector, directory: .temporaryDirectory, nextPhoto: next, canPreload: { true })
        editor.start()
        try await Task.sleep(for: .milliseconds(100))
        var prepared = await detector.prepared
        XCTAssertEqual(prepared, [first.id])
        editor.beginInteraction()
        try await Task.sleep(for: .seconds(1.1))
        prepared = await detector.prepared
        XCTAssertEqual(prepared, [first.id], "An active gesture cancels queued speculative work")
        editor.finishAdjustment()
        try await Task.sleep(for: .seconds(1.2))
        prepared = await detector.prepared
        XCTAssertEqual(prepared, [first.id, next.id])
        editor.stop()
    }

    @MainActor func testPowerBudgetAndMemoryPressureSuppressSpeculativePreparation() async throws {
        let first = MirrorPhoto(
            id: UUID(), filename: "first.jpg", name: "First", width: 100, height: 100, circle: .initialSource)
        let next = MirrorPhoto(
            id: UUID(), filename: "next.jpg", name: "Next", width: 100, height: 100, circle: .initialSource)
        let detector = PreparationRecorder()
        let editor = PhotoEditSession(
            photo: first, detector: detector, directory: .temporaryDirectory, nextPhoto: next, canPreload: { false })
        editor.start()
        try await Task.sleep(for: .seconds(1.2))
        var prepared = await detector.prepared
        XCTAssertEqual(prepared, [first.id])
        editor.stop()
        let pressured = PhotoEditSession(
            photo: first, detector: detector, directory: .temporaryDirectory, nextPhoto: next, canPreload: { true })
        pressured.start()
        try await Task.sleep(for: .milliseconds(100))
        pressured.relieveMemory()
        try await Task.sleep(for: .seconds(1.2))
        prepared = await detector.prepared
        XCTAssertFalse(prepared.contains(next.id))
        pressured.stop()
    }

    @MainActor func testClosedProjectAndEditorOwnersAreReleased() async throws {
        let photo = MirrorPhoto(
            id: UUID(), filename: "missing.jpg", name: "Mirror", width: 100, height: 100, circle: .initialSource)
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        weak var weakProject: ProjectSession?
        weak var weakEditor: PhotoEditSession?
        weak var weakPlayback: PlaybackController?
        for _ in 0..<20 {
            let project = ProjectSession(
                document: ProjectDocument(photos: [photo]), storage: ProjectStorage(root: root),
                detector: PreparationRecorder())
            weakProject = project
            weakPlayback = project.playback
            project.resumeWarmth()
            project.playback.playPause()
            project.suspend()
            let editor = PhotoEditSession(photo: photo, detector: PreparationRecorder(), directory: root)
            weakEditor = editor
            editor.start()
            editor.stop()
        }
        try await Task.sleep(for: .milliseconds(300))
        XCTAssertNil(weakProject)
        XCTAssertNil(weakPlayback)
        XCTAssertNil(weakEditor)
    }
}

private actor HeldImportPreparation: MirrorDetecting {
    private(set) var prepared: [UUID] = []
    private(set) var finished = false
    private(set) var cancelled = false
    private var response: CheckedContinuation<Void, Never>?
    var started: Bool { response != nil }

    func prepare(_ photo: MirrorPhoto, at url: URL) async throws -> Double {
        XCTAssertTrue(FileManager.default.fileExists(atPath: url.path))
        prepared.append(photo.id)
        await withCheckedContinuation { response = $0 }
        finished = true
        cancelled = Task.isCancelled
        try Task.checkCancellation()
        return 0
    }

    func release() {
        response?.resume()
        response = nil
    }

    func detect(_ photo: MirrorPhoto, at url: URL, box: MirrorBox?) async throws -> DetectionResult {
        DetectionResult(circle: photo.circle, timing: .init(encoderMs: 0, decoderMs: 0, fitMs: 0))
    }
}

private actor PreparationCompletion {
    private(set) var finished = false
    func finish() { finished = true }
}

extension ModelResourceTests {
    func testCachedRefinementReusesEmbeddingWhilePreparingAnotherPhoto() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let repository = PhotoRepository(directory: root)
        let detector = SAMDetector()
        let fixture = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "DDMoAORSN6S", withExtension: "png"))
        let bytes = try Data(contentsOf: fixture)
        let first = try await repository.importPhoto(data: bytes, name: "First")
        let next = try await repository.importPhoto(data: bytes, name: "Next")
        let box = MirrorBox(x1: 14, y1: 57, x2: 99, y2: 143)
        _ = try await detector.detect(first, at: root.appendingPathComponent(first.filename), box: box)
        let completion = PreparationCompletion()
        let preload = Task(priority: .utility) {
            _ = try await detector.prepare(next, at: root.appendingPathComponent(next.filename))
            await completion.finish()
        }
        try await Task.sleep(for: .milliseconds(100))
        let start = ContinuousClock.now
        let result = try await detector.detect(first, at: root.appendingPathComponent(first.filename), box: box)
        let elapsed = start.duration(to: .now).components
        let seconds = Double(elapsed.seconds) + Double(elapsed.attoseconds) / 1e18
        let finished = await completion.finished
        XCTAssertEqual(result.timing.encoderMs, 0)
        print("RESOURCE foregroundDuringPreloadMs=\(seconds * 1000) preloadFinished=\(finished)")
        try await preload.value
        let cached = await detector.cachedPhotoCount
        XCTAssertEqual(cached, 2)
        await detector.releaseResources()
    }

    func testRepeatedColdImagesHaveBoundedRetainedMemory() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let repository = PhotoRepository(directory: root)
        let detector = SAMDetector()
        let fixture = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "DDMoAORSN6S", withExtension: "png"))
        let bytes = try Data(contentsOf: fixture)
        var settled: Double = 0
        for index in 0..<8 {
            let photo = try await repository.importPhoto(data: bytes, name: "Photo \(index)")
            _ = try await detector.detect(
                photo, at: root.appendingPathComponent(photo.filename), box: MirrorBox(x1: 14, y1: 57, x2: 99, y2: 143))
            let count = await detector.cachedPhotoCount
            XCTAssertLessThanOrEqual(count, 2)
            if index == 1 { settled = try ProcessSample.read().megabytes }
        }
        let final = try ProcessSample.read().megabytes
        print("RESOURCE repeatedColdStartMB=\(settled) finalMB=\(final) growthMB=\(final - settled)")
        XCTAssertLessThan(
            final - settled, 64, "Repeated cold images should settle instead of accumulating working tensors")
        await detector.releaseResources()
    }
}
