import CoreGraphics
import Foundation

/// All edits refer back to the upright working image. Crops live in its rotated bounding box.
struct PhotoGeometry: Sendable {
    let originalSize: CGSize
    let orientedSize: CGSize
    let cropRect: CGRect
    let originalToOriented: CGAffineTransform

    init(photo: MirrorPhoto) {
        originalSize = photo.size
        let angle = (photo.rotation.isFinite ? photo.rotation : 0) * .pi / 180
        let cosine = cos(angle)
        let sine = sin(angle)
        let flip = photo.flipped ? -1.0 : 1.0
        let width = max(1, photo.width)
        let height = max(1, photo.height)
        orientedSize = CGSize(
            width: abs(cosine) * width + abs(sine) * height,
            height: abs(sine) * width + abs(cosine) * height)
        let a = cosine * flip
        let b = sine * flip
        let c = -sine
        let d = cosine
        originalToOriented = CGAffineTransform(
            a: a, b: b, c: c, d: d,
            tx: orientedSize.width / 2 - a * width / 2 - c * height / 2,
            ty: orientedSize.height / 2 - b * width / 2 - d * height / 2)
        let crop = photo.crop.clamped
        cropRect = CGRect(
            x: crop.x * orientedSize.width, y: crop.y * orientedSize.height,
            width: crop.width * orientedSize.width, height: crop.height * orientedSize.height)
    }

    var croppedSize: CGSize { cropRect.size }
    var originalToCrop: CGAffineTransform {
        originalToOriented.concatenating(CGAffineTransform(translationX: -cropRect.minX, y: -cropRect.minY))
    }

    /// Shrink without changing the proposed aspect until its four corners are inside the rotated image.
    /// Call with the gesture's original crop on every update so straightening is reversible.
    func coveredCrop(_ proposed: PhotoCrop) -> PhotoCrop {
        let proposed = proposed.clamped
        let width = proposed.width * orientedSize.width
        let height = proposed.height * orientedSize.height
        let inverse = originalToOriented.inverted()
        var center = CGPoint(
            x: (proposed.x + proposed.width / 2) * orientedSize.width,
            y: (proposed.y + proposed.height / 2) * orientedSize.height)
        func covered(_ scale: Double, about point: CGPoint) -> Bool {
            for dx in [-width * scale / 2, width * scale / 2] {
                for dy in [-height * scale / 2, height * scale / 2] {
                    let original = CGPoint(x: point.x + dx, y: point.y + dy).applying(inverse)
                    if original.x < -0.0000001 || original.x > originalSize.width + 0.0000001 || original.y < -0.0000001
                        || original.y > originalSize.height + 0.0000001
                    {
                        return false
                    }
                }
            }
            return true
        }
        let minimumScale = max(0.05 / proposed.width, 0.05 / proposed.height)
        if !covered(0, about: center) || !covered(minimumScale, about: center) {
            center = CGPoint(x: orientedSize.width / 2, y: orientedSize.height / 2)
        }
        if covered(1, about: center) {
            return PhotoCrop(
                x: (center.x - width / 2) / orientedSize.width,
                y: (center.y - height / 2) / orientedSize.height,
                width: proposed.width, height: proposed.height)
        }
        var lower = 0.0
        var upper = 1.0
        for _ in 0..<44 {
            let middle = (lower + upper) / 2
            if covered(middle, about: center) { lower = middle } else { upper = middle }
        }
        return PhotoCrop(
            x: (center.x - width * lower / 2) / orientedSize.width,
            y: (center.y - height * lower / 2) / orientedSize.height,
            width: proposed.width * lower, height: proposed.height * lower)
    }

    /// Preserve the same source region across quarter turns (and axis-aligned reflections).
    static func reorientedCrop(from oldPhoto: MirrorPhoto, to newPhoto: MirrorPhoto) -> PhotoCrop {
        let old = PhotoGeometry(photo: oldPhoto)
        let new = PhotoGeometry(photo: newPhoto)
        let mapping = old.originalToOriented.inverted().concatenating(new.originalToOriented)
        let mapped = old.cropRect.applying(mapping)
        let crop = PhotoCrop(
            x: mapped.minX / new.orientedSize.width, y: mapped.minY / new.orientedSize.height,
            width: mapped.width / new.orientedSize.width, height: mapped.height / new.orientedSize.height
        ).clamped
        let axisAligned =
            (abs(mapping.b) < 0.000001 && abs(mapping.c) < 0.000001)
            || (abs(mapping.a) < 0.000001 && abs(mapping.d) < 0.000001)
        return axisAligned ? crop : new.coveredCrop(crop)
    }

    func originalPoint(_ circle: MirrorCircle) -> CGPoint {
        CGPoint(x: circle.x * originalSize.width, y: circle.y * originalSize.height)
    }

    func sourceTransform(output: CGSize) -> CGAffineTransform {
        CGAffineTransform(scaleX: output.width / croppedSize.width, y: output.height / croppedSize.height)
    }

    func alignedTransform(source: MirrorCircle, target: MirrorCircle, output: CGSize) -> CGAffineTransform {
        let center = originalPoint(source).applying(originalToCrop)
        let scale = target.radius * output.width / max(0.001, source.radius * originalSize.width)
        return CGAffineTransform(
            a: scale, b: 0, c: 0, d: scale,
            tx: target.x * output.width - center.x * scale,
            ty: target.y * output.height - center.y * scale)
    }

    func displayCircle(_ circle: MirrorCircle, output: CGSize) -> MirrorCircle {
        let center = originalPoint(circle).applying(originalToCrop)
        return MirrorCircle(
            x: center.x / croppedSize.width, y: center.y / croppedSize.height,
            radius: circle.radius * originalSize.width / croppedSize.width)
    }

    func originalCircle(_ displayed: MirrorCircle, output: CGSize) -> MirrorCircle {
        let transform = originalToCrop.concatenating(sourceTransform(output: output))
        let point = CGPoint(x: displayed.x * output.width, y: displayed.y * output.height).applying(
            transform.inverted())
        return Alignment.sourceClamped(
            MirrorCircle(
                x: point.x / originalSize.width, y: point.y / originalSize.height,
                radius: displayed.radius * croppedSize.width / originalSize.width))
    }
}
