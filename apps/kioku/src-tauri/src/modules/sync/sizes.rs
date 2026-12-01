//! How a file's size stands with the workspace's backup. GitHub warns about files over 50 MB and refuses a backup
//! holding one over 100 MB, so a file that large stays on this Mac, and with GitHub as the backup it would stop every
//! sync. Kioku says so when such a file is added and on its block.

use super::{failure, remote};
use serde::Serialize;
use std::path::Path;

/// A file this large makes every sync slower, as GitHub warns
pub const LARGE_FILE: u64 = 50 * 1024 * 1024;

/// What a file of some size means for the backup
#[derive(Debug, Clone, Copy, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum FileSize {
    /// Fine for every backup
    Fine,
    /// Over 50 MB: it goes up with every sync that changes it
    Large,
    /// Over GitHub's limit while there is no backup yet: it stays on this Mac and can't go to GitHub later
    OnlyHere,
    /// Over GitHub's limit while GitHub is the backup, which it would stop
    TooLarge,
}

/// What a file of `size` bytes means for the backup of the workspace at `root`
pub fn file_size(root: &Path, size: u64) -> FileSize {
    let url = remote::remote_url(root);
    return size_for(size, url.as_deref());
}

fn size_for(size: u64, backup: Option<&str>) -> FileSize {
    if size <= LARGE_FILE {
        return FileSize::Fine;
    }
    if size <= remote::GITHUB_LARGEST_FILE {
        return FileSize::Large;
    }
    return match backup.map(failure::host_of) {
        None => FileSize::OnlyHere,
        Some(host) if host == "github.com" => FileSize::TooLarge,
        // Another host may take it
        Some(_) => FileSize::Large,
    };
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn notes_large_files_and_refuses_what_github_would() {
        let mb = 1024 * 1024;
        let github = Some("https://github.com/me/notes.git");
        assert_eq!(size_for(3 * mb, github), FileSize::Fine);
        assert_eq!(size_for(50 * mb, github), FileSize::Fine);
        assert_eq!(size_for(73 * mb, github), FileSize::Large);
        assert_eq!(size_for(240 * mb, github), FileSize::TooLarge);
        assert_eq!(
            size_for(240 * mb, Some("git@github.com:me/notes.git")),
            FileSize::TooLarge
        );
        assert_eq!(size_for(240 * mb, None), FileSize::OnlyHere);
        assert_eq!(
            size_for(240 * mb, Some("https://git.example.org/notes.git")),
            FileSize::Large
        );
    }
}
