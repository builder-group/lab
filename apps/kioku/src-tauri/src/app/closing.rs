//! Ending waits for the window to write the typing it hasn't saved yet, however the person ends it: the window's close
//! button, Close Window, Quit, ⌘Q, Quit in the Dock, or logging out, restarting and shutting down, which reach it
//! through `terminate.rs`.
//!
//! The editor saves 300 ms after typing stops, so an end within that time would lose the last words. The app sends each
//! window an `app-closing` event with a request id, and the window answers through the `closing_flushed` command once
//! its pages are written, see `onAppClosing` in `src/environment/native.ts`. The app waits for the answers, at most
//! `FLUSH_TIMEOUT` for a window that doesn't answer, makes the close version (`history::commands::close_version`) and
//! ends, at the latest after `END_TIMEOUT`. The wait runs off the main thread, which delivers the window's answer.
//!
//! The app menu's Quit is Kioku's own item: macOS's standard one ends the app without asking the window.

use crate::common::KiokuError;
use crate::environment::log;
use serde::Serialize;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{mpsc, Condvar, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};
use tauri_specta::Event;

/// How long an end waits for a window to write its typing
const FLUSH_TIMEOUT: Duration = Duration::from_secs(2);

/// How long an end may take in all, so neither a hung window nor a hung git holds up a logout. What is written stays;
/// a close version that takes longer is left for the next one.
const END_TIMEOUT: Duration = Duration::from_secs(10);

static NEXT: AtomicU64 = AtomicU64::new(1);
static ANSWERED: Mutex<Vec<u64>> = Mutex::new(Vec::new());
static ANSWER: Condvar = Condvar::new();
static ENDING: Ending = Ending::new();
// A close version is being made, which an end past its deadline leaves behind
static VERSIONING: AtomicBool = AtomicBool::new(false);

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

type End = Box<dyn FnOnce() + Send>;

/// The ends waiting for what the window hasn't written yet, `None` while nothing ends
struct Ending(Mutex<Option<Vec<End>>>);

impl Ending {
    const fn new() -> Ending {
        return Ending(Mutex::new(None));
    }

    /// Runs `end` once `flush` is done or has taken `timeout`, off the main thread. An end asked for while another
    /// waits, such as a logout while the window closes, waits for the same flush.
    fn after(&'static self, flush: impl FnOnce() + Send + 'static, timeout: Duration, end: End) {
        let mut waiting = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(ends) = waiting.as_mut() {
            ends.push(end);
            return;
        }
        *waiting = Some(vec![end]);
        drop(waiting);
        std::thread::spawn(move || {
            let (done, flushed) = mpsc::channel::<()>();
            std::thread::spawn(move || {
                flush();
                let _ = done.send(());
            });
            if flushed.recv_timeout(timeout).is_err() {
                log::note(format_args!(
                    "Kioku's last writes didn't end in time, ending anyway"
                ));
            }
            let mut waiting = self.0.lock().unwrap_or_else(|e| e.into_inner());
            let ends = waiting.take().unwrap_or_default();
            drop(waiting);
            for end in ends {
                end();
            }
        });
    }
}

/// Asks `windows` to write their typing, makes the close version, then runs `end`
fn flush_then(windows: Vec<WebviewWindow>, end: impl FnOnce() + Send + 'static) {
    let flush = move || {
        let asked: Vec<u64> = windows
            .iter()
            .map(|window| {
                let id = ask();
                let _ = window.emit_to(window.label(), AppClosing::NAME, AppClosing(id));
                return id;
            })
            .collect();
        if !wait(&asked, FLUSH_TIMEOUT) {
            log::note(format_args!(
                "A window didn't write its pages in time, closing anyway"
            ));
        }
        save_version();
    };
    ENDING.after(flush, END_TIMEOUT, Box::new(end));
}

/// Makes the close version, unless one is still being made that its end didn't wait for
pub fn save_version() {
    if VERSIONING.swap(true, Ordering::SeqCst) {
        return;
    }
    crate::modules::history::commands::close_version();
    VERSIONING.store(false, Ordering::SeqCst);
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
    let ended = app.clone();
    before_quit(app, move || ended.exit(0));
}

/// Runs `end`, which quits the app, once every window has written its typing
pub fn before_quit(app: &AppHandle, end: impl FnOnce() + Send + 'static) {
    flush_then(app.webview_windows().into_values().collect(), end);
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
    use crate::modules::history::commands::make_version;
    use crate::modules::pages::commands::{save_page, write_text};

    #[test]
    fn a_close_waits_for_the_window_to_write_its_typing() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_string_lossy().to_string();
        crate::modules::testing::opened(dir.path());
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

        let saved = crate::environment::git::read_blob(dir.path(), "HEAD:Note.md").unwrap();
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

    #[test]
    fn an_end_asked_for_while_another_waits_ends_too_after_one_flush() {
        static ENDING: Ending = Ending::new();
        static FLUSHES: AtomicU64 = AtomicU64::new(0);
        let (ended, ends) = mpsc::channel();
        let (go, going) = mpsc::channel::<()>();
        let end = |name: &'static str| -> End {
            let ended = ended.clone();
            return Box::new(move || ended.send(name).unwrap());
        };
        let timeout = Duration::from_secs(30);

        let flush = move || {
            FLUSHES.fetch_add(1, Ordering::SeqCst);
            going.recv().unwrap();
        };
        ENDING.after(flush, timeout, end("the window closes"));
        // A logout, and Quit in the Dock clicked twice
        for name in ["log out", "quit", "quit again"] {
            let flush = || {
                FLUSHES.fetch_add(1, Ordering::SeqCst);
            };
            ENDING.after(flush, timeout, end(name));
        }
        assert!(ends.try_recv().is_err());
        go.send(()).unwrap();

        let ended: Vec<&str> = (0..4)
            .map(|_| ends.recv_timeout(timeout).unwrap())
            .collect();
        assert_eq!(
            ended,
            ["the window closes", "log out", "quit", "quit again"]
        );
        assert_eq!(FLUSHES.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn a_flush_that_hangs_holds_the_end_up_only_until_its_deadline() {
        static ENDING: Ending = Ending::new();
        let (ended, end) = mpsc::channel();
        let hang = || std::thread::sleep(Duration::from_secs(60));

        ENDING.after(
            hang,
            Duration::from_millis(50),
            Box::new(move || ended.send(()).unwrap()),
        );

        assert!(end.recv_timeout(Duration::from_secs(20)).is_ok());
    }
}
