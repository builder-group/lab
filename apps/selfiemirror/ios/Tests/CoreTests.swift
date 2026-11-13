import UIKit
import XCTest

@testable import SelfieMirror

private func corePhoto(_ name: String = "Photo", included: Bool = true) -> MirrorPhoto {
    MirrorPhoto(
        id: UUID(), filename: UUID().uuidString + ".jpg", name: name, width: 200, height: 300, circle: .initialSource,
        included: included)
}

private actor CoreDetector: MirrorDetecting {
    private(set) var calls = 0
    private let failure: ProjectError?
    init(failure: ProjectError? = nil) { self.failure = failure }
    func prepare(_ photo: MirrorPhoto, at url: URL) async throws -> Double {
        try Task.checkCancellation()
        return 0
    }
    func detect(_ photo: MirrorPhoto, at url: URL, box: MirrorBox?) async throws -> DetectionResult {
        calls += 1
        if let failure { throw failure }
        return DetectionResult(
            circle: .init(x: 0.3, y: 0.4, radius: 0.2), timing: .init(encoderMs: 0, decoderMs: 1, fitMs: 1))
    }
}

private actor ImportWriteGate {
    private var released = false
    private var response: CheckedContinuation<Void, Never>?

    func wait() async {
        guard !released else { return }
        await withCheckedContinuation { response = $0 }
    }

    func release() {
        released = true
        response?.resume()
        response = nil
    }
}

private actor GatedDetector: MirrorDetecting {
    private(set) var detectedPhotoIDs: [UUID] = []
    private(set) var detectedCircles: [MirrorCircle] = []
    private var response: CheckedContinuation<DetectionResult, Never>?
    private let holdPreparation: Bool
    private var preparing = false
    private var prepareResponse: CheckedContinuation<Double, any Error>?

    init(holdPreparation: Bool = false) { self.holdPreparation = holdPreparation }

    func prepare(_ photo: MirrorPhoto, at url: URL) async throws -> Double {
        guard holdPreparation else { return 0 }
        preparing = true
        return try await withCheckedThrowingContinuation { prepareResponse = $0 }
    }
    func detect(_ photo: MirrorPhoto, at url: URL, box: MirrorBox?) async throws -> DetectionResult {
        detectedPhotoIDs.append(photo.id)
        detectedCircles.append(photo.circle)
        // Native inference can return even after its caller was cancelled
        return await withCheckedContinuation { response = $0 }
    }
    func waitUntilStarted(count: Int = 1) async {
        let deadline = ContinuousClock.now.advanced(by: .seconds(2))
        while detectedPhotoIDs.count < count && ContinuousClock.now < deadline {
            try? await Task.sleep(for: .milliseconds(5))
        }
        XCTAssertEqual(detectedPhotoIDs.count, count, "The detector request did not start exactly once")
    }
    func waitUntilPreparing() async {
        let deadline = ContinuousClock.now.advanced(by: .seconds(2))
        while !preparing && ContinuousClock.now < deadline {
            try? await Task.sleep(for: .milliseconds(5))
        }
        XCTAssertTrue(preparing, "Photo preparation did not start")
    }
    func failPreparation(_ error: any Error = ProjectError.unreadablePhoto) {
        prepareResponse?.resume(throwing: error)
        prepareResponse = nil
    }
    func release() {
        response?.resume(
            returning: .init(
                circle: .init(x: 0.9, y: 0.9, radius: 0.1), timing: .init(encoderMs: 0, decoderMs: 1, fitMs: 1)))
        response = nil
    }
}

final class CoreTests: XCTestCase {
    func testProjectStorageKeepsProjectsIndependent() async throws {
        let root = URL.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let storage = ProjectStorage(root: root)
        let first = ProjectDocument(title: "First", photos: [corePhoto("A")])
        let second = ProjectDocument(title: "Second", photos: [corePhoto("B")])
        try await storage.write(first)
        try await storage.write(second)
        let loadedFirst = try await storage.read(first.id)
        let loadedSecond = try await storage.read(second.id)
        XCTAssertEqual(loadedFirst, first)
        XCTAssertEqual(loadedSecond, second)
        XCTAssertNotEqual(storage.directory(for: first.id), storage.directory(for: second.id))
        var newer = first
        newer.title = "Updated"
        newer.modifiedAt = first.modifiedAt.addingTimeInterval(1)
        try await storage.write(newer)
        try await storage.write(first)
        let afterStaleSave = try await storage.read(first.id)
        XCTAssertEqual(afterStaleSave.title, "Updated")
        try await storage.remove(first.id)
        do {
            try await storage.write(newer)
            XCTFail("A queued save must not recreate a deleted project")
        } catch {}
        XCTAssertFalse(FileManager.default.fileExists(atPath: storage.directory(for: first.id).path))
        let summaries = try await storage.list()
        XCTAssertEqual(summaries.map(\.id), [second.id])
    }

    func testUnreadableManifestIsPreservedAndDoesNotHideOtherProjects() async throws {
        let root = URL.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let storage = ProjectStorage(root: root)
        let valid = ProjectDocument(title: "Valid")
        let broken = ProjectDocument(title: "Broken")
        try await storage.write(valid)
        try await storage.write(broken)
        let url = storage.directory(for: broken.id).appendingPathComponent("project.json")
        let original = Data("not a project".utf8)
        try original.write(to: url, options: .atomic)
        do {
            _ = try await storage.read(broken.id)
            XCTFail("An unreadable manifest must report an error")
        } catch { XCTAssertTrue(error is StorageError) }
        do {
            try await storage.write(broken)
            XCTFail("Saving must preserve the unreadable manifest")
        } catch {}
        XCTAssertEqual(try Data(contentsOf: url), original)
        let summaries = try await storage.list()
        let warnings = await storage.listWarnings
        XCTAssertEqual(summaries.map(\.id), [valid.id])
        XCTAssertEqual(warnings.count, 1)
    }

