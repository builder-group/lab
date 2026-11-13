import Photos
import UIKit
import XCTest

@testable import SelfieMirror

final class PhotoLibrarySaveTests: XCTestCase {
    @MainActor func testDeviceSavingGeneratedVideoAndImage() async throws {
        try XCTSkipUnless(
            ProcessInfo.processInfo.environment["SELFIEMIRROR_VALIDATE_PHOTO_LIBRARY"] == "1",
            "Run explicitly on the phone; this creates two test assets in Photos")
        let permission = await PHPhotoLibrary.requestAuthorization(for: .addOnly)
        XCTAssertTrue(permission == .authorized || permission == .limited)
        guard permission == .authorized || permission == .limited else { return }
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let image = UIGraphicsImageRenderer(size: CGSize(width: 240, height: 320)).image { context in
            UIColor.systemIndigo.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 240, height: 320))
            let text = "SelfieMirror\nExport test" as NSString
            text.draw(
                in: CGRect(x: 20, y: 120, width: 220, height: 100),
                withAttributes: [.foregroundColor: UIColor.white, .font: UIFont.systemFont(ofSize: 22)])
        }
        let repository = PhotoRepository(directory: root)
        let photo = try await repository.importPhoto(
            data: XCTUnwrap(image.jpegData(compressionQuality: 0.9)), name: "Export test")
        var document = ProjectDocument(photos: [photo])
        document.secondsPerPhoto = 0.3
        let video = try await repository.movie(document)
        defer { try? FileManager.default.removeItem(at: video.deletingLastPathComponent()) }
        try await PhotoLibraryWriter.save([video], frames: false)
        try await PhotoLibraryWriter.save([root.appendingPathComponent(photo.filename)], frames: true)
        print("PHOTO_LIBRARY_SAVE video=success image=success")
    }
}
