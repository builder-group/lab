//! The media files pages show: images, videos, audio and PDFs, by their extension, read whole or by an HTTP byte
//! range, so a player can seek in a long recording without the whole file in memory

use super::resolve;
use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

/// A media file as an HTTP response answers it: whole, a part of it, or a range outside it
#[derive(Debug, PartialEq)]
pub struct Media {
    pub kind: &'static str,
    /// The file's size in bytes
    pub total: u64,
    pub part: Part,
}

#[derive(Debug, PartialEq)]
pub enum Part {
    /// The whole file, for a request without a range, `200`
    Whole(Vec<u8>),
    /// Bytes `start` to `end`, both included, for a range, `206`
    Range {
        start: u64,
        end: u64,
        bytes: Vec<u8>,
    },
    /// A range starting past the file's end, `416`
    Unsatisfiable,
}

/// The most one range answer holds. A player asking for `bytes=0-` of a long video gets the file in parts this size,
/// as HTTP allows, and asks for the next part when it needs it.
pub const MAX_PART: u64 = 4 * 1024 * 1024;

/// An image or other media file a page shows, such as an attachment the importer copied next to it, with its media
/// type, whole or the part `range` asks for, an HTTP `Range` header's value. Other files and hidden ones such as
/// `.git` are refused, so this can't read a workspace's notes.
pub fn read_media(root: &Path, rel: &str, range: Option<&str>) -> Result<Media, String> {
    let is_hidden = rel.split('/').any(|part| part.starts_with('.'));
    let kind = media_type(rel).filter(|_| !is_hidden);
    let Some(kind) = kind else {
        return Err(format!("{rel} is not a media file"));
    };
    let path = resolve(root, rel)?;
    let mut file = fs::File::open(&path).map_err(|e| format!("Can't read {rel}: {e}"))?;
    let total = file
        .metadata()
        .map_err(|e| format!("Can't read {rel}: {e}"))?
        .len();
    let part = match range.map(|header| byte_range(header, total)) {
        None | Some(Asked::Ignored) => {
            let mut bytes = Vec::with_capacity(total as usize);
            file.read_to_end(&mut bytes)
                .map_err(|e| format!("Can't read {rel}: {e}"))?;
            Part::Whole(bytes)
        }
        Some(Asked::Outside) => Part::Unsatisfiable,
        Some(Asked::Bytes(start, end)) => {
            let mut bytes = vec![0; (end - start + 1) as usize];
            file.seek(SeekFrom::Start(start))
                .and_then(|_| file.read_exact(&mut bytes))
                .map_err(|e| format!("Can't read {rel}: {e}"))?;
            Part::Range { start, end, bytes }
        }
    };
    return Ok(Media { kind, total, part });
}

/// Whether `rel` names an image the app shows, such as a page's icon or cover
pub fn is_image(rel: &str) -> bool {
    return media_type(rel).is_some_and(|kind| kind.starts_with("image/"));
}

/// The media type of a file pages show, by its extension; `None` for every other file
pub fn media_type(rel: &str) -> Option<&'static str> {
    let extension = rel.rsplit_once('.')?.1.to_ascii_lowercase();
    return Some(match extension.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "heic" => "image/heic",
        "svg" => "image/svg+xml",
        "bmp" => "image/bmp",
        "ico" => "image/x-icon",
        "tif" | "tiff" => "image/tiff",
        "mp4" | "m4v" => "video/mp4",
        "mov" => "video/quicktime",
        "webm" => "video/webm",
        "ogv" => "video/ogg",
        "mp3" => "audio/mpeg",
        "m4a" => "audio/mp4",
        "aac" => "audio/aac",
        "wav" => "audio/wav",
        "ogg" | "oga" | "opus" => "audio/ogg",
        "flac" => "audio/flac",
        "pdf" => "application/pdf",
        _ => return None,
    });
}

/// What a `Range` header asks of a file of `total` bytes
#[derive(Debug, PartialEq)]
enum Asked {
    /// Not a byte range Kioku reads, so the whole file is the answer, as HTTP allows
    Ignored,
    /// A range that starts past the end
    Outside,
    /// The bytes from `start` to `end`, both included, at most `MAX_PART`
    Bytes(u64, u64),
}

