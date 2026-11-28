//! Closing a window or quitting waits for the window to write the typing it hasn't saved yet.
//!
//! The editor saves 300 ms after typing stops, so a close within that time would lose the last words. On a close or
//! quit, the app sends each window an `app-closing` event with a request id, and the window answers through the
//! `closing_flushed` command once its pages are written, see `onAppClosing` in `src/environment/native.ts`. The app
//! waits for the answers, at most `FLUSH_TIMEOUT` for a window that doesn't answer, then makes the close version
//! (`history::commands::close_version`) and closes. The wait runs off the main thread, which delivers the window's
//! answer.
//!
//! The app menu's Quit is Kioku's own item for this reason: macOS's standard one ends the app without asking it.

use crate::common::KiokuError;
use serde::Serialize;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Condvar, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};
use tauri_specta::Event;

/// How long a close waits for a window to write its typing
pub const FLUSH_TIMEOUT: Duration = Duration::from_secs(2);

static NEXT: AtomicU64 = AtomicU64::new(1);
static ANSWERED: Mutex<Vec<u64>> = Mutex::new(Vec::new());
static ANSWER: Condvar = Condvar::new();
// A close or quit is under way, so a second click on the close button doesn't start another
static CLOSING: AtomicBool = AtomicBool::new(false);

/// A new request id for a window to answer
pub fn ask() -> u64 {
    return NEXT.fetch_add(1, Ordering::Relaxed);
}

/// The window answers request `id`: its pages are written
pub fn answer(id: u64) {
    if let Ok(mut answered) = ANSWERED.lock() {
        answered.push(id);
    }
    ANSWER.notify_all();
}

/// Waits until every request in `asked` is answered or `timeout` passed, and returns whether all were answered
pub fn wait(asked: &[u64], timeout: Duration) -> bool {
    let deadline = Instant::now() + timeout;
    let Ok(mut answered) = ANSWERED.lock() else {
        return false;
    };
    loop {
        if asked.iter().all(|id| answered.contains(id)) {
            answered.retain(|id| !asked.contains(id));
            return true;
        }
        let left = deadline.saturating_duration_since(Instant::now());
        if left.is_zero() {
            answered.retain(|id| !asked.contains(id));
            return false;
        }
        answered = match ANSWER.wait_timeout(answered, left) {
            Ok((guard, _)) => guard,
            Err(_) => return false,
        };
    }
}

/// Asks `windows` to write their typing, waits for them, makes the close version and runs `then`, off the main
/// thread. Does nothing while another close or quit is under way.
fn flush_then(windows: Vec<WebviewWindow>, then: impl FnOnce() + Send + 'static) {
    if CLOSING.swap(true, Ordering::SeqCst) {
        return;
    }
    std::thread::spawn(move || {
        let asked: Vec<u64> = windows
            .iter()
            .map(|window| {
                let id = ask();
                let _ = window.emit_to(window.label(), AppClosing::NAME, AppClosing(id));
                return id;
            })
            .collect();
        if !wait(&asked, FLUSH_TIMEOUT) {
            eprintln!("A window didn't write its pages in time, closing anyway");
        }
        crate::modules::history::commands::close_version();
        then();
        CLOSING.store(false, Ordering::SeqCst);
    });
}

/// Closes `window` once it has written its typing. For the window's close button and Close Window.
pub fn close_window(window: WebviewWindow) {
    let closing = window.clone();
    flush_then(vec![window], move || {
        let _ = closing.destroy();
    });
}

/// Quits once every window has written its typing. For the app menu's Quit, ⌘Q.
pub fn quit(app: &AppHandle) {
    let windows: Vec<WebviewWindow> = app.webview_windows().into_values().collect();
    let app = app.clone();
    flush_then(windows, move || app.exit(0));
}

/// Sent to a window on a close or quit, with the request id it answers through `closing_flushed`
#[derive(Debug, Clone, Copy, Serialize, specta::Type, tauri_specta::Event)]
pub struct AppClosing(pub u64);

/// The window has written its typing for request `id`
#[tauri::command]
#[specta::specta]
pub fn closing_flushed(id: u64) -> Result<(), KiokuError> {
    answer(id);
    return Ok(());
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::environment::workspace;
    use crate::modules::files::commands::{save_page, write_text};
    use crate::modules::history::commands::make_version;

    #[test]
    fn a_close_waits_for_the_window_to_write_its_typing() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_string_lossy().to_string();
        workspace::open(root.clone()).unwrap();
        write_text(root.clone(), "Note.md".into(), "one\n".into(), None).unwrap();
        make_version(root.clone(), Some("Start".into())).unwrap();

        // The window writes the typing it held back, then answers
        let id = ask();
        let window = {
            let root = root.clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_millis(200));
                save_page(
                    root,
                    "Note.md".into(),
                    "one\ntyped just before closing\n".into(),
                    Some("one\n".into()),
                )
                .unwrap();
                answer(id);
            })
        };
        assert!(wait(&[id], FLUSH_TIMEOUT));
        make_version(root.clone(), None).unwrap();
        window.join().unwrap();

        let saved = crate::modules::history::git::read_blob(dir.path(), "HEAD:Note.md").unwrap();
        assert_eq!(saved.as_deref(), Some("one\ntyped just before closing\n"));
    }

    #[test]
    fn a_window_that_doesnt_answer_holds_the_close_up_only_until_the_timeout() {
        let id = ask();
        let start = Instant::now();
        assert!(!wait(&[id], Duration::from_millis(100)));
        assert!(start.elapsed() < Duration::from_secs(1));
        // A late answer doesn't count for a later close
        answer(id);
        let next = ask();
        assert!(!wait(&[next], Duration::from_millis(10)));
    }
}
