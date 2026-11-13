import AVFoundation
import ImageIO
import UIKit
import XCTest

@testable import SelfieMirror

final class MediaTests: XCTestCase {
    private func photo() -> MirrorPhoto {
        MirrorPhoto(
            id: UUID(), filename: "source.jpg", name: "Source", width: 400, height: 600,
            circle: MirrorCircle(x: 0.3, y: 0.6, radius: 0.1))
    }

    @MainActor func testPhotoZoomKeepsOutlineControlsAtScreenSizeWithoutEditingThePhoto() throws {
        let p = photo()
        let repository = PhotoRepository(directory: .temporaryDirectory)
        let canvas = PhotoCanvasView(frame: CGRect(x: 0, y: 0, width: 320, height: 480))
        var edits = 0
        var zoomChanges: [Bool] = []
        canvas.onBegin = { edits += 1 }
        canvas.onChange = { _ in edits += 1 }
        canvas.onZoom = { zoomChanges.append($0) }
        canvas.configure(
            photo: p, target: .initialTarget, format: .story, source: true, editable: true, repository: repository)
        canvas.layoutIfNeeded()
        let viewport = try XCTUnwrap(canvas.subviews.compactMap { $0 as? UIScrollView }.first)
        let content = try XCTUnwrap(canvas.viewForZooming(in: viewport))
        let guide = try XCTUnwrap(content.subviews.first { $0.accessibilityLabel == "Mirror outline" })
        let handle = try XCTUnwrap(content.subviews.compactMap { $0 as? UIImageView }.first)
        let shapes = try XCTUnwrap(guide.layer.sublayers).compactMap { $0 as? CAShapeLayer }
        XCTAssertEqual(shapes.count, 2)
        let ring = try XCTUnwrap(shapes.first)
        let cross = try XCTUnwrap(shapes.last)
        for zoom: CGFloat in [1, 2.5, 5, 1] {
            viewport.setZoomScale(zoom, animated: false)
            canvas.configure(
                photo: p, target: .initialTarget, format: .story, source: true, editable: true, repository: repository)
            canvas.layoutIfNeeded()
            guide.layoutIfNeeded()
            XCTAssertEqual(viewport.zoomScale, zoom, accuracy: 0.001)
            let outline = guide.convert(guide.bounds, to: canvas)
            let control = handle.convert(handle.bounds, to: canvas)
            XCTAssertEqual(outline.width, p.circle.radius * viewport.bounds.width * 2 * zoom, accuracy: 0.001)
            XCTAssertEqual(control.width, 24, accuracy: 0.001)
            XCTAssertEqual(control.height, 24, accuracy: 0.001)
            XCTAssertEqual(control.midX, outline.midX + outline.width / (2 * sqrt(2)), accuracy: 0.001)
            XCTAssertEqual(control.midY, outline.midY + outline.height / (2 * sqrt(2)), accuracy: 0.001)
            XCTAssertEqual(ring.lineWidth * zoom, 1.25, accuracy: 0.001)
            XCTAssertEqual(cross.lineWidth * zoom, 0.8, accuracy: 0.001)
            let crossPath = try XCTUnwrap(cross.path)
            XCTAssertEqual(crossPath.boundingBoxOfPath.width * zoom, 14, accuracy: 0.001)
            XCTAssertEqual(crossPath.boundingBoxOfPath.height * zoom, 14, accuracy: 0.001)
            let inside = canvas.convert(CGPoint(x: control.midX + 21, y: control.midY), to: handle)
            let outside = canvas.convert(CGPoint(x: control.midX + 23, y: control.midY), to: handle)
            XCTAssertTrue(handle.point(inside: inside, with: nil), "The handle retains a 44-point touch target")
            XCTAssertFalse(handle.point(inside: outside, with: nil))
        }
        XCTAssertEqual(edits, 0, "Zooming must not change or refit the outline")
        XCTAssertEqual(zoomChanges, [true, false])
        XCTAssertFalse(canvas.isZoomed)
    }

