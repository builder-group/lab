//! The media in pages, images, video, audio and PDFs, for the `kioku-file:` protocol and the bridge's `/file/`,
//! served only from workspaces the window opened in this run

use crate::environment::workspace;
use crate::modules::files;
use std::path::Path;
use std::sync::Mutex;

/// The path the window opened a workspace under, which the editor's image paths start with. `None` until it is
/// opened in this run.
#[derive(Default)]
struct OpenedAs(Mutex<Option<String>>);

/// Marks the workspace at `root` as opened under `path`, so `media_file` serves its images
pub fn opened(root: &Path, path: &str) {
    let opened = workspace::get(root).state::<OpenedAs>();
    *opened.0.lock().unwrap_or_else(|e| e.into_inner()) =
        Some(path.trim_end_matches('/').to_string());
}

/// A media file in a page, by its absolute path as the editor shows it, whole or the part an HTTP `Range` header asks
/// for. Only files inside a workspace opened in this run, and only media, see `files::read_media`.
pub fn media_file(file: &str, range: Option<&str>) -> Result<files::Media, String> {
    let opened: Vec<String> = workspace::all()
        .iter()
        .filter_map(|w| w.state::<OpenedAs>().0.lock().ok().and_then(|o| o.clone()))
        .collect();
    let inside = opened
        .iter()
        .filter(|root| !root.is_empty())
        .find_map(|root| {
            let rel = file.strip_prefix(root.as_str())?.strip_prefix('/')?;
            return Some((root, rel));
        });
    let Some((root, rel)) = inside else {
        return Err(format!("{file} is outside the workspace"));
    };
    return files::read_media(Path::new(root), rel, range);
}

