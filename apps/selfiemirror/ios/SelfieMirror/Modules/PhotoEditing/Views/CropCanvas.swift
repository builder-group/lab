import SwiftUI
import UIKit

struct CropCanvas: UIViewRepresentable {
    var photo: MirrorPhoto
    var repository: PhotoRepository
    var onBegin: () -> Void = {}
    var onChange: (PhotoCrop) -> Void = { _ in }

    func makeUIView(context: Context) -> CropCanvasView { CropCanvasView() }
    func updateUIView(_ view: CropCanvasView, context: Context) {
        view.onBegin = onBegin
        view.onChange = onChange
        view.configure(photo: photo, repository: repository)
    }
}

final class CropCanvasView: UIView, UIGestureRecognizerDelegate {
    var onBegin: () -> Void = {}
    var onChange: (PhotoCrop) -> Void = { _ in }
    private let imageView = PhotoRenderingView(frame: .zero)
    private let shade = CAShapeLayer()
    private let border = CAShapeLayer()
    private let handles = CAShapeLayer()
    private let grid = CAShapeLayer()
    private var photo: MirrorPhoto?
    private var crop = PhotoCrop.full
    private var initial = PhotoCrop.full
    private var selectedHandle: Handle?
    private var loadedID: UUID?
    private var imageTask: Task<Void, Never>?
    private var imageRect = CGRect.zero
    private lazy var pan = UIPanGestureRecognizer(target: self, action: #selector(drag(_:)))

    private enum Handle { case topLeft, top, topRight, right, bottomRight, bottom, bottomLeft, left, move }

    init() {
        super.init(frame: .zero)
        accessibilityIdentifier = "crop-canvas"
        backgroundColor = .clear
        addSubview(imageView)
        shade.fillColor = UIColor.black.withAlphaComponent(0.6).cgColor
        shade.fillRule = .evenOdd
        border.fillColor = UIColor.clear.cgColor
        border.lineWidth = 1
        handles.fillColor = UIColor.clear.cgColor
        handles.lineWidth = 3
        handles.lineCap = .square
        grid.fillColor = UIColor.clear.cgColor
        grid.lineWidth = 0.5
        updateChromeColors()
        registerForTraitChanges([UITraitUserInterfaceStyle.self, UITraitAccessibilityContrast.self]) {
            (view: CropCanvasView, _) in
            view.updateChromeColors()
        }
        for overlay in [shade, grid, border, handles] { layer.addSublayer(overlay) }
        pan.maximumNumberOfTouches = 1
        pan.delegate = self
        addGestureRecognizer(pan)
        isAccessibilityElement = true
        accessibilityLabel = "Photo crop"
        accessibilityTraits = .adjustable
        accessibilityHint =
            "Swipe up or down to change crop size. Use Actions to move the crop or adjust its width and height."
        let adjustments: [(String, Double, Double, Double, Double)] = [
            ("Move crop left", -0.05, 0, 0, 0), ("Move crop right", 0.05, 0, 0, 0),
            ("Move crop up", 0, -0.05, 0, 0), ("Move crop down", 0, 0.05, 0, 0),
            ("Make crop wider", 0, 0, 0.05, 0), ("Make crop narrower", 0, 0, -0.05, 0),
            ("Make crop taller", 0, 0, 0, 0.05), ("Make crop shorter", 0, 0, 0, -0.05),
        ]
        accessibilityCustomActions = adjustments.map { name, dx, dy, width, height in
            UIAccessibilityCustomAction(name: name) { [weak self] _ in
                guard let self else { return false }
                let nextWidth = min(1, max(0.05, self.crop.width + width))
                let nextHeight = min(1, max(0.05, self.crop.height + height))
                let next = PhotoCrop(
                    x: self.crop.x + dx + (self.crop.width - nextWidth) / 2,
                    y: self.crop.y + dy + (self.crop.height - nextHeight) / 2,
                    width: nextWidth, height: nextHeight
                ).clamped
                let changed = self.commitAccessibilityCrop(next)
                if changed, UIAccessibility.isVoiceOverRunning {
                    UIAccessibility.post(notification: .announcement, argument: self.accessibilityValue)
                }
                return changed
            }
        }
    }
    required init?(coder: NSCoder) { nil }

    private func updateChromeColors() {
        let foreground = UIColor.label.resolvedColor(with: traitCollection)
        let contrast = UIColor.systemBackground.resolvedColor(with: traitCollection)
        border.strokeColor = foreground.withAlphaComponent(0.85).cgColor
        handles.strokeColor = foreground.cgColor
        grid.strokeColor = foreground.withAlphaComponent(0.65).cgColor
        // The opposite-color halo keeps the controls readable over either bright or dark photo details.
        for shape in [border, handles, grid] {
            shape.shadowColor = contrast.cgColor
            shape.shadowOpacity = 0.9
            shape.shadowOffset = .zero
            shape.shadowRadius = shape === grid ? 0.75 : 1.25
        }
    }

    func configure(photo: MirrorPhoto, repository: PhotoRepository) {
        if self.photo?.id != photo.id, selectedHandle != nil {
            pan.isEnabled = false
            selectedHandle = nil
            pan.isEnabled = true
        }
        self.photo = photo
        if selectedHandle == nil { crop = photo.crop.clamped }
        var full = photo
        full.crop = .full
        imageView.photo = full
        imageView.target = nil
        if loadedID != photo.id {
            loadedID = photo.id
            imageTask?.cancel()
            imageView.image = nil
            let id = photo.id
            imageTask = Task { [weak self] in
                guard let image = try? await repository.image(for: photo), !Task.isCancelled,
                    let self, self.loadedID == id
                else { return }
                self.imageView.image = image
            }
        }
        setNeedsLayout()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        guard let photo else { return }
        let margin: CGFloat = 14
        let available = CGSize(width: max(1, bounds.width - margin * 2), height: max(1, bounds.height - margin * 2))
        imageRect = Alignment.fittedRect(image: PhotoGeometry(photo: photo).orientedSize, inside: available).offsetBy(
            dx: margin, dy: margin)
        imageView.frame = imageRect
        render()
    }

    private var cropRect: CGRect {
        CGRect(
            x: imageRect.minX + crop.x * imageRect.width, y: imageRect.minY + crop.y * imageRect.height,
            width: crop.width * imageRect.width, height: crop.height * imageRect.height)
    }

    private func render() {
        accessibilityValue =
            "Left \(Int((crop.x * 100).rounded())) percent, top \(Int((crop.y * 100).rounded())) percent, width \(Int((crop.width * 100).rounded())) percent, height \(Int((crop.height * 100).rounded())) percent"
        guard imageRect.width > 0 else { return }
        let rect = cropRect
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        let dim = UIBezierPath(rect: imageRect)
        dim.append(UIBezierPath(rect: rect))
        shade.path = dim.cgPath
        border.path = UIBezierPath(rect: rect).cgPath
        let strokes = UIBezierPath()
        let corner: CGFloat = min(22, min(rect.width, rect.height) / 4)
        for x in [rect.minX, rect.maxX] {
            for y in [rect.minY, rect.maxY] {
                let horizontal: CGFloat = x == rect.minX ? 1 : -1
                let vertical: CGFloat = y == rect.minY ? 1 : -1
                strokes.move(to: CGPoint(x: x, y: y + vertical * corner))
                strokes.addLine(to: CGPoint(x: x, y: y))
                strokes.addLine(to: CGPoint(x: x + horizontal * corner, y: y))
            }
        }
        let edge: CGFloat = min(12, min(rect.width, rect.height) / 6)
        for y in [rect.minY, rect.maxY] {
            strokes.move(to: CGPoint(x: rect.midX - edge, y: y))
            strokes.addLine(to: CGPoint(x: rect.midX + edge, y: y))
        }
        for x in [rect.minX, rect.maxX] {
            strokes.move(to: CGPoint(x: x, y: rect.midY - edge))
            strokes.addLine(to: CGPoint(x: x, y: rect.midY + edge))
        }
        handles.path = strokes.cgPath
        let thirds = UIBezierPath()
        for fraction in [CGFloat(1.0 / 3), CGFloat(2.0 / 3)] {
            let x = rect.minX + rect.width * fraction
            let y = rect.minY + rect.height * fraction
            thirds.move(to: CGPoint(x: x, y: rect.minY))
            thirds.addLine(to: CGPoint(x: x, y: rect.maxY))
            thirds.move(to: CGPoint(x: rect.minX, y: y))
            thirds.addLine(to: CGPoint(x: rect.maxX, y: y))
        }
        grid.path = thirds.cgPath
        grid.isHidden = selectedHandle == nil
        CATransaction.commit()
    }

    override func accessibilityIncrement() { resizeAccessibilityCrop(by: 0.05) }
    override func accessibilityDecrement() { resizeAccessibilityCrop(by: -0.05) }

    private func resizeAccessibilityCrop(by step: Double) {
        let longest = max(crop.width, crop.height)
        let scale = min(
            min(1 / crop.width, 1 / crop.height),
            max(max(0.05 / crop.width, 0.05 / crop.height), (longest + step) / longest))
        let width = crop.width * scale
        let height = crop.height * scale
        _ = commitAccessibilityCrop(
            PhotoCrop(
                x: crop.x + (crop.width - width) / 2,
                y: crop.y + (crop.height - height) / 2,
                width: width, height: height
            ).clamped)
    }

    @discardableResult private func commitAccessibilityCrop(_ next: PhotoCrop) -> Bool {
        guard photo != nil, selectedHandle == nil,
            abs(next.x - crop.x) > 0.000001 || abs(next.y - crop.y) > 0.000001
                || abs(next.width - crop.width) > 0.000001 || abs(next.height - crop.height) > 0.000001
        else { return false }
        onBegin()
        crop = next
        render()
        onChange(crop)
        return true
    }

    private func handle(at point: CGPoint) -> Handle? {
        let rect = cropRect
        let threshold: CGFloat = 25
        let corners: [(CGPoint, Handle)] = [
            (CGPoint(x: rect.minX, y: rect.minY), .topLeft),
            (CGPoint(x: rect.maxX, y: rect.minY), .topRight), (CGPoint(x: rect.maxX, y: rect.maxY), .bottomRight),
            (CGPoint(x: rect.minX, y: rect.maxY), .bottomLeft),
        ]
        if let closest = corners.min(by: {
            hypot(point.x - $0.0.x, point.y - $0.0.y) < hypot(point.x - $1.0.x, point.y - $1.0.y)
        }),
            hypot(point.x - closest.0.x, point.y - closest.0.y) <= threshold
        {
            return closest.1
        }
        if point.x >= rect.minX - 12 && point.x <= rect.maxX + 12 {
            if abs(point.y - rect.minY) <= threshold { return .top }
            if abs(point.y - rect.maxY) <= threshold { return .bottom }
        }
        if point.y >= rect.minY - 12 && point.y <= rect.maxY + 12 {
            if abs(point.x - rect.minX) <= threshold { return .left }
            if abs(point.x - rect.maxX) <= threshold { return .right }
        }
        return rect.contains(point) ? .move : nil
    }

    override func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
        imageRect.width > 0 && handle(at: gestureRecognizer.location(in: self)) != nil
    }

