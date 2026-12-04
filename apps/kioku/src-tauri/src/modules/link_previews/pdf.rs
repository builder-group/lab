//! PDFs on the web whose sites refuse to be framed, fetched by Rust and served by the local server of
//! [`super::player`], so the PDF block shows them in the window's PDF viewer as it shows a workspace's own, where a
//! frame of the site would stay blank. The server serves only the PDFs the window asked for, by their number, from
//! memory: the last few kept, an older one fetched again when its frame loads it again. See
//! `docs/decisions/embeds-and-link-previews.md`.

use super::{agent, is_web, player};
use crate::common::KiokuError;
use std::io::Read;
use std::sync::{Arc, Mutex};

/// Where the PDF at `url` is served on `127.0.0.1` for the window's viewer, `None` when the server isn't running or
/// the address gives no PDF, such as offline or a page in its place
pub fn served(url: &str) -> Result<Option<String>, KiokuError> {
    if !is_web(url) {
        return Err(KiokuError::invalid(format!("{url} isn't a web link")));
    }
    let Some(origin) = player::origin() else {
        return Ok(None);
    };
    let Some(bytes) = fetch(url) else {
        return Ok(None);
    };
    let mut pdfs = PDFS.lock().unwrap_or_else(|e| e.into_inner());
    let index = match pdfs.iter().position(|pdf| pdf.url == url) {
        Some(index) => index,
        None => {
            pdfs.push(Fetched {
                url: url.to_string(),
                bytes: None,
            });
            pdfs.len() - 1
        }
    };
    keep(&mut pdfs, index, bytes);
    return Ok(Some(format!("{origin}{PATH}{index}")));
}

/// The bytes of the PDF the server's path `/pdf/<number>` names, fetched again when they were let go, `None` for a
/// path that names none
pub(super) fn answer(path: &str) -> Option<Arc<Vec<u8>>> {
    let index: usize = path.strip_prefix(PATH)?.parse().ok()?;
    let url = {
        let pdfs = PDFS.lock().unwrap_or_else(|e| e.into_inner());
        let pdf = pdfs.get(index)?;
        if let Some(bytes) = &pdf.bytes {
            return Some(bytes.clone());
        }
        pdf.url.clone()
    };
    let bytes = fetch(&url)?;
    let mut pdfs = PDFS.lock().unwrap_or_else(|e| e.into_inner());
    return Some(keep(&mut pdfs, index, bytes));
}

/// Keeps `bytes` as the PDF at `index`, and at most `KEPT` in all, letting go of those asked for first
fn keep(pdfs: &mut [Fetched], index: usize, bytes: Vec<u8>) -> Arc<Vec<u8>> {
    let bytes = Arc::new(bytes);
    pdfs[index].bytes = Some(bytes.clone());
    let mut kept = 1;
    for (at, pdf) in pdfs.iter_mut().enumerate().rev() {
        if pdf.bytes.is_some() && at != index {
            if kept >= KEPT {
                pdf.bytes = None;
            } else {
                kept += 1;
            }
        }
    }
    return bytes;
}

/// The PDF at `url`, `None` unless the site answers with a PDF no larger than `MAX_BYTES`
fn fetch(url: &str) -> Option<Vec<u8>> {
    let mut response = agent()
        .get(url)
        .header("Accept", "application/pdf")
        .call()
        .ok()?;
    if !response.status().is_success() {
        return None;
    }
    let mut bytes = Vec::new();
    response
        .body_mut()
        .as_reader()
        .take(MAX_BYTES + 1)
        .read_to_end(&mut bytes)
        .ok()?;
    let is_pdf = bytes.starts_with(b"%PDF-") && bytes.len() as u64 <= MAX_BYTES;
    return is_pdf.then_some(bytes);
}

struct Fetched {
    url: String,
    bytes: Option<Arc<Vec<u8>>>,
}

/// The PDFs asked for while the app runs, by number
static PDFS: Mutex<Vec<Fetched>> = Mutex::new(Vec::new());

/// Where the server serves them, `/pdf/<number>`
pub(super) const PATH: &str = "/pdf/";
// A PDF larger than this opens in the browser instead; the few kept stay under 200 MB
const MAX_BYTES: u64 = 48 * 1024 * 1024;
const KEPT: usize = 4;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_the_last_few_and_serves_only_those_asked_for() {
        let mut pdfs: Vec<Fetched> = (0..6)
            .map(|i| Fetched {
                url: format!("https://example.com/{i}.pdf"),
                bytes: None,
            })
            .collect();
        for index in 0..6 {
            keep(&mut pdfs, index, b"%PDF-1.4".to_vec());
        }
        let kept: Vec<bool> = pdfs.iter().map(|pdf| pdf.bytes.is_some()).collect();
        assert_eq!(kept, [false, false, true, true, true, true]);
        // Kept again, the first asked for of the others goes
        keep(&mut pdfs, 0, b"%PDF-1.4".to_vec());
        let kept: Vec<bool> = pdfs.iter().map(|pdf| pdf.bytes.is_some()).collect();
        assert_eq!(kept, [true, false, false, true, true, true]);
        assert!(answer("/pdf/x").is_none());
        assert!(answer("/pdf/999999").is_none());
        assert!(answer("/other/0").is_none());
    }
}
