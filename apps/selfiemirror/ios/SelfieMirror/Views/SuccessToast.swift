import SwiftUI

struct SuccessToast: ViewModifier {
    struct Message: Identifiable, Equatable {
        let id = UUID()
        let text: String
        let expiresAt: ContinuousClock.Instant

        init(_ text: String) {
            self.text = text
            expiresAt = ContinuousClock.now.advanced(by: .seconds(3))
        }
    }

    @Binding var message: Message?
    let identifier: String
    var clearOnDisappear = true
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        content
            .overlay(alignment: .bottom) {
                if let message {
                    Label {
                        Text(message.text)
                    } icon: {
                        Image(systemName: "checkmark.circle.fill").foregroundStyle(.green)
                    }
                    .font(.subheadline.weight(.medium)).multilineTextAlignment(.leading)
                    .padding(.horizontal, 18).padding(.vertical, 12)
                    .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 20))
                    .shadow(color: .black.opacity(0.08), radius: 12, y: 4)
                    .padding(.horizontal, 20)
                    .allowsHitTesting(false)
                    .accessibilityLabel(message.text)
                    .accessibilityIdentifier(identifier)
                    .transition(reduceMotion ? .opacity : .opacity.combined(with: .move(edge: .bottom)))
                }
            }
            .animation(.easeInOut(duration: 0.18), value: message?.id)
            .task(id: message?.id) {
                guard let current = message else { return }
                UIAccessibility.post(notification: .announcement, argument: current.text)
                do { try await Task.sleep(until: current.expiresAt, clock: ContinuousClock()) } catch { return }
                if message?.id == current.id { message = nil }
            }
            .onDisappear { if clearOnDisappear { message = nil } }
    }
}