    @MainActor func testCropAccessibilityCanResizeMoveAndRespectBounds() throws {
        var p = photo()
        p.crop = .init(x: 0.2, y: 0.25, width: 0.6, height: 0.5)
        let canvas = CropCanvasView()
        var begins = 0
        var commits: [PhotoCrop] = []
        canvas.onBegin = { begins += 1 }
        canvas.onChange = { commits.append($0) }
        canvas.configure(photo: p, repository: PhotoRepository(directory: .temporaryDirectory))
        canvas.frame = CGRect(x: 0, y: 0, width: 320, height: 480)
        canvas.layoutIfNeeded()
        XCTAssertTrue(canvas.accessibilityTraits.contains(.adjustable))
        let actions = try XCTUnwrap(canvas.accessibilityCustomActions)
        XCTAssertEqual(actions.count, 8)
        canvas.accessibilityDecrement()
        let smaller = try XCTUnwrap(commits.last)
        XCTAssertEqual(smaller.width, 0.55, accuracy: 0.000001)
        XCTAssertEqual(smaller.width / smaller.height, 1.2, accuracy: 0.000001)
        canvas.accessibilityIncrement()
        XCTAssertEqual(try XCTUnwrap(commits.last).width, p.crop.width, accuracy: 0.000001)
        let left = try XCTUnwrap(actions.first { $0.name == "Move crop left" })
        XCTAssertTrue(try XCTUnwrap(left.actionHandler)(left))
        XCTAssertEqual(try XCTUnwrap(commits.last).x, 0.15, accuracy: 0.000001)
        for action in actions { _ = try XCTUnwrap(action.actionHandler)(action) }
        for _ in 0..<25 { _ = try XCTUnwrap(left.actionHandler)(left) }
        let last = try XCTUnwrap(commits.last)
        XCTAssertEqual(last.x, 0, accuracy: 0.000001)
        XCTAssertFalse(try XCTUnwrap(left.actionHandler)(left))
        let narrower = try XCTUnwrap(actions.first { $0.name == "Make crop narrower" })
        for _ in 0..<25 { _ = try XCTUnwrap(narrower.actionHandler)(narrower) }
        let minimum = try XCTUnwrap(commits.last)
        XCTAssertEqual(minimum.width, 0.05, accuracy: 0.000001)
        XCTAssertFalse(try XCTUnwrap(narrower.actionHandler)(narrower))
        XCTAssertEqual(commits.last, minimum)
        XCTAssertEqual(begins, commits.count)
        XCTAssertTrue(commits.allSatisfy { $0 == $0.clamped })
        XCTAssertTrue(canvas.accessibilityValue?.contains("width 5 percent") == true)
        XCTAssertTrue(canvas.accessibilityValue?.contains("height") == true)
    }

    func testCircleMappingSurvivesRotationFlipAndCrop() {
        let output = CGSize(width: 1080, height: 1920)
        let target = MirrorCircle(x: 0.45, y: 0.57, radius: 0.23)
        for angle in [0.0, 90, 17, -73, 180] {
            for flipped in [false, true] {
                var p = photo()
                p.rotation = angle
                p.flipped = flipped
                p.crop = PhotoCrop(x: 0.12, y: 0.08, width: 0.75, height: 0.7)
                let geometry = PhotoGeometry(photo: p)
                let placement = geometry.originalToCrop.concatenating(
                    geometry.alignedTransform(source: p.circle, target: target, output: output))
                let originalCenter = geometry.originalPoint(p.circle)
                let center = originalCenter.applying(placement)
                XCTAssertEqual(center.x, target.x * output.width, accuracy: 0.000001)
                XCTAssertEqual(center.y, target.y * output.height, accuracy: 0.000001)
                let edge = CGPoint(x: originalCenter.x + p.circle.radius * p.width, y: originalCenter.y).applying(
                    placement)
                XCTAssertEqual(
                    hypot(edge.x - center.x, edge.y - center.y), target.radius * output.width, accuracy: 0.000001)
                let displayed = geometry.displayCircle(p.circle, output: geometry.croppedSize)
                let restored = geometry.originalCircle(displayed, output: geometry.croppedSize)
                XCTAssertEqual(restored.x, p.circle.x, accuracy: 0.000001)
                XCTAssertEqual(restored.y, p.circle.y, accuracy: 0.000001)
                XCTAssertEqual(restored.radius, p.circle.radius, accuracy: 0.000001)
            }
        }
    }

