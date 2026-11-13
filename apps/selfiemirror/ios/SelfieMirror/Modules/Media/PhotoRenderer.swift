import UIKit

/// Preview and export use the same affine transforms and crop boundary.
enum PhotoRenderer {
    static func draw(image: UIImage, photo: MirrorPhoto, target: MirrorCircle?, output: CGSize, context: CGContext) {
        guard output.width > 0, output.height > 0 else { return }
        let geometry = PhotoGeometry(photo: photo)
        context.saveGState()
        context.setFillColor(UIColor.black.cgColor)
        context.fill(CGRect(origin: .zero, size: output))
        let placement =
            target.map { geometry.alignedTransform(source: photo.circle, target: $0, output: output) }
            ?? geometry.sourceTransform(output: output)
        context.concatenate(placement)
        context.clip(to: CGRect(origin: .zero, size: geometry.croppedSize))
        context.concatenate(geometry.originalToCrop)
        context.interpolationQuality = .high
        image.draw(in: CGRect(origin: .zero, size: photo.size))
        context.restoreGState()
    }

    static func render(image: UIImage, photo: MirrorPhoto, target: MirrorCircle?, output: CGSize) -> UIImage {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        return UIGraphicsImageRenderer(size: output, format: format).image {
            draw(image: image, photo: photo, target: target, output: output, context: $0.cgContext)
        }
    }
}

/// Interactive edits move GPU-backed image layers; raster rendering is reserved for export.
final class PhotoRenderingView: UIView {
    var image: UIImage? {
        didSet {
            guard image !== oldValue else { return }
            CATransaction.begin()
            CATransaction.setDisableActions(true)
            // PhotoRepository supplies upright decoded images, so no gesture-time image processing is needed.
            imageLayer.contents = image?.cgImage
            CATransaction.commit()
        }
    }
    var photo: MirrorPhoto? { didSet { if photo != oldValue { setNeedsLayout() } } }
    var target: MirrorCircle? { didSet { if target != oldValue { setNeedsLayout() } } }
    private let cropLayer = CALayer()
    private let imageLayer = CALayer()

    override init(frame: CGRect) {
        super.init(frame: frame)
        isOpaque = true
        backgroundColor = .black
        isUserInteractionEnabled = false
        layer.masksToBounds = true
        cropLayer.anchorPoint = .zero
        cropLayer.masksToBounds = true
        imageLayer.anchorPoint = .zero
        imageLayer.contentsGravity = .resize
        imageLayer.minificationFilter = .trilinear
        imageLayer.magnificationFilter = .linear
        layer.addSublayer(cropLayer)
        cropLayer.addSublayer(imageLayer)
    }
    required init?(coder: NSCoder) { nil }

    override func layoutSubviews() {
        super.layoutSubviews()
        guard let photo, bounds.width > 0, bounds.height > 0 else {
            cropLayer.isHidden = true
            return
        }
        let geometry = PhotoGeometry(photo: photo)
        let placement =
            target.map { geometry.alignedTransform(source: photo.circle, target: $0, output: bounds.size) }
            ?? geometry.sourceTransform(output: bounds.size)
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        cropLayer.isHidden = false
        cropLayer.bounds = CGRect(origin: .zero, size: geometry.croppedSize)
        cropLayer.position = .zero
        cropLayer.setAffineTransform(placement)
        imageLayer.bounds = CGRect(origin: .zero, size: photo.size)
        imageLayer.position = .zero
        imageLayer.setAffineTransform(geometry.originalToCrop)
        CATransaction.commit()
    }
}
