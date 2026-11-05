import AppKit
import SwiftRs

@_cdecl("yadori_v2_macos_apply_window_liquid_glass")
public func yadoriV2MacosApplyWindowLiquidGlass(windowPtr: Int) -> Bool {
    return WindowLiquidGlass.apply(windowPtr: windowPtr)
}