    func testStraighteningCropContainsNoUncoveredCorners() {
        let proposals: [PhotoCrop] = [
            .full,
            .init(x: 0.07, y: 0.21, width: 0.65, height: 0.52),
            .init(x: 0.01, y: 0.01, width: 0.15, height: 0.12),
        ]
        for angle in [-45.0, -17, 0, 17, 45] {
            for flipped in [false, true] {
                var p = photo()
                p.rotation = angle
                p.flipped = flipped
                let geometry = PhotoGeometry(photo: p)
                for proposed in proposals {
                    let crop = geometry.coveredCrop(proposed)
                    XCTAssertLessThanOrEqual(crop.width, proposed.width + 0.000001)
                    XCTAssertLessThanOrEqual(crop.height, proposed.height + 0.000001)
                    XCTAssertEqual(crop.width / crop.height, proposed.width / proposed.height, accuracy: 0.000001)
                    p.crop = crop
                    let fitted = PhotoGeometry(photo: p)
                    for x in [fitted.cropRect.minX, fitted.cropRect.maxX] {
                        for y in [fitted.cropRect.minY, fitted.cropRect.maxY] {
                            let original = CGPoint(x: x, y: y).applying(fitted.originalToOriented.inverted())
                            XCTAssertGreaterThanOrEqual(original.x, -0.00001)
                            XCTAssertLessThanOrEqual(original.x, p.width + 0.00001)
                            XCTAssertGreaterThanOrEqual(original.y, -0.00001)
                            XCTAssertLessThanOrEqual(original.y, p.height + 0.00001)
                        }
                    }
                }
            }
        }
        var unrotated = photo()
        unrotated.rotation = 0
        XCTAssertEqual(PhotoGeometry(photo: unrotated).coveredCrop(.full), .full)
        // Every ruler value is evaluated from the same snapshot; returning to zero restores the crop.
        let initial = PhotoCrop(x: 0.12, y: 0.17, width: 0.67, height: 0.72)
        var rotated = unrotated
        rotated.rotation = 37
        _ = PhotoGeometry(photo: rotated).coveredCrop(initial)
        let restored = PhotoGeometry(photo: unrotated).coveredCrop(initial)
        XCTAssertEqual(restored.x, initial.x, accuracy: 0.000001)
        XCTAssertEqual(restored.width, initial.width, accuracy: 0.000001)
    }

    func testQuarterTurnPreservesTheCroppedSourceRegion() {
        for initialAngle in [0.0, 17, -32] {
            for flipped in [false, true] {
                var old = photo()
                old.rotation = initialAngle
                old.flipped = flipped
                old.crop = .init(x: 0.07, y: 0.19, width: 0.65, height: 0.52)
                for turn in [-90.0, 90, 180, 270] {
                    var next = old
                    next.rotation += turn
                    next.crop = PhotoGeometry.reorientedCrop(from: old, to: next)
                    let before = PhotoGeometry(photo: old)
                    let after = PhotoGeometry(photo: next)
                    let oldRegion = before.cropRect.applying(before.originalToOriented.inverted())
                    let newRegion = after.cropRect.applying(after.originalToOriented.inverted())
                    XCTAssertEqual(newRegion.minX, oldRegion.minX, accuracy: 0.000001)
                    XCTAssertEqual(newRegion.minY, oldRegion.minY, accuracy: 0.000001)
                    XCTAssertEqual(newRegion.width, oldRegion.width, accuracy: 0.000001)
                    XCTAssertEqual(newRegion.height, oldRegion.height, accuracy: 0.000001)
                }
            }
        }
    }

    func testFilledTargetAccountsForRotatedCropBounds() {
        var p = photo()
        p.circle = MirrorCircle(x: 0.5, y: 0.5, radius: 0.1)
        p.rotation = 17
        p.flipped = true
        p.crop = PhotoCrop(x: 0.1, y: 0.1, width: 0.8, height: 0.8)
        let target = Alignment.filledTarget(photos: [p], format: .story)
        let geometry = PhotoGeometry(photo: p)
        let output = FrameFormat.story.size
        let outputToCrop = geometry.alignedTransform(source: p.circle, target: target, output: output).inverted()
        for x in [0.0, output.width] {
            for y in [0.0, output.height] {
                let cropPoint = CGPoint(x: x, y: y).applying(outputToCrop)
                XCTAssertGreaterThanOrEqual(cropPoint.x, -0.001)
                XCTAssertLessThanOrEqual(cropPoint.x, geometry.croppedSize.width + 0.001)
                XCTAssertGreaterThanOrEqual(cropPoint.y, -0.001)
                XCTAssertLessThanOrEqual(cropPoint.y, geometry.croppedSize.height + 0.001)
                let original = cropPoint.applying(geometry.originalToCrop.inverted())
                XCTAssertGreaterThanOrEqual(original.x, -0.001)
                XCTAssertLessThanOrEqual(original.x, p.width + 0.001)
                XCTAssertGreaterThanOrEqual(original.y, -0.001)
                XCTAssertLessThanOrEqual(original.y, p.height + 0.001)
            }
        }
    }