    @MainActor func testInclusionOrderAndTimingPreserveSelectedPhotoFraction() async throws {
        let root = URL.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let a = corePhoto("A")
        let b = corePhoto("B", included: false)
        let c = corePhoto("C")
        let document = ProjectDocument(photos: [a, b, c], secondsPerPhoto: 0.25)
        let session = ProjectSession(document: document, storage: ProjectStorage(root: root), detector: CoreDetector())
        XCTAssertEqual(session.playback.holdDuration, 8.0 / 30, accuracy: 0.000001)
        XCTAssertEqual(session.playback.duration, 16.0 / 30, accuracy: 0.000001)
        session.playback.scrub(to: session.playback.holdDuration * 1.5)
        session.playback.finishScrubbing()
        session.move(c.id, to: a.id)
        XCTAssertEqual(session.selectedID, c.id)
        XCTAssertEqual(session.playback.time, session.playback.holdDuration * 0.5, accuracy: 0.000001)
        session.setTiming(0.35)
        XCTAssertEqual(session.playback.holdDuration, 11.0 / 30, accuracy: 0.000001)
        XCTAssertEqual(session.playback.time, 11.0 / 60, accuracy: 0.000001)
        session.setIncluded(c.id, false)
        XCTAssertEqual(session.selectedID, a.id)
        session.setIncluded(a.id, false)
        XCTAssertNil(session.selectedID)
        XCTAssertEqual(session.playback.duration, 0)
        XCTAssertEqual(session.document.photos.count, 3)
        session.setIncluded(b.id, true)
        XCTAssertEqual(session.selectedID, b.id)
        session.rename("  Renamed project  ")
        XCTAssertEqual(session.document.title, "Renamed project")
        session.rename("  ")
        XCTAssertEqual(session.document.title, "Renamed project")
        await session.flush()
        session.suspend()
    }

