//! The splitter model: downloaded on first use into the app's `models/` folder and checked by its SHA-256, as it is too
//! large to ship in the app. The file is `scripts/splitter/export_onnx.py`'s `htdemucs_6s.onnx`.

use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;

pub const SPLITTER_FILE: &str = "htdemucs_6s.onnx";
pub const SPLITTER_SHA256: &str = "0fdda2d7a9861f2445e779d3a31ab5cb5e15e362974604a75019342bdbe029fa";
pub const SPLITTER_BYTES: u64 = 59_965_825;
/// Where the splitter downloads from. None until the owner hosts the file (docs/architecture.md, release blockers);
/// `MIDIMARBLE_SPLITTER_URL` sets one, also a `file://` path.
pub const SPLITTER_URL: Option<&str> = None;
const URL_VARIABLE: &str = "MIDIMARBLE_SPLITTER_URL";
/// How often a download reports how far it is
const REPORT_EVERY: u64 = 512 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ModelError {
    /// No address is set to download from
    NoSource,
    /// The download failed: no connection, a server error or a broken transfer
    Download(String),
    /// What arrived isn't the splitter
    WrongFile,
    /// It couldn't be kept on this Mac
    Disk(String),
}

impl std::fmt::Display for ModelError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        return match self {
            ModelError::NoSource => write!(formatter, "no download address is set for the splitter"),
            ModelError::Download(detail) => write!(formatter, "{}", detail),
            ModelError::WrongFile => write!(formatter, "the downloaded file isn't the splitter MidiMarble expects"),
            ModelError::Disk(detail) => write!(formatter, "{}", detail),
        };
    }
}

pub fn splitter_url() -> Option<String> {
    return std::env::var(URL_VARIABLE).ok().filter(|value| !value.trim().is_empty()).or_else(|| SPLITTER_URL.map(str::to_string));
}

pub fn splitter_path(models: &Path) -> PathBuf {
    return models.join(SPLITTER_FILE);
}

/// Whether the splitter is already on this Mac, as the right file
pub fn has_splitter(models: &Path) -> bool {
    let path = splitter_path(models);
    return fs::metadata(&path).map(|meta| meta.len() == SPLITTER_BYTES).unwrap_or(false) && sha256_file(&path).map(|hash| hash == SPLITTER_SHA256).unwrap_or(false);
}

/// The splitter's path, downloading it first when it isn't there. `progress` hears bytes received and the total.
pub fn ensure_splitter(models: &Path, url: Option<&str>, progress: impl FnMut(u64, u64)) -> Result<PathBuf, ModelError> {
    let path = splitter_path(models);
    if has_splitter(models) {
        return Ok(path);
    }
    let url = url.ok_or(ModelError::NoSource)?;
    fs::create_dir_all(models).map_err(|error| ModelError::Disk(error.to_string()))?;
    download(url, &path, SPLITTER_SHA256, SPLITTER_BYTES, progress)?;
    return Ok(path);
}

/// Downloads `url` into `path` through a `.part` file that becomes `path` only once its SHA-256 is `sha256`
pub fn download(url: &str, path: &Path, sha256: &str, expected_bytes: u64, mut progress: impl FnMut(u64, u64)) -> Result<(), ModelError> {
    let partial = path.with_extension("part");
    let (mut reader, total): (Box<dyn Read>, u64) = if let Some(local) = url.strip_prefix("file://") {
        let file = File::open(local).map_err(|error| ModelError::Download(error.to_string()))?;
        let total = file.metadata().map(|meta| meta.len()).unwrap_or(expected_bytes);
        (Box::new(file), total)
    } else {
        let agent = ureq::Agent::config_builder()
            .timeout_connect(Some(Duration::from_secs(15)))
            .timeout_recv_response(Some(Duration::from_secs(30)))
            .build()
            .new_agent();
        let response = agent.get(url).call().map_err(|error| ModelError::Download(error.to_string()))?;
        let total = response.body().content_length().unwrap_or(expected_bytes);
        let reader = response.into_body().into_with_config().limit(expected_bytes + 1024 * 1024).reader();
        (Box::new(reader), total)
    };
    let mut file = File::create(&partial).map_err(|error| ModelError::Disk(error.to_string()))?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 256 * 1024];
    let mut received = 0u64;
    let mut reported = 0u64;
    progress(0, total);
    loop {
        let count = match reader.read(&mut buffer) {
            Ok(0) => break,
            Ok(count) => count,
            Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(error) => {
                let _ = fs::remove_file(&partial);
                return Err(ModelError::Download(error.to_string()));
            }
        };
        hasher.update(&buffer[..count]);
        if let Err(error) = file.write_all(&buffer[..count]) {
            let _ = fs::remove_file(&partial);
            return Err(ModelError::Disk(error.to_string()));
        }
        received += count as u64;
        if received - reported >= REPORT_EVERY {
            reported = received;
            progress(received, total);
        }
    }
    progress(received, total.max(received));
    drop(file);
    if hex(&hasher.finalize()) != sha256 {
        let _ = fs::remove_file(&partial);
        return Err(ModelError::WrongFile);
    }
    return fs::rename(&partial, path).map_err(|error| ModelError::Disk(error.to_string()));
}

