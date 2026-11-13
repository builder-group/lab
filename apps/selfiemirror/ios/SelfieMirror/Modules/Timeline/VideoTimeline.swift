import SwiftUI
import UIKit

@MainActor
struct VideoTimeline: UIViewRepresentable {
    var photos: [MirrorPhoto]
    var time: Double
    var duration: Double
    var repository: PhotoRepository
    var target: MirrorCircle = .initialTarget
    var format: FrameFormat = .story
    var onScrub: (Double) -> Void
    var onEnd: () -> Void

    func makeUIView(context: Context) -> TimelineTrack { TimelineTrack() }
    func updateUIView(_ view: TimelineTrack, context: Context) {
        view.onScrub = onScrub
        view.onEnd = onEnd
        view.configure(
            photos: photos, time: time, duration: duration, repository: repository, target: target, format: format)
    }
}

@MainActor
final class TimelineTrack: UIControl, UIGestureRecognizerDelegate {
    var onScrub: (Double) -> Void = { _ in }
    var onEnd: () -> Void = {}
    private let clips = UIView()
    private let cursor = CALayer()
    private let cap = CAShapeLayer()
    private let selectedBorder = CALayer()
    private var images: [TimelineClipView] = []
    private var separators: [CALayer] = []
    private var photos: [MirrorPhoto] = []
    private var time = 0.0
    private var duration = 1.0
    private var scrubbing = false
    private let scrubPriority = UIPanGestureRecognizer()
    private weak var navigationPop: UIGestureRecognizer?
    private weak var navigationContentPop: UIGestureRecognizer?
    private weak var navigationController: UINavigationController?

    init() {
        super.init(frame: .zero)
        accessibilityIdentifier = "video-timeline"
        isAccessibilityElement = true
        accessibilityLabel = "Video timeline"
        accessibilityTraits = .adjustable
        accessibilityHint =
            "Swipe up or down to move between photos."
        clips.isUserInteractionEnabled = false
        clips.clipsToBounds = true
        clips.layer.cornerRadius = 3
        addSubview(clips)
        selectedBorder.borderColor = UIColor.systemYellow.cgColor
        selectedBorder.borderWidth = 2
        selectedBorder.cornerRadius = 2
        clips.layer.addSublayer(selectedBorder)
        cursor.backgroundColor = UIColor.systemYellow.cgColor
        cursor.shadowColor = UIColor.black.cgColor
        cursor.shadowOpacity = 0.6
        cursor.shadowRadius = 1
        cap.fillColor = UIColor.systemYellow.cgColor
        let triangle = UIBezierPath()
        triangle.move(to: CGPoint(x: 0, y: 0))
        triangle.addLine(to: CGPoint(x: 8, y: 0))
        triangle.addLine(to: CGPoint(x: 4, y: 6))
        triangle.close()
        cap.path = triangle.cgPath
        layer.addSublayer(cursor)
        layer.addSublayer(cap)
        backgroundColor = .clear
        scrubPriority.cancelsTouchesInView = false
        scrubPriority.delaysTouchesBegan = false
        scrubPriority.delegate = self
        addGestureRecognizer(scrubPriority)
    }
    required init?(coder: NSCoder) { nil }

    func configure(
        photos: [MirrorPhoto], time: Double, duration: Double, repository: PhotoRepository,
        target: MirrorCircle = .initialTarget, format: FrameFormat = .story
    ) {
        self.duration = duration.isFinite ? max(0.01, duration) : 0.01
        if !scrubbing { self.time = time.isFinite ? min(self.duration, max(0, time)) : 0 }
        isEnabled = !photos.isEmpty
        if photos.map(\.id) != self.photos.map(\.id) {
            for image in images {
                image.cancel()
                image.removeFromSuperview()
            }
            images.removeAll()
            for separator in separators { separator.removeFromSuperlayer() }
            separators = []
            for _ in photos {
                let image = TimelineClipView()
                images.append(image)
                clips.insertSubview(image, at: 0)
                let separator = CALayer()
                separator.backgroundColor = UIColor.black.withAlphaComponent(0.24).cgColor
                separators.append(separator)
                clips.layer.addSublayer(separator)
            }
            setNeedsLayout()
        }
        self.photos = photos
        for (photo, image) in zip(photos, images) {
            image.configure(photo: photo, target: target, format: format, repository: repository)
        }
        updateCursor()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        clips.frame = bounds.insetBy(dx: 5, dy: 3)
        let width = clips.bounds.width / CGFloat(max(1, photos.count))
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        for index in images.indices {
            images[index].frame = CGRect(x: CGFloat(index) * width, y: 0, width: width, height: clips.bounds.height)
            separators[index].frame = CGRect(x: CGFloat(index) * width, y: 0, width: 1, height: clips.bounds.height)
        }
        CATransaction.commit()
        updateCursor()
    }

    override var intrinsicContentSize: CGSize { CGSize(width: UIView.noIntrinsicMetric, height: 48) }