    @MainActor func testCancelledPendingBatchKeepsCommittedPhotos() async throws {
        let root = URL.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let original = corePhoto("Existing")
        let session = ProjectSession(
            document: ProjectDocument(photos: [original]), storage: ProjectStorage(root: root), detector: CoreDetector()
        )
        let image = UIGraphicsImageRenderer(size: CGSize(width: 20, height: 30)).image { context in
            UIColor.red.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 20, height: 30))
        }
        let data = try XCTUnwrap(image.jpegData(compressionQuality: 0.9))
        await session.importBatch([(data, "A"), (data, "B")])
        XCTAssertEqual(session.pending.count, 2)
        let imported = session.pending
        let first = try XCTUnwrap(session.pendingPhoto)
        session.acceptPending(first)
        XCTAssertEqual(session.document.photos, [original])
        session.discardPending()
        XCTAssertTrue(session.pending.isEmpty)
        XCTAssertEqual(session.document.photos, [original])
        await session.flush()
        session.suspend()
        for photo in imported {
            XCTAssertFalse(
                FileManager.default.fileExists(atPath: session.directory.appendingPathComponent(photo.filename).path))
            if let original = photo.originalFilename {
                XCTAssertFalse(
                    FileManager.default.fileExists(atPath: session.directory.appendingPathComponent(original).path))
            }
        }
    }

    func testVersionOneManifestWithoutStagedKeysDefaultsToEmptySetup() throws {
        let document = ProjectDocument(photos: [corePhoto("Existing")])
        let encoded = try JSONEncoder().encode(document)
        var fields = try XCTUnwrap(JSONSerialization.jsonObject(with: encoded) as? [String: Any])
        fields.removeValue(forKey: "pendingPhotos")
        fields.removeValue(forKey: "pendingIndex")
        let decoded = try JSONDecoder().decode(
            ProjectDocument.self, from: JSONSerialization.data(withJSONObject: fields))
        XCTAssertEqual(decoded, document)
    }

    @MainActor func testStagedSetupRestoresProgressAndCancelDeletesOnlyAfterSave() async throws {
        let root = URL.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let storage = ProjectStorage(root: root)
        let existing = corePhoto("Existing")
        let session = ProjectSession(
            document: ProjectDocument(photos: [existing]), storage: storage, detector: CoreDetector())
        let image = UIGraphicsImageRenderer(size: CGSize(width: 20, height: 30)).image { context in
            UIColor.orange.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 20, height: 30))
        }
        let data = try XCTUnwrap(image.jpegData(compressionQuality: 0.9))
        await session.importBatch([(data, "A"), (data, "B")])
        let imported = session.pending
        let staged = try await storage.read(session.document.id)
        XCTAssertEqual(staged.pendingPhotos, imported)
        var first = try XCTUnwrap(session.pendingPhoto)
        first.circle = .init(x: 0.3, y: 0.4, radius: 0.2)
        first.origin = .manual
        session.acceptPending(first)
        await session.flush()
        session.suspend()
        let resumedDocument = try await storage.read(session.document.id)
        let resumed = ProjectSession(document: resumedDocument, storage: storage, detector: CoreDetector())
        XCTAssertEqual(resumed.document.photos, [existing])
        XCTAssertEqual(resumed.pendingIndex, 1)
        XCTAssertEqual(resumed.pending[0], first)
        XCTAssertEqual(resumed.pendingPhoto?.id, imported[1].id)
        XCTAssertNil(resumed.pendingNext)
        let manifest = storage.directory(for: resumedDocument.id).appendingPathComponent("project.json")
        let saved = try Data(contentsOf: manifest)
        try Data("broken".utf8).write(to: manifest, options: .atomic)
        resumed.discardPending()
        let failed = await resumed.flush()
        XCTAssertFalse(failed)
        XCTAssertEqual(resumed.errorTitle, "Couldn’t Save Changes")
        for photo in imported {
            XCTAssertTrue(
                FileManager.default.fileExists(atPath: resumed.directory.appendingPathComponent(photo.filename).path))
            let original = try XCTUnwrap(photo.originalFilename)
            XCTAssertTrue(
                FileManager.default.fileExists(atPath: resumed.directory.appendingPathComponent(original).path))
        }
        try saved.write(to: manifest, options: .atomic)
        let recovered = await resumed.flush()
        XCTAssertTrue(recovered)
        let cancelled = try await storage.read(resumedDocument.id)
        XCTAssertEqual(cancelled.photos, [existing])
        XCTAssertTrue(cancelled.pendingPhotos.isEmpty)
        XCTAssertEqual(cancelled.pendingIndex, 0)
        for photo in imported {
            XCTAssertFalse(
                FileManager.default.fileExists(atPath: resumed.directory.appendingPathComponent(photo.filename).path))
            let original = try XCTUnwrap(photo.originalFilename)
            XCTAssertFalse(
                FileManager.default.fileExists(atPath: resumed.directory.appendingPathComponent(original).path))
        }
        resumed.suspend()
    }

    @MainActor func testRestoredSetupFinishesOnceWithoutChangingEarlierCommittedPhotos() async throws {
        let root = URL.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let storage = ProjectStorage(root: root)
        let existing = corePhoto("Existing")
        let a = corePhoto("A")
        let b = corePhoto("B")
        let document = ProjectDocument(photos: [existing], pendingPhotos: [a, b], pendingIndex: 1)
        try await storage.write(document)
        let restored = try await storage.read(document.id)
        let session = ProjectSession(document: restored, storage: storage, detector: CoreDetector())
        session.acceptPending(b)
        session.acceptPending(b)
        XCTAssertEqual(session.document.photos, [existing, a, b])
        XCTAssertTrue(session.pending.isEmpty)
        XCTAssertEqual(session.pendingIndex, 0)
        XCTAssertEqual(session.selectedID, a.id)
        await session.flush()
        session.suspend()
        let completed = try await storage.read(document.id)
        XCTAssertEqual(completed.photos, [existing, a, b])
        XCTAssertTrue(completed.pendingPhotos.isEmpty)
    }

    func testStorageRejectsInvalidStagedIndexAndDuplicatePhotoIDs() async throws {
        let root = URL.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let storage = ProjectStorage(root: root)
        let photo = corePhoto()
        var document = ProjectDocument(pendingPhotos: [photo], pendingIndex: 1)
        do {
            try await storage.write(document)
            XCTFail("The pending index must refer to a staged photo")
        } catch {}
        document.pendingIndex = 0
        document.photos = [photo]
        do {
            try await storage.write(document)
            XCTFail("Committed and staged IDs must be unique together")
        } catch {}
        document.photos = []
        document.pendingPhotos = []
        document.pendingIndex = 1
        do {
            try await storage.write(document)
            XCTFail("An empty staged batch must have index zero")
        } catch {}
    }

    @MainActor func testRemovedPhotoFilesSurviveFailedSaveAndCleanUpAfterSuccessfulSave() async throws {
        let root = URL.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let storage = ProjectStorage(root: root)
        let document = ProjectDocument()
        let session = ProjectSession(document: document, storage: storage, detector: CoreDetector())
        let image = UIGraphicsImageRenderer(size: CGSize(width: 20, height: 30)).image { context in
            UIColor.blue.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 20, height: 30))
        }
        await session.importBatch([(try XCTUnwrap(image.jpegData(compressionQuality: 0.9)), "A")])
        let photo = try XCTUnwrap(session.pendingPhoto)
        session.acceptPending(photo)
        await session.flush()
        let manifest = storage.directory(for: document.id).appendingPathComponent("project.json")
        let saved = try Data(contentsOf: manifest)
        try Data("broken".utf8).write(to: manifest, options: .atomic)
        session.removePhoto(photo.id)
        await session.flush()
        XCTAssertNotNil(session.error)
        let working = session.directory.appendingPathComponent(photo.filename)
        let original = session.directory.appendingPathComponent(try XCTUnwrap(photo.originalFilename))
        XCTAssertTrue(FileManager.default.fileExists(atPath: working.path))
        XCTAssertTrue(FileManager.default.fileExists(atPath: original.path))
        try saved.write(to: manifest, options: .atomic)
        await session.flush()
        XCTAssertFalse(FileManager.default.fileExists(atPath: working.path))
        XCTAssertFalse(FileManager.default.fileExists(atPath: original.path))
        session.suspend()
    }

    @MainActor func testFirstBatchFitsTheSequenceAndLaterBatchesPreserveFraming() async throws {
        let root = URL.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let storage = ProjectStorage(root: root)
        let first = corePhoto("First")
        var second = corePhoto("Second")
        second.circle = .init(x: 0.4, y: 0.6, radius: 0.18)
        let document = ProjectDocument(pendingPhotos: [first, second])
        let session = ProjectSession(document: document, storage: storage, detector: CoreDetector())
        session.acceptPending(first)
        XCTAssertEqual(session.document.target, document.target)
        session.acceptPending(second)
        XCTAssertEqual(
            session.document.target, Alignment.filledTarget(photos: [first, second], format: document.format))
        let chosenTarget = MirrorCircle(x: 0.4, y: 0.45, radius: 0.22)
        session.setTarget(chosenTarget)
        let saved = await session.flush()
        XCTAssertTrue(saved)
        session.suspend()

        var reopened = try await storage.read(document.id)
        let added = corePhoto("Added")
        reopened.pendingPhotos = [added]
        let later = ProjectSession(document: reopened, storage: storage, detector: CoreDetector())
        later.acceptPending(added)
        XCTAssertEqual(later.document.photos.count, 3)
        XCTAssertEqual(later.document.target, chosenTarget)
        let laterSaved = await later.flush()
        XCTAssertTrue(laterSaved)
        later.suspend()
    }

    @MainActor func testStreamingImportFinishesEachPhotoBeforeLoadingTheNext() async throws {
        let root = URL.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let session = ProjectSession(
            document: ProjectDocument(), storage: ProjectStorage(root: root), detector: CoreDetector())
        let image = UIGraphicsImageRenderer(size: CGSize(width: 20, height: 30)).image { context in
            UIColor.blue.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 20, height: 30))
        }
        let data = try XCTUnwrap(image.jpegData(compressionQuality: 0.9))
        var countsBeforeLoad: [Int] = []
        await session.importBatch(count: 3) { index in
            let count =
                FileManager.default.fileExists(atPath: session.directory.path)
                ? try FileManager.default.contentsOfDirectory(at: session.directory, includingPropertiesForKeys: nil)
                    .count
                : 0
            countsBeforeLoad.append(count)
            return (data, "Photo \(index)")
        }
        XCTAssertEqual(countsBeforeLoad, [0, 2, 4])
        XCTAssertEqual(session.pending.count, 3)
        XCTAssertTrue(session.document.photos.isEmpty)
        session.discardPending()
        await session.flush()
        session.suspend()
    }

    @MainActor func testCancelledImportFinishesLateWritesAndCleanupBeforeProjectDeletion() async throws {
        let root = URL.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let storage = ProjectStorage(root: root)
        let library = ProjectLibrary(storage: storage)
        let created = await library.create()
        let document = try XCTUnwrap(created)
        let session = ProjectSession(document: document, storage: storage, detector: CoreDetector())
        let directory = session.directory
        let image = UIGraphicsImageRenderer(size: CGSize(width: 20, height: 30)).image { context in
            UIColor.green.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 20, height: 30))
        }
        let data = try XCTUnwrap(image.jpegData(compressionQuality: 0.9))
        let gate = ImportWriteGate()
        let started = expectation(description: "A later photo is loading")
        let cancelled = expectation(description: "The import received cancellation")
        session.startImport(count: 2) { index in
            if index == 0 { return (data, "First") }
            // Hold a file operation that can finish after its caller is cancelled
            let write = Task.detached {
                await gate.wait()
                try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
                try data.write(to: directory.appendingPathComponent("late-write.jpg"), options: .atomic)
                return (data, "Second")
            }
            return try await withTaskCancellationHandler {
                started.fulfill()
                return try await write.value
            } onCancel: {
                cancelled.fulfill()
            }
        }
        await fulfillment(of: [started], timeout: 2)
        let closing = Task {
            await session.cancelImportAndWait()
            XCTAssertFalse(session.importing)
            let remaining = try FileManager.default.contentsOfDirectory(atPath: directory.path)
            XCTAssertEqual(remaining, ["late-write.jpg"], "Earlier imported photos are cleaned before deletion")
            let deleted = await library.delete(document.id)
            XCTAssertTrue(deleted)
        }
        await fulfillment(of: [cancelled], timeout: 2)
        XCTAssertTrue(FileManager.default.fileExists(atPath: storage.directory(for: document.id).path))
        XCTAssertEqual(library.summaries.count, 1, "Deletion must wait for the in-flight import")
        await gate.release()
        try await closing.value
        XCTAssertFalse(FileManager.default.fileExists(atPath: storage.directory(for: document.id).path))
        let projects = try await storage.list()
        let warnings = await storage.listWarnings
        XCTAssertTrue(projects.isEmpty)
        XCTAssertTrue(warnings.isEmpty)
        XCTAssertTrue(session.pending.isEmpty)
        XCTAssertNil(session.error)
        session.suspend()
    }

    @MainActor func testStreamingProviderFailureAndCancellationCleanEarlierImports() async throws {
        let image = UIGraphicsImageRenderer(size: CGSize(width: 20, height: 30)).image { context in
            UIColor.green.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 20, height: 30))
        }
        let data = try XCTUnwrap(image.jpegData(compressionQuality: 0.9))
        for cancellation in [false, true] {
            let root = URL.temporaryDirectory.appendingPathComponent(UUID().uuidString)
            defer { try? FileManager.default.removeItem(at: root) }
            let session = ProjectSession(
                document: ProjectDocument(), storage: ProjectStorage(root: root), detector: CoreDetector())
            await session.importBatch(count: 2) { index in
                if index == 1 {
                    if cancellation { throw CancellationError() }
                    throw ProjectError.unreadablePhoto
                }
                return (data, "First")
            }
            XCTAssertTrue(session.pending.isEmpty)
            XCTAssertTrue(session.document.photos.isEmpty)
            let files = try FileManager.default.contentsOfDirectory(
                at: session.directory, includingPropertiesForKeys: nil)
            XCTAssertTrue(files.isEmpty)
            XCTAssertEqual(session.error == nil, cancellation)
            if !cancellation { XCTAssertEqual(session.errorTitle, "Couldn’t Add Photos") }
            session.suspend()
        }
    }

    @MainActor func testFailedImportRemovesEarlierFilesInItsBatch() async throws {
        let root = URL.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let session = ProjectSession(
            document: ProjectDocument(), storage: ProjectStorage(root: root), detector: CoreDetector())
        let image = UIGraphicsImageRenderer(size: CGSize(width: 20, height: 30)).image { context in
            UIColor.green.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 20, height: 30))
        }
        await session.importBatch([
            (try XCTUnwrap(image.jpegData(compressionQuality: 0.9)), "A"), (Data("invalid image".utf8), "B"),
        ])
        XCTAssertTrue(session.pending.isEmpty)
        XCTAssertTrue(session.document.photos.isEmpty)
        XCTAssertNotNil(session.error)
        let files = try FileManager.default.contentsOfDirectory(at: session.directory, includingPropertiesForKeys: nil)
        XCTAssertTrue(files.isEmpty)
        session.suspend()
    }

    @MainActor func testGuideReleaseSignalsImmediatelyAndRefinesTheNextPhotoOnce() async throws {
        let detector = GatedDetector()
        let a = corePhoto("A")
        let b = corePhoto("B")
        let first = PhotoEditSession(photo: a, detector: detector, directory: .temporaryDirectory)
        first.start()
        first.beginInteraction()
        first.finishCircle(.init(x: 0.4, y: 0.5, radius: 0.2))
        XCTAssertTrue(first.refining)
        first.stop()
        XCTAssertFalse(first.refining)

        let second = PhotoEditSession(photo: b, detector: detector, directory: .temporaryDirectory)
        XCTAssertFalse(second.refining)
        second.start()
        second.beginInteraction()
        second.finishCircle(.init(x: 0.6, y: 0.5, radius: 0.25))
        XCTAssertTrue(second.refining)
        await detector.waitUntilStarted()
        let called = await detector.detectedPhotoIDs
        XCTAssertEqual(called, [b.id])
        XCTAssertTrue(second.refining)
        await detector.release()
        try await Task.sleep(for: .milliseconds(20))
        XCTAssertEqual(second.photo.origin, .sam)
        XCTAssertFalse(second.refining)
        XCTAssertFalse(second.preparing)
        XCTAssertEqual(first.photo.origin, .guide)
        let finalCalls = await detector.detectedPhotoIDs
        XCTAssertEqual(finalCalls, [b.id])
        second.stop()
    }

    @MainActor func testManualModeKeepsReleasedCircleWithoutPreparingOrDetecting() async throws {
        let detector = CoreDetector()
        let edit = PhotoEditSession(photo: corePhoto(), detector: detector, directory: .temporaryDirectory)
        edit.setAutoFitOnRelease(false)
        edit.start()
        let outline = MirrorCircle(x: 0.4, y: 0.5, radius: 0.2)
        edit.beginInteraction()
        edit.finishCircle(outline)
        edit.refine(immediate: true)
        XCTAssertFalse(edit.preparing)
        XCTAssertFalse(edit.refining)
        try await Task.sleep(for: .milliseconds(380))
        let calls = await detector.calls
        XCTAssertEqual(calls, 0)
        XCTAssertEqual(edit.photo.circle, outline)
        XCTAssertEqual(edit.photo.origin, .manual)
        edit.undo()
        XCTAssertNotEqual(edit.photo.circle, outline)
        edit.redo()
        XCTAssertEqual(edit.accepted().circle, outline)
    }

    @MainActor func testDisablingAutoFitRejectsInFlightResultAndCanBeReenabled() async throws {
        let detector = GatedDetector()
        let edit = PhotoEditSession(photo: corePhoto(), detector: detector, directory: .temporaryDirectory)
        let outline = MirrorCircle(x: 0.4, y: 0.5, radius: 0.2)
        edit.beginInteraction()
        edit.finishCircle(outline)
        await detector.waitUntilStarted()
        edit.setAutoFitOnRelease(false)
        XCTAssertFalse(edit.refining)
        XCTAssertFalse(edit.preparing)
        await detector.release()
        try await Task.sleep(for: .milliseconds(20))
        XCTAssertEqual(edit.photo.circle, outline)
        XCTAssertEqual(edit.refinementCount, 0)
        XCTAssertNil(edit.message)
        edit.setAutoFitOnRelease(true)
        XCTAssertTrue(edit.refining, "Reenabling fits the current outline without another adjustment")
        await detector.waitUntilStarted(count: 2)
        let guides = await detector.detectedCircles
        XCTAssertEqual(guides, [outline, outline])
        await detector.release()
        let deadline = ContinuousClock.now.advanced(by: .seconds(2))
        while edit.refining && ContinuousClock.now < deadline { try await Task.sleep(for: .milliseconds(5)) }
        XCTAssertEqual(edit.refinementCount, 1)
        XCTAssertEqual(edit.photo.origin, .sam)
        edit.undo()
        XCTAssertEqual(edit.photo.circle, outline)
        edit.redo()
        XCTAssertEqual(edit.photo.origin, .sam)
        edit.setAutoFitOnRelease(true)
        let calls = await detector.detectedPhotoIDs
        XCTAssertEqual(calls.count, 2, "An unchanged preference must not request another fit")
        edit.stop()
    }

    @MainActor func testOpeningAndResumingWithAutoFitEnabledOnlyPreparesThePhoto() async throws {
        let detector = CoreDetector()
        let original = corePhoto()
        let edit = PhotoEditSession(photo: original, detector: detector, directory: .temporaryDirectory)
        for _ in 0..<2 {
            edit.setAutoFitOnRelease(true)
            edit.start()
            let deadline = ContinuousClock.now.advanced(by: .seconds(2))
            while edit.preparing && ContinuousClock.now < deadline { try await Task.sleep(for: .milliseconds(5)) }
            XCTAssertFalse(edit.preparing)
            XCTAssertFalse(edit.refining)
            XCTAssertEqual(edit.photo, original)
            let calls = await detector.calls
            XCTAssertEqual(calls, 0)
            edit.suspend()
        }
        edit.stop()
    }

    @MainActor func testUnavailableFittingSuggestsManualModeAndKeepsTheOutline() async throws {
        let original = corePhoto()
        let edit = PhotoEditSession(
            photo: original, detector: CoreDetector(failure: .missingModel), directory: .temporaryDirectory)
        edit.refine(immediate: true)
        let deadline = ContinuousClock.now.advanced(by: .seconds(2))
        while edit.refining && ContinuousClock.now < deadline { try await Task.sleep(for: .milliseconds(5)) }
        XCTAssertEqual(edit.message, ProjectError.missingModel.localizedDescription)
        XCTAssertEqual(edit.photo.circle, original.circle)
        edit.setAutoFitOnRelease(false)
        XCTAssertNil(edit.message)
        XCTAssertEqual(edit.accepted().circle, original.circle)
    }

    @MainActor func testFailedRefinementKeepsTheManualOutlineAndClearsGuidanceOnAdjustment() async throws {
        let detector = CoreDetector(failure: .noCircle)
        let edit = PhotoEditSession(
            photo: corePhoto(), detector: detector, directory: .temporaryDirectory)
        let outline = MirrorCircle(x: 0.4, y: 0.5, radius: 0.2)
        edit.beginInteraction()
        edit.finishCircle(outline)
        edit.refine(immediate: true)
        let deadline = ContinuousClock.now.advanced(by: .seconds(2))
        while edit.refining && ContinuousClock.now < deadline { try await Task.sleep(for: .milliseconds(5)) }
        XCTAssertFalse(edit.refining)
        XCTAssertEqual(edit.message, ProjectError.noCircle.localizedDescription)
        XCTAssertEqual(edit.photo.circle, outline)
        XCTAssertEqual(edit.refinementCount, 0)
        let callsBeforeManualAdjustment = await detector.calls
        edit.setAutoFitOnRelease(false)
        edit.beginInteraction()
        let manualOutline = MirrorCircle(x: 0.45, y: 0.55, radius: 0.22)
        edit.finishCircle(manualOutline)
        try await Task.sleep(for: .milliseconds(380))
        let callsAfterManualAdjustment = await detector.calls
        XCTAssertEqual(callsAfterManualAdjustment, callsBeforeManualAdjustment)
        XCTAssertNil(edit.message)
        XCTAssertEqual(edit.accepted().circle, manualOutline)
        let nextEdit = PhotoEditSession(photo: corePhoto(), detector: detector, directory: .temporaryDirectory)
        XCTAssertTrue(nextEdit.autoFitOnRelease)
        nextEdit.stop()
    }

    @MainActor func testMemoryPressureCancelsRefinementAndPreservesTheManualOutline() async throws {
        let detector = GatedDetector()
        let edit = PhotoEditSession(photo: corePhoto(), detector: detector, directory: .temporaryDirectory)
        let outline = MirrorCircle(x: 0.4, y: 0.5, radius: 0.2)
        edit.beginInteraction()
        edit.finishCircle(outline)
        await detector.waitUntilStarted()
        edit.relieveMemory()
        XCTAssertFalse(edit.refining)
        XCTAssertFalse(edit.preparing)
        await detector.release()
        try await Task.sleep(for: .milliseconds(20))
        XCTAssertEqual(edit.photo.circle, outline)
        XCTAssertEqual(edit.refinementCount, 0)
        edit.stop()
    }

    @MainActor func testUndoClearsPendingFeedbackAndRejectsLateRefinement() async throws {
        let detector = GatedDetector()
        let original = corePhoto()
        let edit = PhotoEditSession(photo: original, detector: detector, directory: .temporaryDirectory)
        edit.beginInteraction()
        edit.finishCircle(.init(x: 0.4, y: 0.5, radius: 0.2))
        XCTAssertTrue(edit.refining)
        await detector.waitUntilStarted()
        edit.undo()
        XCTAssertFalse(edit.refining)
        XCTAssertEqual(edit.photo.circle, original.circle)
        await detector.release()
        try await Task.sleep(for: .milliseconds(20))
        XCTAssertEqual(edit.photo.circle, original.circle)
        XCTAssertFalse(edit.refining)
        let calls = await detector.detectedPhotoIDs
        XCTAssertEqual(calls, [original.id])
        edit.stop()
    }

    @MainActor func testCancelledPreparationDoesNotReportUnavailableFitting() async throws {
        let detector = GatedDetector(holdPreparation: true)
        let original = corePhoto()
        let edit = PhotoEditSession(photo: original, detector: detector, directory: .temporaryDirectory)
        edit.start()
        await detector.waitUntilPreparing()
        await detector.failPreparation(CancellationError())
        let deadline = ContinuousClock.now.advanced(by: .seconds(2))
        while edit.preparing && ContinuousClock.now < deadline { try await Task.sleep(for: .milliseconds(5)) }
        XCTAssertFalse(edit.preparing)
        XCTAssertNil(edit.message)
        XCTAssertEqual(edit.photo.circle, original.circle)
        edit.refine(immediate: true)
        await detector.waitUntilStarted()
        await detector.release()
        let refinementDeadline = ContinuousClock.now.advanced(by: .seconds(2))
        while edit.refining && ContinuousClock.now < refinementDeadline { try await Task.sleep(for: .milliseconds(5)) }
        XCTAssertFalse(edit.refining)
        XCTAssertEqual(edit.photo.origin, .sam, "Cancelled preparation must leave fitting available")
        edit.stop()
    }

    @MainActor func testLatePreparationFailureCannotReplaceRefinementSuccess() async throws {
        let detector = GatedDetector(holdPreparation: true)
        let original = corePhoto()
        let edit = PhotoEditSession(photo: original, detector: detector, directory: .temporaryDirectory)
        edit.start()
        await detector.waitUntilPreparing()
        edit.beginInteraction()
        edit.finishCircle(.init(x: 0.4, y: 0.5, radius: 0.2))
        edit.refine(immediate: true)
        await detector.waitUntilStarted()
        XCTAssertTrue(edit.refining)
        await detector.release()
        try await Task.sleep(for: .milliseconds(20))
        XCTAssertEqual(edit.photo.origin, .sam)
        XCTAssertNil(edit.message)
        await detector.failPreparation()
        try await Task.sleep(for: .milliseconds(20))
        XCTAssertEqual(edit.photo.origin, .sam)
        XCTAssertNil(edit.message)
        XCTAssertFalse(edit.preparing)
        XCTAssertFalse(edit.refining)
        edit.stop()
    }

    @MainActor func testAcceptedPhotoIgnoresLateInference() async {
        let detector = GatedDetector()
        let original = corePhoto()
        let edit = PhotoEditSession(photo: original, detector: detector, directory: .temporaryDirectory)
        edit.refine(immediate: true)
        await detector.waitUntilStarted()
        let accepted = edit.accepted()
        await detector.release()
        await Task.yield()
        XCTAssertEqual(edit.photo.circle, original.circle)
        XCTAssertEqual(accepted.origin, .manual)
    }

    @MainActor func testPhotoEditingCanSuspendAndPrepareAgainWithoutApplyingLateInference() async {
        let detector = GatedDetector()
        let original = corePhoto()
        let edit = PhotoEditSession(photo: original, detector: detector, directory: .temporaryDirectory)
        edit.refine(immediate: true)
        await detector.waitUntilStarted()
        edit.suspend()
        await detector.release()
        await Task.yield()
        XCTAssertFalse(edit.refining)
        XCTAssertFalse(edit.preparing)
        XCTAssertEqual(edit.photo.circle, original.circle)
        edit.start()
        XCTAssertTrue(edit.preparing)
        edit.stop()
    }

    @MainActor func testTerminalStopCannotRestartButSuspendedSessionCanRefineAgain() async throws {
        let detector = CoreDetector()
        let original = corePhoto()
        let stopped = PhotoEditSession(photo: original, detector: detector, directory: .temporaryDirectory)
        stopped.stop()
        stopped.start()
        stopped.refine(immediate: true)
        XCTAssertFalse(stopped.preparing)
        XCTAssertFalse(stopped.refining)
        try await Task.sleep(for: .milliseconds(20))
        let stoppedCalls = await detector.calls
        XCTAssertEqual(stoppedCalls, 0)

        let suspended = PhotoEditSession(photo: original, detector: detector, directory: .temporaryDirectory)
        suspended.start()
        suspended.suspend()
        suspended.start()
        suspended.beginInteraction()
        suspended.finishCircle(.init(x: 0.6, y: 0.5, radius: 0.25))
        XCTAssertTrue(suspended.refining)
        suspended.refine(immediate: true)
        try await Task.sleep(for: .milliseconds(20))
        let resumedCalls = await detector.calls
        XCTAssertEqual(resumedCalls, 1)
        XCTAssertEqual(suspended.photo.origin, .sam)
        XCTAssertEqual(suspended.refinementCount, 1)
        XCTAssertFalse(suspended.refining)
        suspended.stop()
    }

    @MainActor func testUndoGroupsAdjustmentsAndDoesNotRefine() async throws {
        let detector = CoreDetector()
        let original = corePhoto()
        let edit = PhotoEditSession(photo: original, detector: detector, directory: .temporaryDirectory)
        edit.setCrop(.init(x: 0.1, y: 0.1, width: 0.8, height: 0.8))
        edit.toggleFlip()
        edit.beginInteraction()
        edit.previewRotation(5)
        edit.previewRotation(12)
        edit.finishAdjustment()
        edit.undo()
        XCTAssertEqual(edit.photo.rotation, 0)
        XCTAssertTrue(edit.photo.flipped)
        edit.undo()
        XCTAssertFalse(edit.photo.flipped)
        edit.undo()
        XCTAssertEqual(edit.photo.crop, .full)
        edit.beginInteraction()
        edit.finishCircle(.init(x: 0.4, y: 0.5, radius: 0.2))
        edit.undo()
        try await Task.sleep(for: .milliseconds(380))
        let calls = await detector.calls
        XCTAssertEqual(calls, 0)
        XCTAssertEqual(edit.photo.circle, original.circle)
        edit.stop()
    }

    @MainActor func testContinuousClockLoopsAndKeepsPauseFraction() {
        var instant = ContinuousClock.now
        let playback = PlaybackController(now: { instant })
        let photos = (0..<4).map { corePhoto("\($0)") }
        playback.configure(photos: photos, secondsPerPhoto: 0.2)
        playback.scrub(to: 0.15)
        playback.finishScrubbing()
        playback.playPause()
        instant = instant.advanced(by: .milliseconds(730))
        playback.tick()
        XCTAssertEqual(playback.time, 0.08, accuracy: 0.000001)
        instant = instant.advanced(by: .milliseconds(50))
        playback.pause()
        XCTAssertEqual(playback.time, 0.13, accuracy: 0.000001)
        instant = instant.advanced(by: .seconds(8))
        playback.tick()
        XCTAssertEqual(playback.time, 0.13, accuracy: 0.000001)
        playback.playPause()
        instant = instant.advanced(by: .milliseconds(100))
        playback.pause()
        XCTAssertEqual(playback.time, 0.23, accuracy: 0.000001)
        XCTAssertEqual(playback.selectedID, photos[1].id)
        playback.suspend()
    }

    @MainActor func testFlipAndQuarterTurnPreserveTheCroppedSourceAndUndoAsOneEdit() {
        for angle in [0.0, 17, 90, -102] {
            for flipped in [false, true] {
                var original = corePhoto()
                original.rotation = angle
                original.flipped = flipped
                original.crop = PhotoGeometry(photo: original).coveredCrop(
                    .init(x: 0.14, y: 0.2, width: 0.43, height: 0.47))
                for flip in [false, true] {
                    let edit = PhotoEditSession(
                        photo: original, detector: CoreDetector(), directory: .temporaryDirectory)
                    if flip { edit.toggleFlip() } else { edit.rotateLeft() }
                    let result = edit.photo
                    XCTAssertEqual(result.circle, original.circle)
                    let before = sourceCorners(original)
                    let after = sourceCorners(result)
                    for point in before {
                        XCTAssertTrue(after.contains { hypot($0.x - point.x, $0.y - point.y) < 0.000001 })
                    }
                    if flip {
                        XCTAssertEqual(result.rotation, -original.rotation)
                        XCTAssertEqual(result.crop.x, 1 - original.crop.x - original.crop.width, accuracy: 0.000001)
                        let oldGeometry = PhotoGeometry(photo: original)
                        let newGeometry = PhotoGeometry(photo: result)
                        let source = CGPoint(x: 80, y: 140)
                        let oldPoint = source.applying(oldGeometry.originalToCrop)
                        let newPoint = source.applying(newGeometry.originalToCrop)
                        XCTAssertEqual(newPoint.x, oldGeometry.croppedSize.width - oldPoint.x, accuracy: 0.000001)
                        XCTAssertEqual(newPoint.y, oldPoint.y, accuracy: 0.000001)
                    }
                    edit.undo()
                    XCTAssertEqual(edit.photo, original)
                    XCTAssertFalse(edit.history.canUndo)
                    edit.redo()
                    XCTAssertEqual(edit.photo, result)
                    edit.stop()
                }
            }
        }
    }

    private func sourceCorners(_ photo: MirrorPhoto) -> [CGPoint] {
        let geometry = PhotoGeometry(photo: photo)
        let crop = geometry.cropRect
        return [
            CGPoint(x: crop.minX, y: crop.minY), CGPoint(x: crop.maxX, y: crop.minY),
            CGPoint(x: crop.minX, y: crop.maxY), CGPoint(x: crop.maxX, y: crop.maxY),
        ].map { $0.applying(geometry.originalToOriented.inverted()) }
    }

    @MainActor func testResetCropAndInclusionAreScopedUndoableEdits() {
        let original = corePhoto()
        let edit = PhotoEditSession(photo: original, detector: CoreDetector(), directory: .temporaryDirectory)
        edit.setCrop(.init(x: 0.1, y: 0.1, width: 0.8, height: 0.8))
        edit.toggleFlip()
        edit.setRotation(12)
        let adjusted = edit.photo
        edit.resetCrop()
        XCTAssertEqual(edit.photo.crop, .full)
        XCTAssertEqual(edit.photo.rotation, 0)
        XCTAssertFalse(edit.photo.flipped)
        edit.undo()
        XCTAssertEqual(edit.photo, adjusted)
        edit.setIncluded(false)
        XCTAssertFalse(edit.photo.included)
        XCTAssertTrue(original.included)
        edit.undo()
        XCTAssertTrue(edit.photo.included)
        edit.redo()
        XCTAssertFalse(edit.photo.included)
        edit.stop()
    }

    @MainActor func testScrubNotifiesPauseOnceWithScrubbingAlreadyActive() {
        let playback = PlaybackController()
        playback.configure(photos: [corePhoto("A"), corePhoto("B")], secondsPerPhoto: 0.6)
        var states: [Bool] = []
        playback.onStateChanged = { states.append(playback.isScrubbing) }
        playback.scrub(to: 0.1)
        playback.scrub(to: 0.2)
        playback.scrub(to: 0.3)
        XCTAssertEqual(states, [true])
        playback.finishScrubbing()
        XCTAssertEqual(states, [true, false])
        playback.onStateChanged = nil
        playback.suspend()
    }

    @MainActor func testSwipeCannotOverwriteNewerScrubWithinSamePhoto() async {
        let root = URL.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let photos = [corePhoto("A"), corePhoto("B")]
        let session = ProjectSession(
            document: ProjectDocument(photos: photos), storage: ProjectStorage(root: root), detector: CoreDetector())
        let revision = session.interactionRevision
        session.playback.scrub(to: 0.3)
        session.playback.finishScrubbing()
        XCTAssertEqual(session.selectFromSwipe(photos[1].id, startedAt: revision), photos[0].id)
        XCTAssertEqual(session.playback.time, 0.3, accuracy: 0.000001)
        let current = session.interactionRevision
        XCTAssertEqual(session.selectFromSwipe(photos[1].id, startedAt: current), photos[1].id)
        XCTAssertEqual(session.playback.time, 0.6, accuracy: 0.000001)
        session.suspend()
    }
}
