import UIKit
import XCTest

@testable import SelfieMirror

@MainActor
final class ProjectLibraryTests: XCTestCase {
    func testSampleProjectNeedsMirrorSetupAndOwnsItsPhotoFiles() async throws {
        let root = URL.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let storage = ProjectStorage(root: root)
        let library = ProjectLibrary(storage: storage)
        let createdExisting = await library.create(title: "My trip")
        let existing = try XCTUnwrap(createdExisting)
        let createdSample = await library.createSample()
        let sample = try XCTUnwrap(createdSample)
        XCTAssertEqual(sample.title, "Travel example")
        XCTAssertTrue(sample.photos.isEmpty)
        XCTAssertEqual(sample.pendingPhotos.map(\.name), ["Waterfall", "Landmark", "Overlook", "Garden"])
        XCTAssertEqual(sample.pendingIndex, 0)
        XCTAssertTrue(try XCTUnwrap(library.summaries.first).needsSetup)
        XCTAssertEqual(library.summaries.first?.photoCount, 4)
        XCTAssertNotNil(UIImage(named: "Welcome"))
        let directory = storage.directory(for: sample.id).appendingPathComponent("photos")
        for photo in sample.pendingPhotos {
            XCTAssertTrue(photo.included)
            XCTAssertEqual(photo.origin, .guide)
            XCTAssertEqual(photo.circle, .initialSource)
            XCTAssertNotNil(UIImage(contentsOfFile: directory.appendingPathComponent(photo.filename).path))
            let original = directory.appendingPathComponent(try XCTUnwrap(photo.originalFilename))
            XCTAssertTrue(FileManager.default.fileExists(atPath: original.path))
        }
        let persisted = try await storage.read(sample.id)
        XCTAssertEqual(persisted, sample)
        await library.rename(sample.id, to: "My example")
        let renamed = try await storage.read(sample.id)
        XCTAssertEqual(renamed.title, "My example")
        let deleted = await library.delete(sample.id)
        XCTAssertTrue(deleted)
        XCTAssertFalse(FileManager.default.fileExists(atPath: directory.path))
        XCTAssertNotNil(Bundle.main.url(forResource: "travel-01-waterfall", withExtension: "png"))
        let unchanged = try await storage.read(existing.id)
        XCTAssertEqual(unchanged, existing)
        XCTAssertEqual(library.summaries.map(\.id), [existing.id])
    }

    func testSampleProjectFailureDoesNotAddAnEmptyProject() async throws {
        let root = URL.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        try Data("unavailable storage".utf8).write(to: root)
        let library = ProjectLibrary(storage: ProjectStorage(root: root))
        let sample = await library.createSample()
        XCTAssertNil(sample)
        XCTAssertTrue(library.summaries.isEmpty)
        XCTAssertEqual(library.errorTitle, "Couldn’t Open Sample Photos")
        XCTAssertNotNil(library.error)
    }

    func testFailedCreateAndOpenIdentifyTheAction() async throws {
        let root = URL.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        try Data("unavailable storage".utf8).write(to: root)
        let library = ProjectLibrary(storage: ProjectStorage(root: root))
        let created = await library.create()
        XCTAssertNil(created)
        XCTAssertEqual(library.errorTitle, "Couldn’t Create Project")
        XCTAssertNotNil(library.error)
        library.error = nil
        let opened = await library.open(UUID())
        XCTAssertNil(opened)
        XCTAssertEqual(library.errorTitle, "Couldn’t Open Project")
        XCTAssertNotNil(library.error)
    }

    func testDefaultNamesStayDistinctAfterDeletingAProject() async throws {
        let root = URL.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let library = ProjectLibrary(storage: ProjectStorage(root: root))
        let createdFirst = await library.create()
        let first = try XCTUnwrap(createdFirst)
        let createdSecond = await library.create()
        let second = try XCTUnwrap(createdSecond)
        XCTAssertEqual(first.title, "Project 1")
        XCTAssertEqual(second.title, "Project 2")
        let deleted = await library.delete(first.id)
        XCTAssertTrue(deleted)
        let createdReplacement = await library.create()
        let replacement = try XCTUnwrap(createdReplacement)
        XCTAssertNotEqual(replacement.title, second.title)
        XCTAssertEqual(Set(library.summaries.map(\.title)).count, 2)
    }

    func testLibraryRenamePreservesEditsWhenTheSavedDateIsInTheFuture() async throws {
        let root = URL.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let storage = ProjectStorage(root: root)
        var original = ProjectDocument(title: "Trip")
        original.modifiedAt = Date().addingTimeInterval(86_400)
        original.format = .square
        original.target = MirrorCircle(x: 0.4, y: 0.5, radius: 0.25)
        try await storage.write(original)
        let library = ProjectLibrary(storage: storage)
        await library.load()
        await library.rename(original.id, to: "  Summer  ")
        let saved = try await storage.read(original.id)
        XCTAssertEqual(saved.title, "Summer")
        XCTAssertGreaterThan(saved.modifiedAt, original.modifiedAt)
        XCTAssertEqual(saved.target, original.target)
        XCTAssertEqual(saved.format, original.format)
        XCTAssertEqual(library.summaries.first?.title, "Summer")
        await library.rename(original.id, to: "  ")
        let unchanged = try await storage.read(original.id)
        XCTAssertEqual(unchanged, saved)
    }
}