    @objc private func drag(_ gesture: UIPanGestureRecognizer) {
        if gesture.state == .began {
            selectedHandle = handle(at: gesture.location(in: self))
            initial = crop
            guard selectedHandle != nil else { return }
            onBegin()
        }
        guard let selectedHandle else { return }
        let translation = gesture.translation(in: self)
        if gesture.state == .changed || gesture.state == .ended {
            let dx = translation.x / imageRect.width
            let dy = translation.y / imageRect.height
            let minimumX = min(0.3, max(0.05, 44 / imageRect.width))
            let minimumY = min(0.3, max(0.05, 44 / imageRect.height))
            var left = initial.x
            var top = initial.y
            var right = initial.x + initial.width
            var bottom = initial.y + initial.height
            switch selectedHandle {
            case .move:
                left = min(1 - initial.width, max(0, initial.x + dx))
                top = min(1 - initial.height, max(0, initial.y + dy))
                right = left + initial.width
                bottom = top + initial.height
            default:
                if [.topLeft, .left, .bottomLeft].contains(selectedHandle) {
                    left = min(right - minimumX, max(0, initial.x + dx))
                }
                if [.topRight, .right, .bottomRight].contains(selectedHandle) {
                    right = max(left + minimumX, min(1, initial.x + initial.width + dx))
                }
                if [.topLeft, .top, .topRight].contains(selectedHandle) {
                    top = min(bottom - minimumY, max(0, initial.y + dy))
                }
                if [.bottomLeft, .bottom, .bottomRight].contains(selectedHandle) {
                    bottom = max(top + minimumY, min(1, initial.y + initial.height + dy))
                }
            }
            crop = PhotoCrop(x: left, y: top, width: right - left, height: bottom - top).clamped
            render()
        }
        if gesture.state == .ended {
            self.selectedHandle = nil
            render()
            onChange(crop)
        } else if gesture.state == .cancelled || gesture.state == .failed {
            crop = initial
            self.selectedHandle = nil
            render()
            onChange(crop)
        }
    }
}
