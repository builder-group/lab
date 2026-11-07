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

/// Quit from the Dock and a system shutdown ask the app's delegate first, and leaving it running is the delegate's to say.
/// The window's framework doesn't answer this itself, so the answer is added to its delegate.
@_cdecl("yadori_v2_macos_hold_termination")
public func yadoriV2MacosHoldTermination(shouldHold: Int) -> Bool {
    guard let pointer = UnsafeRawPointer(bitPattern: shouldHold) else {
        return false
    }
    let shouldHoldNow = unsafeBitCast(pointer, to: (@convention(c) () -> Bool).self)
    return WindowMainThread.run {
        guard let delegate = NSApp.delegate, let delegateClass = object_getClass(delegate) else {
            return false
        }
        let answer: @convention(block) (AnyObject, NSApplication) -> UInt = { _, _ in
            return shouldHoldNow() ? NSApplication.TerminateReply.terminateCancel.rawValue : NSApplication.TerminateReply.terminateNow.rawValue
        }
        return class_addMethod(delegateClass, NSSelectorFromString("applicationShouldTerminate:"), imp_implementationWithBlock(answer), "Q@:@")
    }
}

/// Opens a web link in the person's browser, and nothing but a web link
@_cdecl("yadori_v2_macos_open_link")
public func yadoriV2MacosOpenLink(link: SRString) -> Bool {
    guard let url = URL(string: link.toString()), let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https" else {
        return false
    }
    return WindowMainThread.run {
        return NSWorkspace.shared.open(url)
    }
}