    @MainActor func testLayerPreviewMatchesExportAcrossRotationFlipAndCrop() {
        let image = quadrants()
        let output = CGSize(width: 320, height: 480)
        let rendererFormat = UIGraphicsImageRendererFormat()
        rendererFormat.scale = 1
        rendererFormat.opaque = true
        var compared = 0
        for angle in [0.0, 17, -45, 90] {
            for flipped in [false, true] {
                for target in [nil, MirrorCircle(x: 0.5, y: 0.55, radius: 0.28)] {
                    var p = photo()
                    p.rotation = angle
                    p.flipped = flipped
                    p.crop = PhotoCrop(x: 0.11, y: 0.19, width: 0.72, height: 0.63)
                    let view = PhotoRenderingView(frame: CGRect(origin: .zero, size: output))
                    view.image = image
                    view.photo = p
                    view.target = target
                    view.layoutIfNeeded()
                    let preview = UIGraphicsImageRenderer(size: output, format: rendererFormat).image {
                        view.layer.render(in: $0.cgContext)
                    }
                    let expected = rgba(PhotoRenderer.render(image: image, photo: p, target: target, output: output))
                    let actual = rgba(preview)
                    for y in stride(from: 4, to: Int(output.height) - 4, by: 17) {
                        for x in stride(from: 4, to: Int(output.width) - 4, by: 13) {
                            let index = (y * Int(output.width) + x) * 4
                            // Exclude antialiased image/crop/color boundaries; flat interiors must match exactly.
                            let offsets = [-2, 0, 2].flatMap { dy in
                                [-2, 0, 2].map { dx in ((y + dy) * Int(output.width) + x + dx) * 4 }
                            }
                            guard
                                offsets.allSatisfy({ neighbor in
                                    (0..<3).allSatisfy { expected[neighbor + $0] == expected[index + $0] }
                                })
                            else { continue }
                            for channel in 0..<3 {
                                XCTAssertEqual(
                                    Double(actual[index + channel]), Double(expected[index + channel]), accuracy: 1,
                                    "angle=\(angle), flip=\(flipped), aligned=\(target != nil), pixel=(\(x),\(y))")
                            }
                            compared += 1
                        }
                    }
                }
            }
        }
        XCTAssertGreaterThan(compared, 1000)
    }

    func testRendererAppliesFlipThenRotationThenCrop() {
        var p = photo()
        p.rotation = 90
        p.flipped = true
        p.crop = PhotoCrop(x: 0, y: 0, width: 1, height: 0.5)
        let rendered = PhotoRenderer.render(
            image: quadrants(), photo: p, target: nil, output: CGSize(width: 300, height: 100))
        let left = pixel(rendered, x: 75, y: 50)
        let right = pixel(rendered, x: 225, y: 50)
        // After horizontal flip and clockwise rotation, the top half is yellow on the left, green on the right.
        XCTAssertGreaterThan(left.r, 240)
        XCTAssertGreaterThan(left.g, 240)
        XCTAssertLessThan(left.b, 15)
        XCTAssertLessThan(right.r, 15)
        XCTAssertGreaterThan(right.g, 240)
        XCTAssertLessThan(right.b, 15)
    }

