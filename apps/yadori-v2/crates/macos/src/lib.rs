use std::ffi::c_void;

#[cfg(target_os = "macos")]
mod ffi;
#[cfg(target_os = "macos")]
use ffi::yadori_v2_macos_apply_window_liquid_glass;
#[cfg(target_os = "macos")]
use swift_rs::Int;

/// Applies liquid glass and makes WKWebViews transparent. No-op on App Store builds.
pub fn apply_window_liquid_glass(window_ptr: *mut c_void) -> bool {
    #[cfg(target_os = "macos")]
    {
        if window_ptr.is_null() {
            return false;
        }

        return unsafe { yadori_v2_macos_apply_window_liquid_glass(window_ptr as Int) };
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = window_ptr;
        return false;
    }
}

/// The dot in the close button, and the file the window stands for. An empty path means none yet.
pub fn set_window_document(window_ptr: *mut c_void, is_edited: bool, path: &str) -> bool {
    #[cfg(target_os = "macos")]
    {
        if window_ptr.is_null() {
            return false;
        }

        return unsafe { ffi::yadori_v2_macos_set_window_document(window_ptr as Int, is_edited, &path.into()) };
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = (window_ptr, is_edited, path);
        return false;
    }
}

/// Adds a file to the list the Dock shows
pub fn note_recent_document(path: &str) {
    #[cfg(target_os = "macos")]
    unsafe {
        ffi::yadori_v2_macos_note_recent_document(&path.into());
    }

    #[cfg(not(target_os = "macos"))]
    let _ = path;
}

/// Asks `should_hold` when the system wants the app to quit, as from the Dock or at shutdown. True leaves it running.
pub fn hold_termination(should_hold: extern "C" fn() -> bool) {
    #[cfg(target_os = "macos")]
    unsafe {
        ffi::yadori_v2_macos_hold_termination(should_hold as usize as isize);
    }

    #[cfg(not(target_os = "macos"))]
    let _ = should_hold;
}

/// Opens a web link in the person's browser. False when it couldn't, or isn't one.
pub fn open_link(link: &str) -> bool {
    #[cfg(target_os = "macos")]
    unsafe {
        return ffi::yadori_v2_macos_open_link(&link.into());
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = link;
        return false;
    }
}
