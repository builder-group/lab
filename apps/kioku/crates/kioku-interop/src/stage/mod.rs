//! What every import shares: the staging folder its files are written to, the names they get, how far it is, what it
//! made, and moving the files into the workspace at once.
//!
//! An import never writes into the workspace while it runs. It writes into a staging folder in the workspace's local
//! folder, on the same disk, and claims its names against what the workspace holds when it starts. `Staged::move_in`
//! then moves the files in and hands their paths to the caller, which saves them as one version; when that fails,
//! they go back, so the workspace is as before.

pub(crate) mod names;

pub use names::Names;

use kioku_format::names::join;
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Instant;

/// The title of the page an import writes at the workspace's top, saying what it made and left out
pub const REPORT_TITLE: &str = "Imported from Notion";

/// How far a running import is
#[derive(Debug, Clone, PartialEq)]
pub struct Progress {
    pub phase: &'static str,
    pub done: usize,
    pub total: usize,
    /// Requests sent and files downloaded so far, resumed runs' included; 0 where nothing is asked
    pub requests: usize,
}

impl Progress {
    pub fn phase(phase: &'static str) -> Progress {
        return Progress {
            phase,
            done: 0,
            total: 0,
            requests: 0,
        };
    }

    pub fn step(phase: &'static str, done: usize, total: usize) -> Progress {
        return Progress {
            phase,
            done,
            total,
            requests: 0,
        };
    }
}

/// What an import made
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Summary {
    /// The report page's path
    pub report: String,
    pub pages: usize,
    pub databases: usize,
    pub rows: usize,
    pub relation_links: usize,
    pub unresolved_relation_links: usize,
    pub page_links: usize,
    pub unresolved_page_links: usize,
    pub views: usize,
    /// Linked views of databases the source doesn't have, left out
    pub missing_views: usize,
    pub attachments: usize,
    pub skipped: usize,
    pub seconds: f64,
}

/// The files an import wrote into its staging folder, ready to move into the workspace. Dropped without moving in,
/// the staging folder goes and the workspace is as it was.
pub struct Staged {
    staging: Staging,
    /// The files written, by their paths in the workspace
    pub written: Vec<String>,
    pub summary: Summary,
    started: Instant,
    /// A folder of the import's own to remove once it is in, such as a stopped import's answers
    done_with: Option<PathBuf>,
}

impl Staged {
    pub(crate) fn new(files: Files, summary: Summary, started: Instant) -> Staged {
        return Staged {
            staging: files.staging,
            written: files.written,
            summary,
            started,
            done_with: None,
        };
    }

    #[cfg(feature = "notion-api")]
    pub(crate) fn removing(mut self, folder: PathBuf) -> Staged {
        self.done_with = Some(folder);
        return self;
    }

    /// Moves the files and folders into the workspace at `root`, then calls `commit` with every path moved, to save
    /// them as one version. A folder the workspace already has takes the new files inside it. When a move or
    /// `commit` fails, what was moved goes back, so the workspace is as before and trying again names the files
    /// alike. The caller holds the workspace's lock around it.
    pub fn move_in(
        self,
        root: &Path,
        commit: impl FnOnce(&[String]) -> Result<(), String>,
    ) -> Result<Summary, String> {
        let mut tops: Vec<String> = self
            .written
            .iter()
            .map(|p| p.split('/').next().unwrap_or(p).to_string())
            .collect::<HashSet<_>>()
            .into_iter()
            .collect();
        tops.sort();
        let staging = &self.staging.0;
        let mut moved: Vec<String> = Vec::new();
        let mut result = Ok(());
        for top in &tops {
            result = move_entry(root, staging, top, &mut moved);
            if result.is_err() {
                break;
            }
        }
        if result.is_ok() {
            result = commit(&moved);
        }
        if let Err(error) = result {
            for path in moved.iter().rev() {
                let _ = fs::rename(root.join(path), staging.join(path));
            }
            return Err(error);
        }
        if let Some(folder) = &self.done_with {
            let _ = fs::remove_dir_all(folder);
        }
        let mut summary = self.summary.clone();
        summary.seconds = self.started.elapsed().as_secs_f64();
        return Ok(summary);
    }
}

/// Moves `path` in whole when the workspace has nothing there, else the entries of a folder both have
fn move_entry(
    root: &Path,
    staging: &Path,
    path: &str,
    moved: &mut Vec<String>,
) -> Result<(), String> {
    let target = root.join(path);
    let source = staging.join(path);
    match fs::symlink_metadata(&target) {
        // Names are claimed against what was on disk when the import started
        Err(_) => {
            fs::rename(&source, &target)
                .map_err(|e| format!("Can't move {path} into the workspace: {e}"))?;
            moved.push(path.to_string());
        }
        Ok(meta) if meta.is_dir() && source.is_dir() => {
            let mut entries: Vec<String> = fs::read_dir(&source)
                .map_err(|e| format!("Can't read {path}: {e}"))?
                .flatten()
                .map(|e| e.file_name().to_string_lossy().to_string())
                .collect();
            entries.sort();
            for entry in entries {
                move_entry(root, staging, &join(path, &entry), moved)?;
            }
        }
        Ok(_) => {
            return Err(format!(
                "{path} appeared in the workspace during the import"
            ))
        }
    }
    return Ok(());
}

