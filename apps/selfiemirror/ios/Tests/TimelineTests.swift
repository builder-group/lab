import UIKit
import XCTest

@testable import SelfieMirror

final class TimelineTests: XCTestCase {
    @MainActor func testFilmstripUsesOutputAspectAndLiveAlignedLayersInsideRail() async throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: directory) }
        let image = UIGraphicsImageRenderer(size: CGSize(width: 400, height: 600)).image { context in
            UIColor.green.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 400, height: 600))
        }
        try XCTUnwrap(image.pngData()).write(to: directory.appendingPathComponent("source.png"))
        var photo = MirrorPhoto(
            id: UUID(), filename: "source.png", name: "Source", width: 400, height: 600,
            circle: .init(x: 0.5, y: 0.5, radius: 0.2))
        photo.crop = .init(x: 0.1, y: 0.1, width: 0.8, height: 0.8)
        photo.rotation = 17
        let repository = PhotoRepository(directory: directory)
        let source = try await repository.sourceThumbnail(for: photo)
        XCTAssertLessThanOrEqual(max(source.size.width, source.size.height), 256)
        let target = MirrorCircle(x: 0.5, y: 0.55, radius: 0.08)
        let track = TimelineTrack()
        track.frame = CGRect(x: 0, y: 0, width: 320, height: 48)
        track.configure(photos: [photo], time: 0, duration: 0.6, repository: repository, target: target, format: .story)
        track.layoutIfNeeded()
        let rail = try XCTUnwrap(track.subviews.first)
        let clip = try XCTUnwrap(rail.subviews.first)
        clip.layoutIfNeeded()
        let tile = try XCTUnwrap(clip.subviews.first as? PhotoRenderingView)
        for _ in 0..<100 where tile.image == nil { try await Task.sleep(for: .milliseconds(5)) }
        XCTAssertTrue(tile.image === source)
        XCTAssertEqual(rail.frame, CGRect(x: 5, y: 3, width: 310, height: 42))
        XCTAssertTrue(rail.clipsToBounds)
        XCTAssertTrue(clip.clipsToBounds)
        XCTAssertGreaterThan(clip.subviews.count, 1)
        XCTAssertEqual(tile.bounds.width / tile.bounds.height, FrameFormat.story.aspectRatio, accuracy: 0.000001)
        XCTAssertEqual(tile.frame.minY, 0)
        XCTAssertEqual(tile.frame.maxY, clip.bounds.height)
        XCTAssertEqual(tile.photo, photo)
        XCTAssertEqual(tile.target, target)

        let renderFormat = UIGraphicsImageRendererFormat()
        renderFormat.scale = 1
        renderFormat.opaque = true
        let preview = UIGraphicsImageRenderer(size: tile.bounds.size, format: renderFormat).image {
            tile.layer.render(in: $0.cgContext)
        }
        let expected = PhotoRenderer.render(image: source, photo: photo, target: target, output: tile.bounds.size)
        // These pixels cover an uncovered output region and the aligned mirror's center.
        for point in [CGPoint(x: 1, y: 1), CGPoint(x: tile.bounds.midX, y: tile.bounds.height * target.y)] {
            let actual = try pixel(preview, at: point)
            let reference = try pixel(expected, at: point)
            for channel in 0..<3 { XCTAssertEqual(actual[channel], reference[channel], accuracy: 12) }
        }
        XCTAssertEqual(try pixel(preview, at: CGPoint(x: 1, y: 1))[1], 0, accuracy: 2)

        let moved = MirrorCircle(x: 0.7, y: 0.4, radius: 0.12)
        track.configure(
            photos: [photo], time: 0.2, duration: 0.6, repository: repository, target: moved, format: .square)
        clip.layoutIfNeeded()
        let updated = try XCTUnwrap(clip.subviews.first as? PhotoRenderingView)
        XCTAssertTrue(updated === tile)
        XCTAssertTrue(updated.image === source)
        XCTAssertEqual(updated.target, moved)
        XCTAssertEqual(updated.bounds.width / updated.bounds.height, 1, accuracy: 0.000001)
        track.configure(photos: [], time: 0, duration: 0, repository: repository)
    }

    @MainActor func testAccessibilityStepsPhotoBoundariesAndEmptyTrackCannotScrub() {
        let repository = PhotoRepository(directory: .temporaryDirectory)
        let photos = (0..<3).map { index in
            MirrorPhoto(
                id: UUID(), filename: "missing-\(index).jpg", name: "Photo \(index)", width: 400, height: 600,
                circle: .initialSource)
        }
        let track = TimelineTrack()
        track.frame = CGRect(x: 0, y: 0, width: 320, height: 48)
        var times: [Double] = []
        var ends = 0
        track.onScrub = { times.append($0) }
        track.onEnd = { ends += 1 }
        track.configure(photos: photos, time: 0.7, duration: 1.8, repository: repository)
        track.layoutIfNeeded()
        track.accessibilityIncrement()
        XCTAssertEqual(times.last ?? -1, 1.2, accuracy: 0.000001)
        track.accessibilityDecrement()
        XCTAssertEqual(times.last ?? -1, 0.6, accuracy: 0.000001)
        XCTAssertEqual(ends, 2)
        track.configure(photos: [], time: .nan, duration: .nan, repository: repository)
        XCTAssertFalse(track.isEnabled)
        XCTAssertEqual(track.accessibilityValue, "No photos")
        track.accessibilityIncrement()
        XCTAssertEqual(ends, 2)
    }

    private func pixel(_ image: UIImage, at point: CGPoint) throws -> [Double] {
        let cgImage = try XCTUnwrap(image.cgImage)
        var bytes = [UInt8](repeating: 0, count: cgImage.width * cgImage.height * 4)
        let context = try XCTUnwrap(
            CGContext(
                data: &bytes, width: cgImage.width, height: cgImage.height,
                bitsPerComponent: 8, bytesPerRow: cgImage.width * 4,
                space: CGColorSpaceCreateDeviceRGB(),
                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
        context.draw(cgImage, in: CGRect(x: 0, y: 0, width: cgImage.width, height: cgImage.height))
        let x = min(cgImage.width - 1, max(0, Int(point.x)))
        let y = min(cgImage.height - 1, max(0, Int(point.y)))
        let offset = (y * cgImage.width + x) * 4
        return (0..<4).map { Double(bytes[offset + $0]) }
    }
}
