import AVFoundation
import XCTest

@testable import SelfieMirror

final class DetectionTests: XCTestCase {
    func testLocalMirrorDataset() async throws {
        guard let path = ProcessInfo.processInfo.environment["SELFIEMIRROR_MIRROR_SAMPLES"] else {
            throw XCTSkip("Set TEST_RUNNER_SELFIEMIRROR_MIRROR_SAMPLES to a local sample manifest")
        }
        let samples = try JSONDecoder().decode(
            [LocalMirrorSample].self, from: Data(contentsOf: URL(fileURLWithPath: path)))
        XCTAssertFalse(samples.isEmpty)
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let repository = PhotoRepository(directory: root)
        let detector = SAMDetector()
        var positives = 0
        var accurate = 0
        for sample in samples {
            var photo = try await repository.importPhoto(
                data: Data(contentsOf: URL(fileURLWithPath: sample.path)), name: sample.name)
            let url = root.appendingPathComponent(photo.filename)
            for guide in sample.guides {
                photo.circle = guide
                if sample.reference != nil { positives += 1 }
                do {
                    let result = try await detector.detect(photo, at: url, box: nil)
                    guard let reference = sample.reference else {
                        XCTFail("Accepted a circle without a mirror: \(sample.name)")
                        continue
                    }
                    let centerError =
                        hypot(
                            result.circle.x - reference.x,
                            (result.circle.y - reference.y) * photo.height / photo.width) / reference.radius
                    let radiusError = abs(result.circle.radius - reference.radius) / reference.radius
                    let error = centerError + radiusError
                    if error <= 0.15 { accurate += 1 }
                    XCTAssertLessThan(error, 0.4, "Large snap error: \(sample.name)")
                    print("MIRROR_SAMPLE \(sample.name) error=\(error) circle=\(result.circle)")
                } catch ProjectError.noCircle {
                    print("MIRROR_SAMPLE \(sample.name) kept-manual")
                }
            }
        }
        XCTAssertGreaterThan(positives, 0)
        XCTAssertGreaterThanOrEqual(accurate, Int(ceil(Double(positives) * 0.8)))
        print("MIRROR_DATASET accurate=\(accurate)/\(positives)")
        await detector.releaseResources()
    }

    func testBundledModelRefinesProvidedPhotosAndReusesEmbedding() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let repository = PhotoRepository(directory: root)
        let detector = SAMDetector()
        let samples: [(String, MirrorBox, MirrorCircle)] = [
            ("DDMoAORSN6S", .init(x1: 14, y1: 57, x2: 99, y2: 143), .init(x: 0.521, y: 0.529, radius: 0.336)),
            ("DIBFD3nJgy7", .init(x1: 19, y1: 61, x2: 79, y2: 126), .init(x: 0.420, y: 0.503, radius: 0.290)),
            ("DTDJeWWE-cG", .init(x1: 33, y1: 77, x2: 81, y2: 125), .init(x: 0.514, y: 0.531, radius: 0.165)),
            ("DdU9mqcJ3Zb", .init(x1: 16, y1: 78, x2: 95, y2: 157), .init(x: 0.480, y: 0.628, radius: 0.276)),
        ]
        for (name, box, reference) in samples {
            let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: name, withExtension: "png"))
            var photo = try await repository.importPhoto(data: Data(contentsOf: url), name: name)
            let source = root.appendingPathComponent(photo.filename)
            let result = try await detector.detect(photo, at: source, box: box)
            XCTAssertEqual(result.circle.x, reference.x, accuracy: 0.09)
            XCTAssertEqual(result.circle.y, reference.y, accuracy: 0.09)
            XCTAssertEqual(result.circle.radius, reference.radius, accuracy: 0.09)
            photo.circle = result.circle
            let cached = try await detector.detect(photo, at: source, box: box)
            XCTAssertEqual(cached.circle, result.circle)
            XCTAssertEqual(cached.timing.encoderMs, 0)
            print(
                "SAM_CHECK \(name) cold=\(result.timing.encoderMs)ms cachedDecode=\(cached.timing.decoderMs)ms fit=\(cached.timing.fitMs)ms \(result.circle)"
            )
        }
    }
}

