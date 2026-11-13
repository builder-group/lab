import CoreGraphics
import Foundation

struct MirrorCircle: Codable, Equatable, Sendable {
    var x: Double
    var y: Double
    // Radius is relative to image width, so it stays circular in every aspect ratio
    var radius: Double

    static let initialSource = MirrorCircle(x: 0.5, y: 0.55, radius: 0.28)
    static let initialTarget = MirrorCircle(x: 0.5, y: 0.55, radius: 0.32)
}

enum FrameFormat: String, Codable, CaseIterable, Identifiable, Sendable {
    case story, portrait, square

    var id: String { rawValue }
    var label: String {
        switch self {
        case .story: return "9:16"
        case .portrait: return "4:5"
        case .square: return "1:1"
        }
    }
    var size: CGSize {
        switch self {
        case .story: return CGSize(width: 1080, height: 1920)
        case .portrait: return CGSize(width: 1080, height: 1350)
        case .square: return CGSize(width: 1080, height: 1080)
        }
    }
    var aspectRatio: Double { size.width / size.height }
}

enum Alignment {
    static func fittedRect(image: CGSize, inside container: CGSize) -> CGRect {
        guard image.width > 0, image.height > 0 else { return .zero }
        let scale = min(container.width / image.width, container.height / image.height)
        let size = CGSize(width: image.width * scale, height: image.height * scale)
        return CGRect(
            x: (container.width - size.width) / 2,
            y: (container.height - size.height) / 2,
            width: size.width, height: size.height)
    }

    static func imageRect(
        image: CGSize, source: MirrorCircle,
        target: MirrorCircle, output: CGSize
    ) -> CGRect {
        guard image.width > 0, image.height > 0, source.radius > 0 else { return .zero }
        let scale = target.radius * output.width / (source.radius * image.width)
        return CGRect(
            x: target.x * output.width - source.x * image.width * scale,
            y: target.y * output.height - source.y * image.height * scale,
            width: image.width * scale, height: image.height * scale)
    }

    static func targetClamped(_ circle: MirrorCircle, aspectRatio: Double) -> MirrorCircle {
        let r = min(0.46, max(0.025, circle.radius))
        let ry = r * aspectRatio
        return MirrorCircle(
            x: min(1 - r, max(r, circle.x)),
            y: min(1 - ry, max(ry, circle.y)), radius: r)
    }
}

extension Alignment {
    static let mirrorBoxPadding = 1.18

    static func sourceClamped(_ circle: MirrorCircle) -> MirrorCircle {
        MirrorCircle(
            x: min(1, max(0, circle.x)), y: min(1, max(0, circle.y)), radius: min(0.75, max(0.025, circle.radius)))
    }

    static func box(for photo: MirrorPhoto) -> MirrorBox {
        let r = photo.circle.radius * photo.width * mirrorBoxPadding
        return MirrorBox(
            x1: max(0, photo.circle.x * photo.width - r), y1: max(0, photo.circle.y * photo.height - r),
            x2: min(photo.width, photo.circle.x * photo.width + r),
            y2: min(photo.height, photo.circle.y * photo.height + r))
    }

    static func filledTarget(photos: [MirrorPhoto], format: FrameFormat) -> MirrorCircle {
        let output = format.size
        var radius = 0.025
        for photo in photos where photo.included {
            let geometry = PhotoGeometry(photo: photo)
            let center = geometry.originalPoint(photo.circle).applying(geometry.originalToCrop)
            // Find the scale that keeps every output corner inside both the crop and the source image.
            // Cropping never changes the circle's size in source pixels.
            let inverse = geometry.originalToCrop.inverted()
            let sourceCenter = geometry.originalPoint(photo.circle)
            for x in [-output.width / 2, output.width / 2] {
                for y in [-output.height / 2, output.height / 2] {
                    let dx = x
                    let dy = y
                    let cropX = abs(dx) / max(0.001, dx < 0 ? center.x : geometry.croppedSize.width - center.x)
                    let cropY = abs(dy) / max(0.001, dy < 0 ? center.y : geometry.croppedSize.height - center.y)
                    let originalOffset = CGSize(width: dx, height: dy).applying(inverse)
                    let imageX =
                        abs(originalOffset.width)
                        / max(0.001, originalOffset.width < 0 ? sourceCenter.x : photo.width - sourceCenter.x)
                    let imageY =
                        abs(originalOffset.height)
                        / max(0.001, originalOffset.height < 0 ? sourceCenter.y : photo.height - sourceCenter.y)
                    let scale = max(cropX, cropY, imageX, imageY)
                    radius = max(radius, photo.circle.radius * photo.width * scale / output.width)
                }
            }
        }
        return targetClamped(
            MirrorCircle(x: 0.5, y: 0.5, radius: photos.filter(\.included).isEmpty ? 0.34 : radius),
            aspectRatio: format.aspectRatio)
    }
}
