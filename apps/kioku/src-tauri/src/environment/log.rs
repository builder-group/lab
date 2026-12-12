//! Kioku's log: one file in the app's log folder, `~/Library/Logs/<identifier>/kioku.log`, that a person can find with
//! Help › Reveal Logs and attach to a report. Rust's diagnostics, panics and the window's errors go to it through
//! `note`, each line with its time and process. It is kept local, and starts again once it passes `LIMIT`, the file
//! before kept beside it, so it never grows past twice that.

use crate::environment::configs::app;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// The log's file
pub fn file() -> PathBuf {
    return app::log_dir().join("kioku.log");
}

/// Writes `message` to the log, and to stderr for a terminal. A log that can't be written loses the line, never the
/// action that noted it.
pub fn note(message: impl std::fmt::Display) {
    let line = format!(
        "{} [{}] {message}\n",
        chrono::Local::now().format("%Y-%m-%d %H:%M:%S%.3f"),
        std::process::id()
    );
    eprint!("{line}");
    let _ = append(&file(), &line, LIMIT);
}

/// Notes every panic with where it happened, before the panic goes on as it would. A panic in a command answers its
/// call with an error that sends the person here, see `KiokuError::bug`.
pub fn note_panics() {
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        note(format_args!("Panic: {info}"));
        previous(info);
    }));
}

/// About 1 MB, a few thousand lines
const LIMIT: u64 = 1_000_000;

/// Appends `line` to the log at `path`, moving it aside first once it is past `limit` bytes
fn append(path: &Path, line: &str, limit: u64) -> std::io::Result<()> {
    // One writer at a time in this process; `kioku mcp` and the app each append whole lines, which O_APPEND keeps apart
    static WRITING: Mutex<()> = Mutex::new(());
    let _writing = WRITING.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(folder) = path.parent() {
        fs::create_dir_all(folder)?;
    }
    if fs::metadata(path).is_ok_and(|meta| meta.len() > limit) {
        fs::rename(path, path.with_extension("old.log"))?;
    }
    let mut file = OpenOptions::new().create(true).append(true).open(path)?;
    return file.write_all(line.as_bytes());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_log_starts_again_past_its_limit_keeping_the_one_before() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("logs/kioku.log");
        append(&path, "first\n", 10).unwrap();
        append(&path, "second\n", 10).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "first\nsecond\n");
        append(&path, "third\n", 10).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "third\n");
        let older = dir.path().join("logs/kioku.old.log");
        assert_eq!(fs::read_to_string(older).unwrap(), "first\nsecond\n");
    }
}