private struct LocalMirrorSample: Decodable {
    var name: String
    var path: String
    var reference: MirrorCircle?
    var guides: [MirrorCircle]
}

final class MaskCircleFitterTests: XCTestCase {
    func testReflectionHolesDoNotChangeTheOuterRim() throws {
        let solid = mask { x, y in hypot(x - 60, y - 80) <= 35 }
        let reflection = mask { x, y in
            hypot(x - 60, y - 80) <= 35 && hypot(x - 55, y - 72) > 13 && hypot(x - 70, y - 86) > 8
        }
        let box = MirrorBox(x1: 15, y1: 35, x2: 105, y2: 125)
        let a = try XCTUnwrap(MaskCircleFitter.fit(mask: solid, width: 120, height: 160, box: box))
        let b = try XCTUnwrap(MaskCircleFitter.fit(mask: reflection, width: 120, height: 160, box: box))
        XCTAssertEqual(a.x, b.x, accuracy: 0.001)
        XCTAssertEqual(a.y, b.y, accuracy: 0.001)
        XCTAssertEqual(a.radius, b.radius, accuracy: 0.001)
        XCTAssertEqual(b.x, 60, accuracy: 1)
        XCTAssertEqual(b.y, 80, accuracy: 1)
        XCTAssertEqual(b.radius, 35, accuracy: 1)
        XCTAssertTrue(b.isReliable)
        XCTAssertLessThanOrEqual(b.coverage, 1)
    }

    func testRimOnlyMaskAndPartlyOccludedMirrorFitTheSameCircle() throws {
        let ring = mask { x, y in (32...35).contains(hypot(x - 60, y - 80)) }
        let held = mask { x, y in
            hypot(x - 60, y - 80) <= 35 || (abs(x - 60) < 12 && y >= 100 && y < 145)
        }
        let box = MirrorBox(x1: 15, y1: 35, x2: 105, y2: 125)
        for pixels in [ring, held] {
            let circle = try XCTUnwrap(MaskCircleFitter.fit(mask: pixels, width: 120, height: 160, box: box))
            XCTAssertEqual(circle.x, 60, accuracy: 1.5)
            XCTAssertEqual(circle.y, 80, accuracy: 1.5)
            XCTAssertEqual(circle.radius, 35, accuracy: 1.5)
            XCTAssertTrue(circle.isReliable)
        }
    }

    func testEmptyAndRectangularMasksCannotPassAsMirrors() {
        let box = MirrorBox(x1: 15, y1: 35, x2: 105, y2: 125)
        let empty = [UInt8](repeating: 0, count: 120 * 160)
        XCTAssertNil(MaskCircleFitter.fit(mask: empty, width: 120, height: 160, box: box))
        let rectangle = mask { x, y in (30...90).contains(x) && (50...110).contains(y) }
        let fit = MaskCircleFitter.fit(mask: rectangle, width: 120, height: 160, box: box)
        XCTAssertNotEqual(fit?.isReliable, true)
    }

    func testGuideRejectsDistantCircularDistractorAndInvalidGeometry() {
        let pixels = mask { x, y in hypot(x - 85, y - 80) <= 22 }
        let box = MirrorBox(x1: 10, y1: 30, x2: 115, y2: 130)
        let guide = FittedCircle(x: 35, y: 80, radius: 32)
        let fit = MaskCircleFitter.fit(mask: pixels, width: 120, height: 160, box: box, guide: guide)
        XCTAssertNotEqual(fit?.isReliable, true)
        XCTAssertNil(MaskCircleFitter.fit(mask: pixels, width: Int.max, height: 3, box: box))
        XCTAssertNil(
            MaskCircleFitter.fit(
                mask: pixels, width: 120, height: 160, box: box,
                guide: FittedCircle(x: .nan, y: 80, radius: 32)))
    }

    private func mask(_ includes: (Double, Double) -> Bool) -> [UInt8] {
        (0..<(120 * 160)).map { includes(Double($0 % 120), Double($0 / 120)) ? 1 : 0 }
    }
}