/// The folder an import writes to before anything reaches the workspace: inside the workspace's local folder, in its
/// git dir and so on the workspace's disk, where moving it in is a rename, and never committed. Removed when
/// dropped, so a failed import leaves nothing behind.
struct Staging(PathBuf);

impl Staging {
    fn create(local_dir: &Path) -> Result<Staging, String> {
        let name = format!(
            "import-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or_default()
        );
        let path = local_dir.join(name);
        fs::create_dir_all(&path).map_err(|e| format!("Can't prepare the import: {e}"))?;
        return Ok(Staging(path));
    }
}

impl Drop for Staging {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

/// The files an import writes into its staging folder, by their paths in the workspace
pub(crate) struct Files {
    staging: Staging,
    pub written: Vec<String>,
}

impl Files {
    pub fn create(local_dir: &Path) -> Result<Files, String> {
        return Ok(Files {
            staging: Staging::create(local_dir)?,
            written: Vec::new(),
        });
    }

    pub fn write(&mut self, path: &str, content: &[u8]) -> Result<(), String> {
        let dest = self.place(path)?;
        fs::write(&dest, content).map_err(|e| format!("Can't write {path}: {e}"))?;
        self.written.push(path.to_string());
        return Ok(());
    }

    /// Where the file at `path` in the workspace is staged, with its folders made. Callers that write it themselves
    /// add it with `add`.
    pub fn place(&self, path: &str) -> Result<PathBuf, String> {
        let is_relative = !path.is_empty()
            && Path::new(path)
                .components()
                .all(|c| matches!(c, std::path::Component::Normal(_)));
        if !is_relative {
            return Err(format!("Path {path:?} is outside the workspace"));
        }
        let dest = self.staging.0.join(path);
        if let Some(parent) = dest.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Can't create folder for {path}: {e}"))?;
        }
        return Ok(dest);
    }

    pub fn add(&mut self, path: &str) {
        self.written.push(path.to_string());
    }

    /// Where a staged file is, without making its folders
    #[cfg(feature = "notion-api")]
    pub fn staged(&self, path: &str) -> PathBuf {
        return self.staging.0.join(path);
    }
}

/// An imported page's `text` at `path`, with `title:`, its file's name, when its text starts with a level-1 heading,
/// which a page without the key would show as its title instead. In Notion that heading is part of the page's text,
/// and the title is what names the file.
pub(crate) fn with_heading_kept(text: &str, path: &str) -> String {
    if kioku_markdown::parse(text).title.is_none() {
        return text.to_string();
    }
    let name = kioku_format::names::stem_of(path);
    return kioku_format::title::with_title(text, name, true).unwrap_or_else(|_| text.to_string());
}

/// A URL from the folder `from` to `to`, both in the workspace
pub fn relative_url(from: &str, to: &str) -> String {
    let from: Vec<&str> = from.split('/').filter(|p| !p.is_empty()).collect();
    let to_parts: Vec<&str> = to.split('/').collect();
    let common = from
        .iter()
        .zip(&to_parts)
        .take_while(|(a, b)| a == b)
        .count();
    let mut parts: Vec<String> = vec!["..".to_string(); from.len() - common];
    parts.extend(to_parts[common..].iter().map(|p| p.to_string()));
    return encode_url(&parts.join("/"));
}

/// Encodes what a Markdown link destination can't hold as is
pub fn encode_url(path: &str) -> String {
    let mut out = String::with_capacity(path.len());
    for c in path.chars() {
        match c {
            ' ' => out.push_str("%20"),
            '(' => out.push_str("%28"),
            ')' => out.push_str("%29"),
            '<' => out.push_str("%3C"),
            '>' => out.push_str("%3E"),
            '#' => out.push_str("%23"),
            '?' => out.push_str("%3F"),
            '%' => out.push_str("%25"),
            '[' => out.push_str("%5B"),
            ']' => out.push_str("%5D"),
            c => out.push(c),
        }
    }
    return out;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn makes_relative_urls() {
        assert_eq!(relative_url("Home", "Home/Shot 1.png"), "Shot%201.png");
        assert_eq!(relative_url("A/B", "C/x.png"), "../../C/x.png");
        assert_eq!(relative_url("", "A/x.png"), "A/x.png");
        assert_eq!(
            encode_url("My page/Shot (1).png"),
            "My%20page/Shot%20%281%29.png"
        );
    }
}