/// Reads `bytes=start-end`, `bytes=start-` and `bytes=-suffix`. Of several ranges only the first is answered, which
/// HTTP allows and players never ask for anyway.
fn byte_range(header: &str, total: u64) -> Asked {
    let Some(ranges) = header.trim().strip_prefix("bytes=") else {
        return Asked::Ignored;
    };
    let first = ranges.split(',').next().unwrap_or("").trim();
    let Some((from, to)) = first.split_once('-') else {
        return Asked::Ignored;
    };
    let (from, to) = (from.trim(), to.trim());
    let number = |text: &str| text.parse::<u64>().ok();
    let (start, end) = match (from.is_empty(), to.is_empty()) {
        // The last `to` bytes
        (true, false) => {
            let Some(suffix) = number(to) else {
                return Asked::Ignored;
            };
            if suffix == 0 || total == 0 {
                return Asked::Outside;
            }
            (total.saturating_sub(suffix), total - 1)
        }
        (false, _) => {
            let Some(start) = number(from) else {
                return Asked::Ignored;
            };
            let end = if to.is_empty() {
                Some(u64::MAX)
            } else {
                number(to)
            };
            let Some(end) = end else {
                return Asked::Ignored;
            };
            if end < start {
                return Asked::Ignored;
            }
            if start >= total {
                return Asked::Outside;
            }
            (start, end.min(total - 1))
        }
        (true, true) => return Asked::Ignored,
    };
    return Asked::Bytes(start, end.min(start + MAX_PART - 1));
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::files::{write, write_bytes};

    #[test]
    fn reads_only_media_inside_the_workspace() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("Notes");
        fs::create_dir_all(&root).unwrap();
        write_bytes(&root, "Trip/photo 1.PNG", b"png").unwrap();
        write(&root, "Trip.md", "text").unwrap();
        write_bytes(&root, ".git/kioku/x.png", b"hidden").unwrap();
        fs::write(dir.path().join("outside.png"), b"outside").unwrap();

        let photo = read_media(&root, "Trip/photo 1.PNG", None).unwrap();
        assert_eq!(photo.kind, "image/png");
        assert_eq!(photo.part, Part::Whole(b"png".to_vec()));
        assert!(read_media(&root, "Trip.md", None).is_err());
        assert!(read_media(&root, ".git/kioku/x.png", None).is_err());
        assert!(read_media(&root, "../outside.png", None).is_err());
    }

    #[test]
    fn serves_pdfs_and_audio_by_their_type() {
        assert_eq!(media_type("Trip/report.PDF"), Some("application/pdf"));
        assert_eq!(media_type("Trip/voice memo.m4a"), Some("audio/mp4"));
        assert_eq!(media_type("Trip/song.mp3"), Some("audio/mpeg"));
        assert_eq!(media_type("Trip/clip.ogv"), Some("video/ogg"));
        assert_eq!(media_type("Trip/notes.txt"), None);
        assert!(!is_image("Trip/report.pdf"));
    }

    #[test]
    fn answers_a_byte_range_with_just_those_bytes() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        write_bytes(root, "Talk/talk.mp3", b"0123456789").unwrap();
        let read = |range: &str| read_media(root, "Talk/talk.mp3", Some(range)).unwrap();

        let part = |start, end, bytes: &[u8]| Part::Range {
            start,
            end,
            bytes: bytes.to_vec(),
        };
        assert_eq!(read("bytes=2-5").part, part(2, 5, b"2345"));
        assert_eq!(read("bytes=7-").part, part(7, 9, b"789"));
        assert_eq!(read("bytes=-3").part, part(7, 9, b"789"));
        // An end past the file is the file's end, and of several ranges the first is answered
        assert_eq!(read("bytes=8-100, 0-1").part, part(8, 9, b"89"));
        assert_eq!(read("bytes=10-").part, Part::Unsatisfiable);
        // Anything else is answered with the whole file
        assert_eq!(read("items=0-1").part, Part::Whole(b"0123456789".to_vec()));
        assert_eq!(read("bytes=5-2").part, Part::Whole(b"0123456789".to_vec()));
        assert_eq!(read("bytes=-3").total, 10);
    }

    #[test]
    fn answers_an_open_range_of_a_long_file_in_parts() {
        let total = 10 * MAX_PART;
        assert_eq!(byte_range("bytes=0-", total), Asked::Bytes(0, MAX_PART - 1));
        assert_eq!(
            byte_range("bytes=100-", total),
            Asked::Bytes(100, 100 + MAX_PART - 1)
        );
        // The last part ends at the file's end
        assert_eq!(
            byte_range(&format!("bytes={}-", total - 10), total),
            Asked::Bytes(total - 10, total - 1)
        );
        assert_eq!(byte_range("bytes=-0", total), Asked::Outside);
    }
}