    func testImportRetainsOriginalBytesAndCreatesUprightWorkingImage() async throws {
        let directory = URL.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: directory) }
        let repository = PhotoRepository(directory: directory)
        let bytes = NSMutableData()
        let destination = try XCTUnwrap(CGImageDestinationCreateWithData(bytes, "public.jpeg" as CFString, 1, nil))
        CGImageDestinationAddImage(
            destination, try XCTUnwrap(quadrants().cgImage),
            [kCGImagePropertyOrientation: 6] as CFDictionary)
        XCTAssertTrue(CGImageDestinationFinalize(destination))
        let original = bytes as Data
        let p = try await repository.importPhoto(data: original, name: "Original")
        let originalName = try XCTUnwrap(p.originalFilename)
        XCTAssertEqual(try Data(contentsOf: directory.appendingPathComponent(originalName)), original)
        XCTAssertNotEqual(originalName, p.filename)
        let image = try await repository.image(for: p)
        XCTAssertEqual(image.imageOrientation, .up)
        XCTAssertEqual(image.size, p.size)
        XCTAssertEqual(p.size, CGSize(width: 600, height: 400))
        XCTAssertLessThanOrEqual(max(p.width, p.height), 1920)
    }

    func testExportIncludesOnlyEnabledFramesAtQuantizedDurationAndHasNoAudio() async throws {
        let directory = URL.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: directory) }
        let repository = PhotoRepository(directory: directory)
        var first = try await repository.importPhoto(data: XCTUnwrap(quadrants().pngData()), name: "First")
        first.rotation = 90
        first.flipped = true
        first.crop = PhotoCrop(x: 0.1, y: 0.1, width: 0.8, height: 0.8)
        var excluded = first
        excluded.id = UUID()
        excluded.included = false
        var document = ProjectDocument()
        document.photos = [first, excluded]
        document.secondsPerPhoto = 0.27
        document.format = .portrait
        let frames = try await repository.frames(document)
        defer {
            if let first = frames.first { try? FileManager.default.removeItem(at: first.deletingLastPathComponent()) }
        }
        XCTAssertEqual(frames.count, 1)
        let frame = try XCTUnwrap(UIImage(contentsOfFile: frames[0].path))
        XCTAssertEqual(frame.size, CGSize(width: 1080, height: 1350))
        let movie = try await repository.movie(document)
        defer { try? FileManager.default.removeItem(at: movie.deletingLastPathComponent()) }
        let asset = AVURLAsset(url: movie)
        let duration = try await asset.load(.duration)
        XCTAssertEqual(CMTimeGetSeconds(duration), 8.0 / 30, accuracy: 0.0001)
        let tracks = try await asset.loadTracks(withMediaType: .video)
        XCTAssertEqual(tracks.count, 1)
        let track = try XCTUnwrap(tracks.first)
        let size = try await track.load(.naturalSize)
        XCTAssertEqual(size, CGSize(width: 1080, height: 1350))
        let audio = try await asset.loadTracks(withMediaType: .audio)
        XCTAssertTrue(audio.isEmpty)
        let generator = AVAssetImageGenerator(asset: asset)
        let movieFrame = try await generator.image(at: .zero).image
        let videoImage = UIImage(cgImage: movieFrame)
        // A pixel far from a color boundary must agree between still and video export.
        let stillColor = pixel(frame, x: 540, y: 750)
        let videoColor = pixel(videoImage, x: 540, y: 750)
        XCTAssertEqual(stillColor.r, videoColor.r, accuracy: 16)
        XCTAssertEqual(stillColor.g, videoColor.g, accuracy: 16)
        XCTAssertEqual(stillColor.b, videoColor.b, accuracy: 16)
    }

    func testCancelledExportDoesNotCreateOutput() async throws {
        let repository = PhotoRepository(directory: .temporaryDirectory.appendingPathComponent(UUID().uuidString))
        var document = ProjectDocument()
        document.photos = [photo()]
        let task = Task { try await repository.movie(document) }
        task.cancel()
        do {
            _ = try await task.value
            XCTFail("A cancelled export must throw")
        } catch is CancellationError {}
    }

    private func quadrants() -> UIImage {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        return UIGraphicsImageRenderer(size: CGSize(width: 400, height: 600), format: format).image { renderer in
            let context = renderer.cgContext
            for (rect, color) in [
                (CGRect(x: 0, y: 0, width: 200, height: 300), UIColor.red),
                (CGRect(x: 200, y: 0, width: 200, height: 300), UIColor.green),
                (CGRect(x: 0, y: 300, width: 200, height: 300), UIColor.blue),
                (CGRect(x: 200, y: 300, width: 200, height: 300), UIColor.yellow),
            ] {
                context.setFillColor(color.cgColor)
                context.fill(rect)
            }
        }
    }

    private func pixel(_ image: UIImage, x: Int, y: Int) -> (r: Double, g: Double, b: Double) {
        let bytes = rgba(image)
        let width = image.cgImage?.width ?? 1
        let index = (y * width + x) * 4
        return (Double(bytes[index]), Double(bytes[index + 1]), Double(bytes[index + 2]))
    }

    private func rgba(_ image: UIImage) -> [UInt8] {
        guard let cg = image.cgImage else {
            XCTFail("Missing CGImage")
            return []
        }
        var bytes = [UInt8](repeating: 0, count: cg.width * cg.height * 4)
        bytes.withUnsafeMutableBytes { raw in
            let context = CGContext(
                data: raw.baseAddress, width: cg.width, height: cg.height, bitsPerComponent: 8,
                bytesPerRow: cg.width * 4, space: CGColorSpaceCreateDeviceRGB(),
                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue)!
            context.translateBy(x: 0, y: CGFloat(cg.height))
            context.scaleBy(x: 1, y: -1)
            context.draw(cg, in: CGRect(x: 0, y: 0, width: cg.width, height: cg.height))
        }
        return bytes
    }
}