pub fn sha256_file(path: &Path) -> Result<String, String> {
    let mut file = File::open(path).map_err(|error| error.to_string())?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 1024 * 1024];
    loop {
        let count = file.read(&mut buffer).map_err(|error| error.to_string())?;
        if count == 0 {
            break;
        }
        hasher.update(&buffer[..count]);
    }
    return Ok(hex(&hasher.finalize()));
}

fn hex(bytes: &[u8]) -> String {
    return bytes.iter().map(|byte| format!("{:02x}", byte)).collect();
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader};
    use std::net::TcpListener;
    use std::thread;

    fn folder(name: &str) -> PathBuf {
        let folder = std::env::temp_dir().join(format!("mm-parts-{}-{}", name, std::process::id()));
        let _ = fs::remove_dir_all(&folder);
        fs::create_dir_all(&folder).unwrap();
        return folder;
    }

    /// Serves `body` once over HTTP on a free local port, with `status`
    fn serve_once(body: Vec<u8>, status: &'static str) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut line = String::new();
            while reader.read_line(&mut line).unwrap() > 2 {
                line.clear();
            }
            write!(stream, "HTTP/1.1 {}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", status, body.len()).unwrap();
            stream.write_all(&body).unwrap();
        });
        return format!("http://127.0.0.1:{}/splitter.onnx", port);
    }

    #[test]
    fn downloads_over_http_with_progress_and_checks_the_hash() {
        let folder = folder("download");
        let body: Vec<u8> = (0..2_000_000u32).map(|index| (index % 251) as u8).collect();
        let hash = hex(&Sha256::digest(&body));
        let mut reports = Vec::new();
        let path = folder.join("model.onnx");
        download(&serve_once(body.clone(), "200 OK"), &path, &hash, body.len() as u64, |received, total| reports.push((received, total))).unwrap();
        assert_eq!(fs::read(&path).unwrap(), body);
        assert_eq!(reports.first(), Some(&(0, 2_000_000)));
        assert_eq!(reports.last(), Some(&(2_000_000, 2_000_000)));
        assert!(reports.len() > 3, "progress came {} times", reports.len());
        assert!(!path.with_extension("part").exists());
        fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn a_wrong_file_is_thrown_away() {
        let folder = folder("wrong");
        let path = folder.join("model.onnx");
        let result = download(&serve_once(b"something else".to_vec(), "200 OK"), &path, SPLITTER_SHA256, 14, |_, _| {});
        assert_eq!(result, Err(ModelError::WrongFile));
        assert!(!path.exists() && !path.with_extension("part").exists());
        fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn a_server_error_or_no_connection_says_so() {
        let folder = folder("offline");
        let path = folder.join("model.onnx");
        assert!(matches!(download(&serve_once(Vec::new(), "404 Not Found"), &path, SPLITTER_SHA256, 1, |_, _| {}), Err(ModelError::Download(_))));
        // A port nothing listens on
        let closed = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        assert!(matches!(download(&format!("http://127.0.0.1:{}/x", closed), &path, SPLITTER_SHA256, 1, |_, _| {}), Err(ModelError::Download(_))));
        fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn a_file_url_copies_and_without_any_url_nothing_downloads() {
        let folder = folder("file-url");
        let source = folder.join("source.bin");
        fs::write(&source, b"splitter").unwrap();
        let hash = hex(&Sha256::digest(b"splitter"));
        let path = folder.join("copy.onnx");
        download(&format!("file://{}", source.display()), &path, &hash, 8, |_, _| {}).unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"splitter");
        assert_eq!(ensure_splitter(&folder.join("models"), None, |_, _| {}), Err(ModelError::NoSource));
        fs::remove_dir_all(folder).unwrap();
    }
}
