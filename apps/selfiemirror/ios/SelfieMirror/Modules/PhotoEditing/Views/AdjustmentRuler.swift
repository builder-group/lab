import SwiftUI
import UIKit

struct AdjustmentRuler: UIViewRepresentable {
    var value: Double
    var minimum: Double
    var maximum: Double
    var step: Double = 1
    var label: String
    var enabled = true
    var onChange: (Double) -> Void
    var onBegin: () -> Void
    var onEnd: (Double) -> Void

    func makeUIView(context: Context) -> RulerScrollView { RulerScrollView(frame: .zero) }
    func updateUIView(_ view: RulerScrollView, context: Context) {
        view.minimum = minimum
        view.maximum = maximum
        view.step = step
        view.valueLabel = label
        view.enabled = enabled
        view.onValueChange = onChange
        view.onEditingChange = { active, value in if active { onBegin() } else { onEnd(value) } }
        view.updateValue(value)
        view.accessibilityIdentifier = "adjustment-ruler"
    }
}

/// A scrolling adjustment scale, with the same fixed-indicator interaction as Photos.
final class RulerScrollView: UIView, UIScrollViewDelegate {
    var onValueChange: (Double) -> Void = { _ in }
    var onEditingChange: (Bool, Double) -> Void = { _, _ in }
    var value: Double = 0.5 { didSet { if !editing { positionScale() } } }
    var minimum: Double = 0 { didSet { if minimum != oldValue { setNeedsLayout() } } }
    var maximum: Double = 1 { didSet { if maximum != oldValue { setNeedsLayout() } } }
    var step: Double = 0.01 { didSet { if step != oldValue { setNeedsLayout() } } }
    var enabled: Bool = true {
        didSet {
            guard enabled != oldValue else { return }
            scroll.isScrollEnabled = enabled
            alpha = enabled ? 1 : 0.35
        }
    }
    var valueLabel: String = "Size"
    private let scroll = UIScrollView()
    private let ticks = CAShapeLayer()
    private let indicator = CAShapeLayer()
    private let fade = CAGradientLayer()
    private let feedback = UISelectionFeedbackGenerator()
    private let spacing: CGFloat = 8
    private var editing = false
    private var currentTick = -1
    private var count: Int { min(600, max(1, Int(((maximum - minimum) / max(step, 0.0001)).rounded()))) }
    override var isAccessibilityElement: Bool {
        get { true }
        set {}
    }
    override var accessibilityTraits: UIAccessibilityTraits {
        get { enabled ? .adjustable : [.adjustable, .notEnabled] }
        set {}
    }
    override var accessibilityLabel: String? {
        get { valueLabel }
        set {}
    }
    override var accessibilityValue: String? {
        get { String(format: step < 1 ? "%.1f" : "%.0f", value) }
        set {}
    }

    override init(frame: CGRect) {
        super.init(frame: frame)
        scroll.delegate = self
        scroll.showsHorizontalScrollIndicator = false
        scroll.bounces = false
        scroll.decelerationRate = .fast
        scroll.contentInsetAdjustmentBehavior = .never
        addSubview(scroll)
        scroll.layer.addSublayer(ticks)
        layer.addSublayer(indicator)
        fade.colors = [UIColor.clear.cgColor, UIColor.black.cgColor, UIColor.black.cgColor, UIColor.clear.cgColor]
        fade.locations = [0, 0.12, 0.88, 1]
        fade.startPoint = CGPoint(x: 0, y: 0.5)
        fade.endPoint = CGPoint(x: 1, y: 0.5)
        layer.mask = fade
        isAccessibilityElement = true
        accessibilityTraits = .adjustable
        registerForTraitChanges([UITraitUserInterfaceStyle.self]) { (view: RulerScrollView, _: UITraitCollection) in
            view.setNeedsLayout()
        }
    }

    required init?(coder: NSCoder) { nil }

    override func layoutSubviews() {
        super.layoutSubviews()
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        scroll.frame = bounds
        scroll.contentInset = UIEdgeInsets(top: 0, left: bounds.width / 2, bottom: 0, right: bounds.width / 2)
        scroll.contentSize = CGSize(width: CGFloat(count) * spacing, height: bounds.height)
        fade.frame = bounds
        let path = UIBezierPath()
        for index in 0...count {
            let height: CGFloat = index % 5 == 0 ? 16 : 9
            let x = CGFloat(index) * spacing
            path.move(to: CGPoint(x: x, y: (bounds.height - height) / 2))
            path.addLine(to: CGPoint(x: x, y: (bounds.height + height) / 2))
        }
        ticks.path = path.cgPath
        ticks.strokeColor = UIColor.tertiaryLabel.resolvedColor(with: traitCollection).cgColor
        ticks.lineWidth = 1
        let center = UIBezierPath()
        center.move(to: CGPoint(x: bounds.midX, y: bounds.midY - 13))
        center.addLine(to: CGPoint(x: bounds.midX, y: bounds.midY + 13))
        indicator.path = center.cgPath
        indicator.strokeColor = UIColor.systemYellow.cgColor
        indicator.lineWidth = 2
        if !editing { positionScale() }
        CATransaction.commit()
    }

    func updateValue(_ next: Double) {
        if editing && abs(next - value) < 0.000001 { return }
        // External history changes supersede an unfinished adjustment
        editing = false
        scroll.setContentOffset(scroll.contentOffset, animated: false)
        value = next
    }

    private func positionScale() {
        let index = (min(maximum, max(minimum, value)) - minimum) / max(step, 0.0001)
        scroll.contentOffset = CGPoint(x: CGFloat(index) * spacing - bounds.width / 2, y: 0)
        accessibilityValue = String(format: step < 1 ? "%.1f" : "%.0f", value)
    }

    func scrollViewWillBeginDragging(_ scrollView: UIScrollView) {
        editing = true
        currentTick = -1
        feedback.prepare()
        onEditingChange(true, value)
    }
    func scrollViewDidScroll(_ scrollView: UIScrollView) {
        guard editing else { return }
        let index = min(count, max(0, Int(((scrollView.contentOffset.x + bounds.width / 2) / spacing).rounded())))
        guard index != currentTick else { return }
        currentTick = index
        value = min(maximum, minimum + Double(index) * step)
        feedback.selectionChanged()
        onValueChange(value)
    }
    func scrollViewDidEndDragging(_ scrollView: UIScrollView, willDecelerate decelerate: Bool) {
        if !decelerate { finish() }
    }
    func scrollViewDidEndDecelerating(_ scrollView: UIScrollView) { finish() }
    private func finish() {
        guard editing else { return }
        editing = false
        positionScale()
        onEditingChange(false, value)
    }
    override func accessibilityIncrement() { adjust(step) }
    override func accessibilityDecrement() { adjust(-step) }
    private func adjust(_ delta: Double) {
        guard enabled else { return }
        onEditingChange(true, value)
        value = min(maximum, max(minimum, value + delta))
        onValueChange(value)
        onEditingChange(false, value)
        feedback.selectionChanged()
    }
}
