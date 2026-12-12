//! Quit in the Dock, logging out, restarting and shutting down, which macOS asks an app for through its delegate's
//! `applicationShouldTerminate:`. The delegate of tao, Tauri's window library, has none, so macOS ends the app without
//! a word to the window. This gives it one that says "later" and, once the window has written its typing, "now", see
//! `closing.rs`.

use crate::app::closing;
use crate::environment::log;
use dispatch2::DispatchQueue;
use objc2::ffi::class_addMethod;
use objc2::runtime::{AnyClass, AnyObject, Imp, Sel};
use objc2::{class, msg_send, sel};
use std::sync::OnceLock;
use tauri::AppHandle;

/// `NSTerminateLater`, the answer after which macOS waits for `replyToApplicationShouldTerminate:`
const TERMINATE_LATER: usize = 2;

static APP: OnceLock<AppHandle> = OnceLock::new();

/// Has macOS ask before it ends `app`. Run on the main thread, once the app has its delegate.
pub fn ask_first(app: &AppHandle) {
    if APP.set(app.clone()).is_err() {
        return;
    }
    type ShouldTerminate = extern "C-unwind" fn(*mut AnyObject, Sel, *mut AnyObject) -> usize;
    let answer: ShouldTerminate = should_terminate;
    // SAFETY: on the main thread. The method is added to the delegate's class with the type AppKit calls it by: it
    // takes the app and answers an `NSApplicationTerminateReply`, an `NSUInteger`.
    let is_added = unsafe {
        let delegate: Option<&AnyObject> = msg_send![shared_app(), delegate];
        delegate.is_some_and(|delegate| {
            let class: *const AnyClass = delegate.class();
            return class_addMethod(
                class.cast_mut(),
                sel!(applicationShouldTerminate:),
                std::mem::transmute::<ShouldTerminate, Imp>(answer),
                c"Q@:@".as_ptr(),
            )
            .as_bool();
        })
    };
    if !is_added {
        log::note(format_args!("macOS won't ask before it quits Kioku"));
    }
}

extern "C-unwind" fn should_terminate(_: *mut AnyObject, _: Sel, _: *mut AnyObject) -> usize {
    if let Some(app) = APP.get() {
        // On the main queue rather than in an event of Tauri's, which the app's end would interrupt
        closing::before_quit(app, || DispatchQueue::main().exec_async(terminate_now));
    }
    return TERMINATE_LATER;
}

fn terminate_now() {
    // SAFETY: on the main thread, as the answer `should_terminate` left for later
    unsafe {
        let _: () = msg_send![shared_app(), replyToApplicationShouldTerminate: true];
    }
}

fn shared_app() -> &'static AnyObject {
    // SAFETY: the app's one `NSApplication`, which lives as long as it does
    return unsafe { msg_send![class!(NSApplication), sharedApplication] };
}
