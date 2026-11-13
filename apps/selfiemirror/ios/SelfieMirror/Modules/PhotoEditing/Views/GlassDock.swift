import SwiftUI

struct GlassDock<Content: View>: View {
    @ViewBuilder var content: Content
    var body: some View {
        if #available(iOS 26, *) {
            HStack(spacing: 0) { content }.padding(.horizontal, 10).padding(.vertical, 8).glassEffect(
                .regular, in: .capsule)
        } else {
            HStack(spacing: 0) { content }.padding(.horizontal, 10).padding(.vertical, 8).background(
                .regularMaterial, in: Capsule())
        }
    }
}