    override func didMoveToWindow() {
        super.didMoveToWindow()
        navigationPop = nil
        navigationContentPop = nil
        navigationController = nil
        guard window != nil else { return }
        var responder: UIResponder? = self
        while let current = responder {
            if let controller = current as? UIViewController,
                let navigation = (controller as? UINavigationController) ?? controller.navigationController
            {
                navigationPop = navigation.interactivePopGestureRecognizer
                navigationController = navigation
                if #available(iOS 26.0, *) {
                    navigationContentPop = navigation.interactiveContentPopGestureRecognizer
                }
                break
            }
            responder = current.next
        }
    }

    override func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool { !photos.isEmpty }

    func gestureRecognizer(
        _ gestureRecognizer: UIGestureRecognizer, shouldBeRequiredToFailBy otherGestureRecognizer: UIGestureRecognizer
    ) -> Bool {
        guard let top = navigationController?.topViewController, isDescendant(of: top.view),
            bounds.contains(otherGestureRecognizer.location(in: self))
        else { return false }
        return otherGestureRecognizer === navigationPop || otherGestureRecognizer === navigationContentPop
            || otherGestureRecognizer is UIScreenEdgePanGestureRecognizer
    }

    private func updateCursor() {
        guard bounds.width > 0 else { return }
        cursor.isHidden = photos.isEmpty
        cap.isHidden = photos.isEmpty
        selectedBorder.isHidden = photos.isEmpty
        guard !photos.isEmpty else {
            accessibilityValue = "No photos"
            return
        }
        let ratio = min(1, max(0, time / duration))
        let x = clips.frame.minX + ratio * clips.frame.width
        let index = min(max(0, photos.count - 1), Int(ratio * Double(photos.count)))
        let width = clips.bounds.width / CGFloat(max(1, photos.count))
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        cursor.frame = CGRect(x: x - 1, y: 3, width: 2, height: max(0, bounds.height - 6))
        cap.frame = CGRect(x: x - 4, y: 0, width: 8, height: 6)
        selectedBorder.frame = CGRect(x: CGFloat(index) * width, y: 0, width: width, height: clips.bounds.height)
        CATransaction.commit()
        accessibilityValue = String(
            format: "%.1f of %.1f seconds, photo %d of %d", time, duration, index + 1, photos.count)
    }

    override func beginTracking(_ touch: UITouch, with event: UIEvent?) -> Bool {
        guard !photos.isEmpty else { return false }
        scrubbing = true
        scrub(at: touch.location(in: self))
        return true
    }
    override func continueTracking(_ touch: UITouch, with event: UIEvent?) -> Bool {
        scrub(at: touch.location(in: self))
        return true
    }
    override func endTracking(_ touch: UITouch?, with event: UIEvent?) {
        guard scrubbing else { return }
        if let touch { scrub(at: touch.location(in: self)) }
        scrubbing = false
        onEnd()
    }
    override func cancelTracking(with event: UIEvent?) {
        guard scrubbing else { return }
        scrubbing = false
        onEnd()
    }
    private func scrub(at point: CGPoint) {
        time = min(1, max(0, (point.x - clips.frame.minX) / max(1, clips.frame.width))) * duration
        updateCursor()
        onScrub(time)
        sendActions(for: .valueChanged)
    }
    override func accessibilityIncrement() { adjust(1) }
    override func accessibilityDecrement() { adjust(-1) }
    private func adjust(_ direction: Double) {
        guard !photos.isEmpty else { return }
        let hold = duration / Double(photos.count)
        let index = min(photos.count - 1, Int(time / hold))
        let next = min(photos.count - 1, max(0, index + Int(direction)))
        time = Double(next) * hold
        updateCursor()
        onScrub(time)
        sendActions(for: .valueChanged)
        onEnd()
    }
}

/// Each repeated tile uses the same output geometry as the large preview and export, including uncovered black pixels.
@MainActor
private final class TimelineClipView: UIView {
    private var tiles: [PhotoRenderingView] = []
    private var source: UIImage?
    private var sourceFilename: String?
    private var task: Task<Void, Never>?
    private var photo: MirrorPhoto?
    private var target: MirrorCircle = .initialTarget
    private var format: FrameFormat = .story

    override init(frame: CGRect) {
        super.init(frame: frame)
        clipsToBounds = true
        backgroundColor = .black
        isUserInteractionEnabled = false
    }
    required init?(coder: NSCoder) { nil }

    func configure(photo: MirrorPhoto, target: MirrorCircle, format: FrameFormat, repository: PhotoRepository) {
        let geometryChanged = self.photo != photo || self.target != target || self.format != format
        self.photo = photo
        self.target = target
        self.format = format
        if sourceFilename != photo.filename {
            task?.cancel()
            sourceFilename = photo.filename
            source = nil
            for tile in tiles { tile.image = nil }
            task = Task { [weak self] in
                guard let image = try? await repository.sourceThumbnail(for: photo), !Task.isCancelled,
                    let self, self.sourceFilename == photo.filename
                else { return }
                self.source = image
                for tile in self.tiles { tile.image = image }
            }
        }
        if geometryChanged { setNeedsLayout() }
    }

    func cancel() {
        task?.cancel()
        task = nil
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        guard let photo, bounds.height > 0, bounds.width > 0 else { return }
        let width = bounds.height * format.aspectRatio
        let count = max(1, Int(ceil(bounds.width / width)))
        while tiles.count > count { tiles.removeLast().removeFromSuperview() }
        while tiles.count < count {
            let tile = PhotoRenderingView(frame: .zero)
            tiles.append(tile)
            addSubview(tile)
        }
        let start = (bounds.width - CGFloat(count) * width) / 2
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        for (index, tile) in tiles.enumerated() {
            tile.frame = CGRect(x: start + CGFloat(index) * width, y: 0, width: width, height: bounds.height)
            tile.image = source
            tile.photo = photo
            tile.target = target
            tile.layoutIfNeeded()
        }
        CATransaction.commit()
    }
}
