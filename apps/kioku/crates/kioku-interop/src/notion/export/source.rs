//! The files of a Notion export: the zip as downloaded, which holds one `…-Part-N.zip` per part, a part
//! zip on its own, or an extracted folder. Entries are read one at a time, so a 900 MB export never sits
//! in memory. A part zip inside the download is copied to a temporary file first, because a zip can only
//! be read with seeking.

use crate::ImportError;
use chrono::NaiveDate;
use std::fs::{self, File};
use std::io::{self, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use unicode_normalization::UnicodeNormalization;
use zip::ZipArchive;

pub struct Entry {
    /// Path inside the export with `/` separators, without the export's own top folder
    pub path: String,
    pub size: u64,
    location: Location,
}

enum Location {
    File(PathBuf),
    Zip { archive: usize, index: usize },
}

pub struct Export {
    pub entries: Vec<Entry>,
    /// The day Notion made the export, from the zip's entries, for mentions such as `@Today`. An extracted
    /// folder's files carry the day they were extracted, so it is unknown for a folder.
    pub day: Option<NaiveDate>,
    archives: Vec<ZipArchive<File>>,
    // Deleted when the export is dropped
    _temp: Vec<TempFile>,
}

struct TempFile(PathBuf);

impl Drop for TempFile {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

impl Export {
    #[cfg(test)]
    pub fn empty() -> Export {
        return Export {
            entries: Vec::new(),
            day: None,
            archives: Vec::new(),
            _temp: Vec::new(),
        };
    }

    pub fn open(source: &Path) -> Result<Export, ImportError> {
        let mut export = Export {
            entries: Vec::new(),
            day: None,
            archives: Vec::new(),
            _temp: Vec::new(),
        };
        if source.is_dir() {
            walk(source, source, &mut export.entries)?;
        } else {
            let file = File::open(source).map_err(ImportError::io(source))?;
            export.add_zip(file, true)?;
        }
        strip_top_folder(&mut export.entries);
        export.entries.sort_by(|a, b| a.path.cmp(&b.path));
        return Ok(export);
    }

    fn add_zip(&mut self, file: File, is_outer: bool) -> Result<(), ImportError> {
        let mut archive = ZipArchive::new(file).map_err(|e| ImportError::NotAnExport {
            reason: e.to_string(),
        })?;
        let archive_index = self.archives.len();
        let mut parts = Vec::new();
        for index in 0..archive.len() {
            let file = archive
                .by_index_raw(index)
                .map_err(|e| ImportError::NotAnExport {
                    reason: e.to_string(),
                })?;
            if file.is_dir() {
                continue;
            }
            let Some(path) = clean_path(&entry_name(file.name_raw(), file.name())) else {
                continue;
            };
            // Zip's earliest time, 1 January 1980, is what writers put when they record none
            let day = file
                .last_modified()
                .filter(|t| t.year() > 1980)
                .and_then(|time| {
                    let (year, month, day) = (time.year(), time.month(), time.day());
                    return NaiveDate::from_ymd_opt(year.into(), month.into(), day.into());
                });
            self.day = self.day.max(day);
            // Notion splits big exports into part zips at the top of the download. A zip deeper down is
            // an attachment.
            if is_outer && !path.contains('/') && path.to_lowercase().ends_with(".zip") {
                parts.push(index);
                continue;
            }
            self.entries.push(Entry {
                path,
                size: file.size(),
                location: Location::Zip {
                    archive: archive_index,
                    index,
                },
            });
        }
        self.archives.push(archive);
        for index in parts {
            let temp = TempFile(std::env::temp_dir().join(format!(
                "kioku-notion-{}-{}-{index}.zip",
                std::process::id(),
                self._temp.len()
            )));
            let temp_path = temp.0.clone();
            let mut out = File::options()
                .read(true)
                .write(true)
                .create(true)
                .truncate(true)
                .open(&temp.0)
                .map_err(ImportError::io(&temp.0))?;
            self._temp.push(temp);
            {
                let mut part = self.archives[archive_index].by_index(index).map_err(|e| {
                    ImportError::NotAnExport {
                        reason: e.to_string(),
                    }
                })?;
                io::copy(&mut part, &mut out).map_err(ImportError::io(&temp_path))?;
            }
            out.seek(SeekFrom::Start(0))
                .map_err(ImportError::io(&temp_path))?;
            self.add_zip(out, false)?;
        }
        return Ok(());
    }

    pub fn read(&mut self, i: usize) -> Result<Vec<u8>, ImportError> {
        let mut out = Vec::with_capacity(self.entries[i].size as usize);
        self.reader(i, |reader| reader.read_to_end(&mut out).map(|_| ()))?;
        return Ok(out);
    }

    /// The entry as text, without a byte order mark; bytes that aren't UTF-8 are replaced
    pub fn read_text(&mut self, i: usize) -> Result<String, ImportError> {
        let bytes = self.read(i)?;
        let text = String::from_utf8(bytes)
            .unwrap_or_else(|e| String::from_utf8_lossy(e.as_bytes()).to_string());
        return Ok(text
            .strip_prefix('\u{feff}')
            .map(String::from)
            .unwrap_or(text));
    }

    pub fn copy_to(&mut self, i: usize, dest: &Path) -> Result<(), ImportError> {
        if let Some(parent) = dest.parent() {
            fs::create_dir_all(parent).map_err(ImportError::io(parent))?;
        }
        let mut out = File::create(dest).map_err(ImportError::io(dest))?;
        return self.reader(i, |reader| io::copy(reader, &mut out).map(|_| ()));
    }

    fn reader(
        &mut self,
        i: usize,
        work: impl FnOnce(&mut dyn Read) -> io::Result<()>,
    ) -> Result<(), ImportError> {
        let entry = &self.entries[i];
        let fail = |source: io::Error| ImportError::Io {
            path: entry.path.clone().into(),
            source,
        };
        return match &entry.location {
            Location::File(path) => {
                let mut file = File::open(path).map_err(fail)?;
                work(&mut file).map_err(fail)
            }
            Location::Zip { archive, index } => {
                let mut file = self.archives[*archive]
                    .by_index(*index)
                    .map_err(|e| fail(io::Error::other(e)))?;
                work(&mut file).map_err(fail)
            }
        };
    }
}

/// Zip names are UTF-8 when the flag says so, and in practice often without it; otherwise they are CP437
fn entry_name(raw: &[u8], decoded: &str) -> String {
    return match std::str::from_utf8(raw) {
        Ok(text) => text.to_string(),
        Err(_) => decoded.to_string(),
    };
}

/// A relative path with `/` separators in NFC, or `None` for entries to leave out
fn clean_path(name: &str) -> Option<String> {
    let name: String = name.replace('\\', "/").nfc().collect();
    let parts: Vec<&str> = name
        .split('/')
        .filter(|p| !p.is_empty() && *p != ".")
        .collect();
    let is_unsafe = parts.contains(&"..");
    let has_junk = parts.iter().any(|p| is_junk(p));
    if parts.is_empty() || is_unsafe || has_junk {
        return None;
    }
    return Some(parts.join("/"));
}

/// Files the system or an unzip tool adds. A page's own name can start with a dot, as `.plan` does, so
/// other names starting with one belong to the export.
fn is_junk(name: &str) -> bool {
    return matches!(
        name,
        "__MACOSX" | ".DS_Store" | ".git" | ".Trashes" | ".Spotlight-V100" | ".fseventsd"
    ) || name.starts_with("._");
}

fn walk(root: &Path, dir: &Path, out: &mut Vec<Entry>) -> Result<(), ImportError> {
    let read = fs::read_dir(dir).map_err(ImportError::io(dir))?;
    for entry in read.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if is_junk(&name) || file_type.is_symlink() {
            continue;
        }
        let path = entry.path();
        if file_type.is_dir() {
            walk(root, &path, out)?;
            continue;
        }
        let relative = path
            .strip_prefix(root)
            .unwrap_or(&path)
            .components()
            .map(|c| c.as_os_str().to_string_lossy().to_string())
            .collect::<Vec<_>>()
            .join("/");
        let Some(rel) = clean_path(&relative) else {
            continue;
        };
        let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
        out.push(Entry {
            path: rel,
            size,
            location: Location::File(path),
        });
    }
    return Ok(());
}

/// Notion puts everything in an `Export-<id>/` folder, also in every part. A single page exported on
/// its own has its file at the top, so a top folder is only dropped when nothing sits beside it.
fn strip_top_folder(entries: &mut [Entry]) {
    let Some(first) = entries
        .first()
        .and_then(|e| e.path.split_once('/'))
        .map(|(top, _)| top.to_string())
    else {
        return;
    };
    let prefix = format!("{first}/");
    if !entries.iter().all(|e| e.path.starts_with(&prefix)) {
        return;
    }
    for entry in entries.iter_mut() {
        entry.path = entry.path[prefix.len()..].to_string();
    }
}
