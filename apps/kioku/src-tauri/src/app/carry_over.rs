//! The release app's state from when it went by the debug builds' identifier, `com.buildergroup.kioku.dev`.
//!
//! The release app and the debug builds once shared that identifier, so `kioku serve` and `tauri dev` could
//! overwrite the app's last workspace. The app now has its own, `com.buildergroup.kioku`, and on its first start
//! under it copies over what it kept under the old one: the last workspace `kioku mcp` reads, and the window's
//! storage, which holds the workspaces it opens, the theme and the person's settings. The old folders stay as they
//! were, and nothing is copied once the app's own folder exists.

use crate::modules::agents::mcp::{APP_ID, DEV_APP_ID};
use std::io;
use std::path::Path;

/// Copies the old identifier's state under `home` to the app's own, the first time the app starts under it
pub fn carry_over(home: &Path) -> io::Result<()> {
    let support = home.join("Library").join("Application Support");
    let own = support.join(APP_ID);
    if own.exists() {
        return Ok(());
    }
    std::fs::create_dir_all(&own)?;
    let last = support.join(DEV_APP_ID).join("last-workspace");
    if last.is_file() {
        std::fs::copy(&last, own.join("last-workspace"))?;
    }
    // WKWebView keeps a bundle's storage by its identifier; it isn't open yet, as no window is
    let webkit = home.join("Library").join("WebKit");
    let (old, new) = (webkit.join(DEV_APP_ID), webkit.join(APP_ID));
    if old.is_dir() && !new.exists() {
        copy_dir(&old, &new)?;
    }
    return Ok(());
}

fn copy_dir(from: &Path, to: &Path) -> io::Result<()> {
    std::fs::create_dir_all(to)?;
    for entry in std::fs::read_dir(from)? {
        let entry = entry?;
        let target = to.join(entry.file_name());
        let kind = entry.file_type()?;
        if kind.is_dir() {
            copy_dir(&entry.path(), &target)?;
        } else if kind.is_file() {
            std::fs::copy(entry.path(), &target)?;
        }
    }
    return Ok(());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn carries_the_last_workspace_and_the_windows_storage_over_once() {
        let home = tempfile::tempdir().unwrap();
        let old_support = home
            .path()
            .join("Library/Application Support")
            .join(DEV_APP_ID);
        let old_webkit = home
            .path()
            .join("Library/WebKit")
            .join(DEV_APP_ID)
            .join("WebsiteData");
        std::fs::create_dir_all(&old_support).unwrap();
        std::fs::create_dir_all(&old_webkit).unwrap();
        std::fs::write(old_support.join("last-workspace"), "/Users/me/Notes").unwrap();
        std::fs::write(old_webkit.join("localstorage.sqlite3"), "theme").unwrap();

        carry_over(home.path()).unwrap();

        let own = home.path().join("Library/Application Support").join(APP_ID);
        let read = |path: &Path| std::fs::read_to_string(path).unwrap();
        assert_eq!(read(&own.join("last-workspace")), "/Users/me/Notes");
        let storage = home
            .path()
            .join("Library/WebKit")
            .join(APP_ID)
            .join("WebsiteData");
        assert_eq!(read(&storage.join("localstorage.sqlite3")), "theme");

        // Once only: what the app wrote since stays
        std::fs::write(own.join("last-workspace"), "/Users/me/Other").unwrap();
        carry_over(home.path()).unwrap();
        assert_eq!(read(&own.join("last-workspace")), "/Users/me/Other");
        assert_eq!(read(&old_support.join("last-workspace")), "/Users/me/Notes");
    }
}
