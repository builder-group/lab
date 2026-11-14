import AppKit
import SwiftRs

@_cdecl("desktop_tauri_macos_apply_window_liquid_glass")
public func desktopTauriMacosApplyWindowLiquidGlass(windowPtr: Int) -> Bool {
    return WindowLiquidGlass.apply(windowPtr: windowPtr)
}
