import SwiftUI
import UIKit

extension Color {
    static var editorBackground: Color {
        Color(uiColor: UIColor { $0.userInterfaceStyle == .dark ? UIColor(white: 0.0784, alpha: 1) : .white })
    }
}
