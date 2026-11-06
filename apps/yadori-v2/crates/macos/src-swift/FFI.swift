import AppKit
import SwiftRs

@_cdecl("yadori_v2_macos_apply_window_liquid_glass")
public func yadoriV2MacosApplyWindowLiquidGlass(windowPtr: Int) -> Bool {
    return WindowLiquidGlass.apply(windowPtr: windowPtr)
}

@_cdecl("yadori_v2_macos_set_window_document")
public func yadoriV2MacosSetWindowDocument(windowPtr: Int, isEdited: Bool, path: SRString) -> Bool {
    let file = path.toString()
    return WindowPointer.withWindow(windowPtr) { window in
        window.isDocumentEdited = isEdited
        window.representedURL = file.isEmpty ? nil : URL(fileURLWithPath: file)
    }
}

@_cdecl("yadori_v2_macos_note_recent_document")
public func yadoriV2MacosNoteRecentDocument(path: SRString) -> Bool {
    let file = path.toString()
    return WindowMainThread.run {
        NSDocumentController.shared.noteNewRecentDocumentURL(URL(fileURLWithPath: file))
        return true
    }
}
