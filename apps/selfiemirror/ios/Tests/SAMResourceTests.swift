import Foundation
import XCTest

@testable import SelfieMirror

final class SAMResourceTests: XCTestCase {
    func testReleaseRejectsPendingDetectionAndPreparationUntilCleanupFinishes() async {
        let encoder = SuspendedSAMEncoder()
        let detector = SAMDetector(encoder: encoder)
        let photo = resourcePhoto()
        let detecting = Task { try await detector.detect(photo, at: .temporaryDirectory, box: nil) }
        guard await waitForSAMState({ await encoder.preparationStarted }) else {
            XCTFail("Detection did not reach the encoder")
            detecting.cancel()
            await encoder.finish()
            return
        }
        let releasing = Task { await detector.releaseResources() }
        guard await waitForSAMState({ await encoder.releaseStarted }) else {
            XCTFail("Resource cleanup did not reach the encoder")
            detecting.cancel()
            releasing.cancel()
            await encoder.finish()
            return
        }

        do {
            _ = try await detector.prepare(photo, at: .temporaryDirectory)
            XCTFail("Preparation must not recreate resources during cleanup")
        } catch { XCTAssertTrue(error is CancellationError) }

        await encoder.completePreparation()
        switch await detecting.result {
        case .success: XCTFail("A released request must not start the decoder")
        case .failure(let error): XCTAssertTrue(error is CancellationError)
        }
        await encoder.completeRelease()
        await releasing.value
        let count = await detector.cachedPhotoCount
        XCTAssertEqual(count, 0)
    }

    func testInvalidatedEncodingCannotRepopulateCacheOrStartQueuedModelWork() async throws {
        let cache = SAMEmbeddingCache()
        let previous = cache.generation
        try cache.insert(SAMEmbedding(values: [:]), for: UUID(), generation: previous)
        cache.invalidate()
        XCTAssertEqual(cache.count, 0)
        XCTAssertThrowsError(try cache.insert(SAMEmbedding(values: [:]), for: UUID(), generation: previous)) {
            XCTAssertTrue($0 is CancellationError)
        }
        do {
            _ = try await SAMImageEncoder().prepare(
                resourcePhoto(), at: URL(fileURLWithPath: "/missing-photo.jpg"), cache: cache, generation: previous)
            XCTFail("An invalidated queued request must stop before loading model or image files")
        } catch { XCTAssertTrue(error is CancellationError) }
        try cache.insert(SAMEmbedding(values: [:]), for: UUID(), generation: cache.generation)
        XCTAssertEqual(cache.count, 1, "New work remains available after release")
    }

    private func resourcePhoto() -> MirrorPhoto {
        MirrorPhoto(
            id: UUID(), filename: "photo.jpg", name: "Mirror", width: 100, height: 100, circle: .initialSource)
    }
}

private actor SuspendedSAMEncoder: SAMEncoding {
    private var preparation: CheckedContinuation<PreparedSAMImage, Never>?
    private var release: CheckedContinuation<Void, Never>?
    private var finished = false
    var preparationStarted: Bool { preparation != nil }
    var releaseStarted: Bool { release != nil }

    func prepare(_ photo: MirrorPhoto, at url: URL, cache: SAMEmbeddingCache, generation: UInt64) async throws
        -> PreparedSAMImage
    {
        if finished || preparation != nil {
            return PreparedSAMImage(embedding: SAMEmbedding(values: [:]), milliseconds: 0)
        }
        return await withCheckedContinuation { preparation = $0 }
    }

    func releaseResources() async {
        guard !finished else { return }
        await withCheckedContinuation { release = $0 }
    }

    func completePreparation() {
        preparation?.resume(returning: PreparedSAMImage(embedding: SAMEmbedding(values: [:]), milliseconds: 0))
        preparation = nil
    }

    func completeRelease() {
        release?.resume()
        release = nil
    }

    func finish() {
        finished = true
        completePreparation()
        completeRelease()
    }
}

private func waitForSAMState(_ condition: @Sendable () async -> Bool) async -> Bool {
    let deadline = ContinuousClock.now.advanced(by: .seconds(2))
    while .now < deadline {
        if await condition() { return true }
        do { try await Task.sleep(for: .milliseconds(10)) } catch { return false }
    }
    return false
}
