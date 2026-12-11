//! Writes of Kioku's own files outside the pages, such as its settings and records: whole or not at all

use std::fs;
use std::io::{self, Write};
use std::path::Path;

/// Writes `text` as the file at `path`, making its folder: beside it, onto the disk, then renamed over it, so neither
/// a crash nor a reader meets half of it
pub fn write(path: &Path, text: &str) -> io::Result<()> {
    if let Some(folder) = path.parent() {
        fs::create_dir_all(folder)?;
    }
    // By process, since two can write one file at once, such as two agents' `kioku mcp`
    let mut step = path.as_os_str().to_owned();
    step.push(format!(".{}", std::process::id()));
    let step = Path::new(&step);
    let saved = (|| {
        let mut file = fs::File::create(step)?;
        file.write_all(text.as_bytes())?;
        file.sync_all()?;
        return fs::rename(step, path);
    })();
    if saved.is_err() {
        let _ = fs::remove_file(step);
    }
    return saved;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_is_written_whole_and_leaves_nothing_beside_it() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("records").join("agents.json");
        write(&path, "one").unwrap();
        write(&path, "two").unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "two");
        assert_eq!(fs::read_dir(path.parent().unwrap()).unwrap().count(), 1);

        // One that can't be renamed over leaves nothing either
        let taken = dir.path().join("records").join("folder");
        fs::create_dir_all(taken.join("full")).unwrap();
        assert!(write(&taken, "three").is_err());
        assert_eq!(fs::read_dir(path.parent().unwrap()).unwrap().count(), 2);
    }
}