/// An HTTP answer for a media file, which the app's protocol and the bridge both send
pub struct Answer {
    pub status: u16,
    pub headers: Vec<(&'static str, String)>,
    pub body: Vec<u8>,
}

/// Answers a request for a file by its percent-encoded absolute path, as `convertFileSrc` writes it into a
/// `kioku-file:` address and the bridge's `/file/`. It is decoded once, so an encoded `..` is a `..` that `answer`
/// refuses, and a doubly encoded one is a name.
pub fn answer_encoded(encoded: &str, range: Option<&str>) -> Answer {
    let file = percent_encoding::percent_decode_str(encoded).decode_utf8_lossy();
    return answer(&file, range);
}

/// Answers a request for `file` with an optional `Range` header: `200` whole, `206` a part, `416` a range past its
/// end, `404` anything that isn't media of an opened workspace
pub fn answer(file: &str, range: Option<&str>) -> Answer {
    let media = match media_file(file, range) {
        Ok(media) => media,
        Err(message) => {
            return Answer {
                status: 404,
                headers: Vec::new(),
                body: message.into_bytes(),
            }
        }
    };
    let mut headers = vec![
        ("Content-Type", media.kind.to_string()),
        ("Accept-Ranges", "bytes".to_string()),
    ];
    // An SVG opened on its own runs no scripts. Players and the PDF viewer run none of a file's, and the PDF viewer
    // is a plugin, which `default-src 'none'` would refuse.
    if media.kind.starts_with("image/") {
        headers.push((
            "Content-Security-Policy",
            "default-src 'none'; style-src 'unsafe-inline'".to_string(),
        ));
    }
    let total = media.total;
    let (status, body) = match media.part {
        files::Part::Whole(bytes) => (200, bytes),
        files::Part::Range { start, end, bytes } => {
            headers.push(("Content-Range", format!("bytes {start}-{end}/{total}")));
            (206, bytes)
        }
        files::Part::Unsatisfiable => {
            headers.push(("Content-Range", format!("bytes */{total}")));
            (416, Vec::new())
        }
    };
    return Answer {
        status,
        headers,
        body,
    };
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::testing::*;

    #[test]
    fn serves_images_only_from_opened_workspaces() {
        let (dir, root) = workspace();
        crate::modules::workspace::open(
            root.clone(),
            crate::modules::workspace::WorkspaceStart::Sample,
        )
        .unwrap();
        files::write_bytes(dir.path(), "Pillars/Health/photo.png", b"png").unwrap();
        let photo = format!("{root}/Pillars/Health/photo.png");
        assert_eq!(media_file(&photo, None).unwrap().kind, "image/png");
        assert!(media_file(&format!("{root}/Journal.md"), None).is_err());
        assert!(media_file(&format!("{root}/../photo.png"), None).is_err());

        let other = tempfile::tempdir().unwrap();
        std::fs::write(other.path().join("photo.png"), b"png").unwrap();
        // Used, as by `kioku mcp`, but not opened
        workspace::get(other.path());
        let unopened = format!("{}/photo.png", other.path().to_string_lossy());
        assert!(media_file(&unopened, None).is_err());
    }

    /// A path as `convertFileSrc` writes it into a `kioku-file:` address
    fn encoded(path: &str) -> String {
        return percent_encoding::utf8_percent_encode(path, percent_encoding::NON_ALPHANUMERIC)
            .to_string();
    }

    #[test]
    fn never_serves_a_file_outside_the_opened_workspace() {
        let (dir, root) = workspace();
        crate::modules::workspace::open(
            root.clone(),
            crate::modules::workspace::WorkspaceStart::Sample,
        )
        .unwrap();
        files::write_bytes(dir.path(), "Pillars/photo.png", b"png").unwrap();
        assert_eq!(
            answer_encoded(&encoded(&format!("{root}/Pillars/photo.png")), None).status,
            200
        );

        // A media file beside the workspace, which every request below aims at
        let outside = tempfile::tempdir().unwrap();
        std::fs::write(outside.path().join("secret.png"), b"secret").unwrap();
        let outside_name = outside.path().file_name().unwrap().to_string_lossy();
        // A folder whose name starts with the workspace's, as `<root>-other`
        let sibling = format!("{root}-other");
        std::fs::create_dir_all(&sibling).unwrap();
        std::fs::write(format!("{sibling}/secret.png"), b"secret").unwrap();
        // Links inside the workspace to the file and to its folder
        std::os::unix::fs::symlink(
            outside.path().join("secret.png"),
            dir.path().join("link.png"),
        )
        .unwrap();
        std::os::unix::fs::symlink(outside.path(), dir.path().join("Linked")).unwrap();
        std::fs::write(dir.path().join(".git/secret.png"), b"secret").unwrap();

        let requests = [
            encoded(&format!("{root}/../{outside_name}/secret.png")),
            encoded(&format!("{root}/Pillars/../../{outside_name}/secret.png")),
            // `..` written out in the address, encoded once and twice
            format!("{}/%2E%2E/{outside_name}/secret.png", encoded(&root)),
            format!("{}%2F..%2F{outside_name}%2Fsecret.png", encoded(&root)),
            format!("{}/%252E%252E/{outside_name}/secret.png", encoded(&root)),
            encoded(&format!("{root}/./../{outside_name}/secret.png")),
            encoded(&format!("{sibling}/secret.png")),
            encoded(&outside.path().join("secret.png").to_string_lossy()),
            encoded(&format!("{root}/link.png")),
            encoded(&format!("{root}/Linked/secret.png")),
            encoded(&format!("{root}/.git/secret.png")),
            encoded(&format!("{root}/Pillars/photo.png\0.png")),
            format!("{}/Pillars/photo.png%00.png", encoded(&root)),
        ];
        for request in requests {
            let answer = answer_encoded(&request, None);
            assert_eq!(answer.status, 404, "{request}");
            assert_ne!(answer.body, b"secret", "{request}");
        }
        std::fs::remove_dir_all(&sibling).unwrap();
    }

    #[test]
    fn answers_ranges_so_players_can_seek() {
        let (dir, root) = workspace();
        crate::modules::workspace::open(
            root.clone(),
            crate::modules::workspace::WorkspaceStart::Sample,
        )
        .unwrap();
        files::write_bytes(dir.path(), "Talks/talk.mp3", b"0123456789").unwrap();
        let talk = format!("{root}/Talks/talk.mp3");
        let header = |answer: &Answer, name: &str| {
            answer
                .headers
                .iter()
                .find(|(key, _)| *key == name)
                .map(|(_, value)| value.clone())
        };

        let whole = answer(&talk, None);
        assert_eq!((whole.status, whole.body.len()), (200, 10));
        assert_eq!(header(&whole, "Accept-Ranges").as_deref(), Some("bytes"));
        assert_eq!(
            header(&whole, "Content-Type").as_deref(),
            Some("audio/mpeg")
        );
        // Only images carry the policy that keeps an SVG from running scripts
        assert_eq!(header(&whole, "Content-Security-Policy"), None);

        let part = answer(&talk, Some("bytes=4-6"));
        assert_eq!(
            (part.status, part.body.as_slice()),
            (206, b"456".as_slice())
        );
        assert_eq!(
            header(&part, "Content-Range").as_deref(),
            Some("bytes 4-6/10")
        );

        let outside = answer(&talk, Some("bytes=20-"));
        assert_eq!(outside.status, 416);
        assert_eq!(
            header(&outside, "Content-Range").as_deref(),
            Some("bytes */10")
        );
        assert_eq!(answer(&format!("{root}/Journal.md"), None).status, 404);
    }
}
