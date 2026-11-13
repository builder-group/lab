import SwiftUI
import UIKit

struct PhotoCanvas: UIViewRepresentable {
    var photo: MirrorPhoto
    var target: MirrorCircle
    var format: FrameFormat
    var source: Bool
    var editable = false
    var repository: PhotoRepository
    var onBegin: () -> Void = {}
    var onChange: (MirrorCircle) -> Void = { _ in }
    var onPreview: (MirrorCircle) -> Void = { _ in }
    var onZoom: (Bool) -> Void = { _ in }

    func makeUIView(context: Context) -> PhotoCanvasView { PhotoCanvasView(frame: .zero) }
    func updateUIView(_ view: PhotoCanvasView, context: Context) {
        view.configure(
            photo: photo, target: target, format: format, source: source, editable: editable, repository: repository)
        view.onBegin = onBegin
        view.onChange = onChange
        view.onPreview = onPreview
        view.onZoom = onZoom
    }
}

final class PhotoCanvasView: UIView, UIScrollViewDelegate, UIGestureRecognizerDelegate {
    var onBegin: () -> Void = {}
    var onChange: (MirrorCircle) -> Void = { _ in }
    var onPreview: (MirrorCircle) -> Void = { _ in }
    var onZoom: (Bool) -> Void = { _ in }
    private let scroll = UIScrollView()
    private let content = UIView()
    private let imageView = PhotoRenderingView(frame: .zero)
    private let guide = CircleGuideView()
    private let handle = TouchHandleView(image: UIImage(systemName: "arrow.up.left.and.arrow.down.right"))
    private var photo: MirrorPhoto?
    private var target = MirrorCircle.initialTarget
    private var format = FrameFormat.story
    private var source = true
    private var editable = false
    private var circle = MirrorCircle.initialSource
    private var initial = MirrorCircle.initialSource
    private var interacting = false
    private var loadedID: UUID?
    private var imageTask: Task<Void, Never>?
    private var lastZoomed = false
    private weak var pagingPan: UIPanGestureRecognizer?
    private let navigationPriority = UIPanGestureRecognizer()
    private weak var navigationPop: UIGestureRecognizer?
    private weak var navigationContentPop: UIGestureRecognizer?
    private weak var navigationController: UINavigationController?
    private lazy var move = UIPanGestureRecognizer(target: self, action: #selector(moveCircle(_:)))
    private lazy var resize = UIPanGestureRecognizer(target: self, action: #selector(resizeCircle(_:)))

    override init(frame: CGRect) {
        super.init(frame: frame)
        accessibilityIdentifier = "photo-canvas"
        navigationPriority.cancelsTouchesInView = false
        navigationPriority.delaysTouchesBegan = false
        navigationPriority.delegate = self
        addGestureRecognizer(navigationPriority)
        scroll.minimumZoomScale = 1
        scroll.maximumZoomScale = 5
        scroll.showsHorizontalScrollIndicator = false
        scroll.showsVerticalScrollIndicator = false
        scroll.delegate = self
        scroll.panGestureRecognizer.isEnabled = false
        scroll.bounces = false
        scroll.bouncesZoom = true
        scroll.accessibilityIdentifier = "photo-viewport"
        addSubview(scroll)
        scroll.addSubview(content)
        content.addSubview(imageView)
        imageView.isAccessibilityElement = true
        imageView.accessibilityTraits = .image
        imageView.accessibilityIdentifier = "photo-preview-image"
        content.backgroundColor = .black
        content.clipsToBounds = true
        content.addSubview(guide)
        content.addSubview(handle)
        guide.owner = self
        move.maximumNumberOfTouches = 1
        resize.maximumNumberOfTouches = 1
        move.delegate = self
        resize.delegate = self
        guide.addGestureRecognizer(move)
        handle.isUserInteractionEnabled = true
        handle.addGestureRecognizer(resize)
        handle.tintColor = .white
        handle.backgroundColor = UIColor.black.withAlphaComponent(0.55)
        handle.contentMode = .center
        handle.preferredSymbolConfiguration = UIImage.SymbolConfiguration(pointSize: 12, weight: .medium)
        handle.layer.borderColor = UIColor.white.cgColor
        handle.layer.borderWidth = 1
        handle.layer.cornerRadius = 12
        scroll.panGestureRecognizer.require(toFail: move)
        scroll.panGestureRecognizer.require(toFail: resize)
        let doubleTap = UITapGestureRecognizer(target: self, action: #selector(zoomPhoto(_:)))
        doubleTap.numberOfTapsRequired = 2
        scroll.addGestureRecognizer(doubleTap)
    }
    required init?(coder: NSCoder) { nil }

    func configure(
        photo: MirrorPhoto, target: MirrorCircle, format: FrameFormat, source: Bool, editable: Bool,
        repository: PhotoRepository
    ) {
        let changedPhoto = self.photo?.id != photo.id
        let reset =
            changedPhoto || self.source != source || self.format != format || self.photo?.crop != photo.crop
            || self.photo?.rotation != photo.rotation || self.photo?.flipped != photo.flipped
        if changedPhoto && interacting {
            move.isEnabled = false
            resize.isEnabled = false
            interacting = false
        }
        self.photo = photo
        self.target = target
        self.format = format
        self.source = source
        self.editable = editable
        imageView.accessibilityLabel = source ? "Photo" : "Video preview"
        imageView.accessibilityValue = photo.name
        guide.accessibilityLabel = source ? "Mirror outline" : "Mirror position"
        guide.accessibilityHint =
            source
            ? "Swipe up or down to resize the outline."
            : "Swipe up or down to resize the mirror in every photo."
        guide.accessibilityValue =
            source
            ? "\(photo.origin == .sam ? "Automatically fitted outline" : "Manual outline"), size \(Int((photo.circle.radius * 200).rounded())) percent"
            : "Size \(Int((target.radius * 200).rounded())) percent, applies to every photo"
        guide.isHidden = !editable
        handle.isHidden = !editable
        move.isEnabled = editable
        resize.isEnabled = editable
        if reset {
            scroll.setZoomScale(1, animated: false)
            setNeedsLayout()
        }
        if !interacting {
            circle =
                source ? PhotoGeometry(photo: photo).displayCircle(photo.circle, output: content.bounds.size) : target
        }
        if loadedID != photo.id {
            loadedID = photo.id
            imageTask?.cancel()
            imageView.image = nil
            let id = photo.id
            imageTask = Task { [weak self] in
                guard let image = try? await repository.image(for: photo), !Task.isCancelled, let self,
                    self.loadedID == id
                else { return }
                self.imageView.image = image
            }
        }
        render()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        guard let photo else { return }
        let fitted = Alignment.fittedRect(
            image: source ? PhotoGeometry(photo: photo).croppedSize : format.size, inside: bounds.size)
        if scroll.frame != fitted {
            scroll.setZoomScale(1, animated: false)
            scroll.frame = fitted
            content.frame = CGRect(origin: .zero, size: fitted.size)
            scroll.contentSize = fitted.size
        }
        render()
    }

    private func render() {
        guard let photo, content.bounds.width > 0 else { return }
        let size = content.bounds.size
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        imageView.frame = content.bounds
        imageView.photo = photo
        imageView.target = source ? nil : (editable ? circle : target)
        let radius = circle.radius * size.width
        guide.frame = CGRect(
            x: circle.x * size.width - radius, y: circle.y * size.height - radius, width: radius * 2, height: radius * 2
        )
        guide.active = interacting
        guide.setNeedsLayout()
        handle.bounds = CGRect(x: 0, y: 0, width: 24, height: 24)
        handle.center = CGPoint(
            x: circle.x * size.width + radius / sqrt(2), y: circle.y * size.height + radius / sqrt(2))
        CATransaction.commit()
    }

    @objc private func moveCircle(_ pan: UIPanGestureRecognizer) {
        if pan.state == .began {
            interacting = true
            initial = circle
            onBegin()
        }
        let translation = pan.translation(in: content)
        if pan.state == .changed || pan.state == .ended {
            circle = clamp(
                MirrorCircle(
                    x: initial.x + translation.x / max(1, content.bounds.width),
                    y: initial.y + translation.y / max(1, content.bounds.height), radius: initial.radius))
            render()
            if pan.state == .changed { onPreview(committedCircle()) }
        }
        finish(pan)
    }

    @objc private func resizeCircle(_ pan: UIPanGestureRecognizer) {
        if pan.state == .began {
            interacting = true
            initial = circle
            onBegin()
        }
        let translation = pan.translation(in: content)
        if pan.state == .changed || pan.state == .ended {
            circle = clamp(
                MirrorCircle(
                    x: initial.x, y: initial.y,
                    radius: initial.radius + (translation.x + translation.y)
                        / (2 * sqrt(2) * max(1, content.bounds.width))))
            render()
            if pan.state == .changed { onPreview(committedCircle()) }
        }
        finish(pan)
    }

    private func finish(_ pan: UIPanGestureRecognizer) {
        guard interacting else { return }
        if pan.state == .ended {
            interacting = false
            render()
            onChange(committedCircle())
        } else if pan.state == .cancelled || pan.state == .failed {
            circle = initial
            interacting = false
            render()
            // Balance onBegin even when another native gesture or a view change cancels this edit.
            onChange(committedCircle())
        }
    }

    func configurePagingPan(_ pan: UIPanGestureRecognizer) {
        pagingPan = pan
        updateNavigationGestures()
    }

    override func didMoveToWindow() {
        super.didMoveToWindow()
        updateNavigationGestures()
    }

    private func updateNavigationGestures() {
        navigationPop = nil
        navigationContentPop = nil
        navigationController = nil
        guard window != nil else { return }
        var responder: UIResponder? = self
        while let current = responder {
            if let controller = current as? UIViewController, let navigation = controller.navigationController {
                navigationController = navigation
                navigationPop = navigation.interactivePopGestureRecognizer
                if #available(iOS 26, *) { navigationContentPop = navigation.interactiveContentPopGestureRecognizer }
                break
            }
            responder = current.next
        }
    }

    func gestureRecognizer(
        _ gestureRecognizer: UIGestureRecognizer, shouldBeRequiredToFailBy otherGestureRecognizer: UIGestureRecognizer
    ) -> Bool {
        if gestureRecognizer === navigationPriority {
            guard let top = navigationController?.topViewController, isDescendant(of: top.view),
                bounds.contains(otherGestureRecognizer.location(in: self))
            else { return false }
            return otherGestureRecognizer === navigationPop || otherGestureRecognizer === navigationContentPop
        }
        // Arbitration only applies to touches in this canvas, never to a later navigation destination
        return (gestureRecognizer === move || gestureRecognizer === resize) && otherGestureRecognizer === pagingPan
    }

    func gestureRecognizer(
        _ gestureRecognizer: UIGestureRecognizer,
        shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer
    ) -> Bool {
        if gestureRecognizer === navigationPriority {
            return otherGestureRecognizer !== navigationPop && otherGestureRecognizer !== navigationContentPop
        }
        return otherGestureRecognizer === navigationPriority
            && gestureRecognizer !== navigationPop && gestureRecognizer !== navigationContentPop
    }

    override func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
        if gestureRecognizer === navigationPriority { return pagingPan != nil }
        guard gestureRecognizer === move || gestureRecognizer === resize else { return true }
        return editable && content.bounds.width > 0
    }
    private func committedCircle() -> MirrorCircle {
        guard source, let photo else { return circle }
        return PhotoGeometry(photo: photo).originalCircle(circle, output: content.bounds.size)
    }
    private func clamp(_ value: MirrorCircle) -> MirrorCircle {
        guard source, let photo else { return Alignment.targetClamped(value, aspectRatio: format.aspectRatio) }
        let geometry = PhotoGeometry(photo: photo)
        let original = geometry.originalCircle(value, output: content.bounds.size)
        return geometry.displayCircle(original, output: content.bounds.size)
    }
    func adjustRadius(_ delta: Double) {
        onBegin()
        circle = clamp(MirrorCircle(x: circle.x, y: circle.y, radius: circle.radius + delta))
        render()
        onChange(committedCircle())
    }
    var isZoomed: Bool { scroll.zoomScale > 1.01 }
    func resetZoom() { scroll.setZoomScale(1, animated: false) }
    func viewForZooming(in scrollView: UIScrollView) -> UIView? { content }
    func scrollViewDidZoom(_ scrollView: UIScrollView) {
        // Keep editing controls at their screen size while their positions follow the photo
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        let inverseScale = 1 / scrollView.zoomScale
        handle.transform = CGAffineTransform(scaleX: inverseScale, y: inverseScale)
        guide.zoomScale = scrollView.zoomScale
        guide.layoutIfNeeded()
        CATransaction.commit()
        let zoomed = scrollView.zoomScale > 1.01
        scroll.panGestureRecognizer.isEnabled = zoomed
        if zoomed != lastZoomed {
            lastZoomed = zoomed
            onZoom(zoomed)
        }
    }
    @objc private func zoomPhoto(_ tap: UITapGestureRecognizer) {
        if scroll.zoomScale > 1.01 {
            scroll.setZoomScale(1, animated: true)
        } else {
            let point = tap.location(in: content)
            let width = scroll.bounds.width / 2.5
            let height = scroll.bounds.height / 2.5
            scroll.zoom(
                to: CGRect(x: point.x - width / 2, y: point.y - height / 2, width: width, height: height),
                animated: true)
        }
    }
}

private final class CircleGuideView: UIView {
    weak var owner: PhotoCanvasView?
    var active = false
    var zoomScale: CGFloat = 1 {
        didSet { if zoomScale != oldValue { setNeedsLayout() } }
    }
    private let ring = CAShapeLayer()
    private let cross = CAShapeLayer()
    override init(frame: CGRect) {
        super.init(frame: frame)
        isAccessibilityElement = true
        accessibilityTraits = .adjustable
        ring.fillColor = UIColor.clear.cgColor
        cross.fillColor = UIColor.clear.cgColor
        layer.addSublayer(ring)
        layer.addSublayer(cross)
        layer.shadowColor = UIColor.black.cgColor
        layer.shadowOpacity = 0.4
    }
    required init?(coder: NSCoder) { nil }
    override func point(inside point: CGPoint, with event: UIEvent?) -> Bool {
        hypot(point.x - bounds.midX, point.y - bounds.midY) <= bounds.width / 2 + 6 / zoomScale
    }
    override func layoutSubviews() {
        super.layoutSubviews()
        let inverseScale = 1 / zoomScale
        ring.lineWidth = 1.25 * inverseScale
        cross.lineWidth = 0.8 * inverseScale
        layer.shadowRadius = inverseScale
        layer.shadowOffset = CGSize(width: 0, height: -3 * inverseScale)
        ring.path = UIBezierPath(ovalIn: bounds.insetBy(dx: 0.75 * inverseScale, dy: 0.75 * inverseScale)).cgPath
        ring.strokeColor = (active ? UIColor.systemYellow : .white).cgColor
        let crossRadius = 7 * inverseScale
        let p = UIBezierPath()
        p.move(to: CGPoint(x: bounds.midX - crossRadius, y: bounds.midY))
        p.addLine(to: CGPoint(x: bounds.midX + crossRadius, y: bounds.midY))
        p.move(to: CGPoint(x: bounds.midX, y: bounds.midY - crossRadius))
        p.addLine(to: CGPoint(x: bounds.midX, y: bounds.midY + crossRadius))
        cross.path = p.cgPath
        cross.strokeColor = UIColor.white.cgColor
    }
    override func accessibilityIncrement() { owner?.adjustRadius(0.01) }
    override func accessibilityDecrement() { owner?.adjustRadius(-0.01) }
}

private final class TouchHandleView: UIImageView {
    override func point(inside point: CGPoint, with event: UIEvent?) -> Bool {
        bounds.insetBy(dx: -10, dy: -10).contains(point)
    }
}
